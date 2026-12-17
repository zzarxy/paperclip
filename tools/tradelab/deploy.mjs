#!/usr/bin/env node
// Deploys the tradelab branch's source changes onto the npm-installed Paperclip.
//
// The installed app (paperclipai from npm) is built from upstream commit BASE.
// This script rebuilds the changed workspace packages from this fork (emit-only
// tsc, same compiler and settings as the release build) and copies only the
// JavaScript files whose TypeScript sources differ from BASE into the install.
// The original files are kept once in a backup folder, so --restore returns the
// install to the stock release.
//
// Usage (Node 24):
//   node tools/tradelab/deploy.mjs [--dry-run] [--install <path>]
//   node tools/tradelab/deploy.mjs --restore [--install <path>]
// Stop the Paperclip server first; restart it afterwards.

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "39ab339c76103f7731d7c6a9e81910985f3516a5"; // v2026.1214.0
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const install = path.resolve(option("--install",
  path.join(os.homedir(), "work/tools/paperclip/app/node_modules/@paperclipai")));
const backupRoot = path.join(install, "..", "..", "..", "tradelab-overlay-backup");
const manifestPath = path.join(backupRoot, "manifest.json");

// Workspace package dir -> installed package folder name.
const PACKAGES = {
  "server": "server",
  "packages/adapters/claude-local": "adapter-claude-local",
  "packages/adapter-utils": "adapter-utils",
};

function readManifest() {
  return fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : { files: [] };
}

if (flag("--restore")) {
  const manifest = readManifest();
  for (const rel of manifest.files) {
    const backup = path.join(backupRoot, rel);
    const target = path.join(install, rel);
    if (fs.existsSync(backup)) fs.copyFileSync(backup, target);
    else fs.rmSync(target, { force: true }); // the file did not exist in the release
    console.log(`restored ${rel}`);
  }
  fs.writeFileSync(manifestPath, JSON.stringify({ files: [] }, null, 2));
  process.exit(0);
}

const installedCommit = JSON.parse(fs.readFileSync(path.join(install, "server/dist/build-info.json"), "utf8")).commit;
if (installedCommit !== BASE) {
  console.error(`Installed server is ${installedCommit}, this overlay is for ${BASE}. Rebase the tradelab branch first. After an npm update move the old tradelab-overlay-backup aside first.`);
  process.exit(1);
}

const changed = execFileSync("git", ["diff", "--name-only", BASE, "HEAD"], { cwd: repo, encoding: "utf8" })
  .split("\n").filter(Boolean);
const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" }).trim();
if (dirty && !flag("--allow-dirty")) {
  console.error("Uncommitted changes in the fork; commit them (or pass --allow-dirty).");
  process.exit(1);
}

const plan = [];
for (const [pkgDir, installedName] of Object.entries(PACKAGES)) {
  const sources = changed.filter((file) => file.startsWith(`${pkgDir}/src/`) && file.endsWith(".ts")
    && !file.endsWith(".test.ts") && !file.endsWith(".d.ts"));
  if (!sources.length) continue;
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), `tradelab-${installedName}-`));
  console.log(`building ${pkgDir} (${sources.length} changed source file(s))`);
  const tsc = spawnSync(process.execPath, [path.join(repo, "scripts/run-tsc.mjs"), "--outDir", outDir], {
    cwd: path.join(repo, pkgDir), stdio: "inherit", env: { ...process.env, PAPERCLIP_TSC_EMIT_ONLY: "1" },
  });
  if (tsc.status !== 0) { console.error(`tsc failed for ${pkgDir}`); process.exit(1); }
  for (const source of sources) {
    const relJs = source.slice(`${pkgDir}/src/`.length).replace(/\.ts$/, ".js");
    const built = path.join(outDir, relJs);
    if (!fs.existsSync(built)) { console.error(`missing build output ${built}`); process.exit(1); }
    plan.push({ built, rel: path.join(installedName, "dist", relJs) });
  }
}

const manifest = readManifest();
for (const { built, rel } of plan) {
  const target = path.join(install, rel);
  const backup = path.join(backupRoot, rel);
  console.log(`${flag("--dry-run") ? "would deploy" : "deploy"} ${rel}`);
  if (flag("--dry-run")) continue;
  if (!manifest.files.includes(rel)) {
    // Keep the stock release file once; later deploys must not overwrite it.
    if (fs.existsSync(target) && !fs.existsSync(backup)) {
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.copyFileSync(target, backup);
    }
    manifest.files.push(rel);
  }
  fs.copyFileSync(built, target);
  // A stale source map would point at the release code; drop it.
  fs.rmSync(`${target}.map`, { force: true });
}
if (!flag("--dry-run")) {
  fs.mkdirSync(backupRoot, { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify({ base: BASE, head: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(), files: manifest.files }, null, 2));
  console.log(`done: ${plan.length} file(s); backup and manifest in ${backupRoot}`);
}
