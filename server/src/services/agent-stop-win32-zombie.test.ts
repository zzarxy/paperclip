import { describe, expect, it } from "vitest";
import { isExitedWindowsProcess } from "./hot-restart.js";
import { LEGACY_STOP_PROOF_HORIZON_MS, legacyStopProofExpired } from "./agent-execution-stop.js";

const listed = '"node.exe","4321","Console","1","52,000 K"\r\n';
const none = "INFO: No tasks are running which match the specified criteria.\r\n";

describe("isExitedWindowsProcess", () => {
  it("treats a PID missing from tasklist as exited on Windows", async () => {
    const calls: string[][] = [];
    const exited = await isExitedWindowsProcess(4321, {
      platform: "win32",
      runCommand: async (command, args) => { calls.push([command, ...args]); return none; },
    });
    expect(exited).toBe(true);
    expect(calls[0]).toEqual(["tasklist.exe", "/FI", "PID eq 4321", "/FO", "CSV", "/NH"]);
  });

  it("keeps a listed PID alive", async () => {
    expect(await isExitedWindowsProcess(4321, { platform: "win32", runCommand: async () => listed })).toBe(false);
  });

  it("does not confuse another PID that only contains the digits", async () => {
    const other = '"node.exe","43210","Console","1","52,000 K"\r\n';
    expect(await isExitedWindowsProcess(4321, { platform: "win32", runCommand: async () => other })).toBe(false);
  });

  it("never claims exited when the process list cannot be read", async () => {
    const failing = async () => { throw new Error("tasklist timed out"); };
    expect(await isExitedWindowsProcess(4321, { platform: "win32", runCommand: failing })).toBe(false);
  });

  it("is a no-op on other platforms", async () => {
    expect(await isExitedWindowsProcess(4321, { platform: "linux", runCommand: async () => none })).toBe(false);
  });
});

describe("legacyStopProofExpired", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  it("expires a run finished longer ago than the horizon", () => {
    const finishedAt = new Date(now.getTime() - LEGACY_STOP_PROOF_HORIZON_MS - 1);
    expect(legacyStopProofExpired({ finishedAt }, now)).toBe(true);
  });
  it("keeps a recent or unfinished run unproven", () => {
    expect(legacyStopProofExpired({ finishedAt: new Date(now.getTime() - 60_000) }, now)).toBe(false);
    expect(legacyStopProofExpired({ finishedAt: null }, now)).toBe(false);
  });
});
