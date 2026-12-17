# tradelab branch: local fixes on top of a Paperclip release

The running Paperclip is the npm release (`paperclipai`, see `BASE` in `deploy.mjs`).
This branch keeps small fixes as commits on top of that release commit.

## Deploy
1. Stop the Paperclip server (no active runs).
2. `volta run --node 24 node tools/tradelab/deploy.mjs` — rebuilds the changed
   packages with the release compiler settings and copies only the changed
   JavaScript files into the install. The files it replaces are kept once in
   `tradelab-overlay-backup/` next to the install.
3. Start the server.

`--dry-run` lists the files; `--restore` puts the replaced files back.

## Build notes (Windows)
- Check out with `core.autocrlf=false`: CRLF inside SQL template literals changes the emitted code.
- First time: `pnpm install --frozen-lockfile --ignore-scripts --filter "@paperclipai/server..."`, then build the
  workspace deps with `npm_config_script_shell=<Git>/bin/bash.exe pnpm --filter "@paperclipai/server^..." run build`
  (package scripts use POSIX shell). `paperclip-runner` needs Rust and is not required for the overlay.

## Updating to a new release
`git fetch upstream`, rebase `tradelab` onto the new release commit, set `BASE`, `npm install` the release in the app,
then deploy again.

## Upgrade script and watchdog (outside this repo)
`upgrade-paperclip.ps1 -Version <release>` next to the install does stop → cold DB copy → npm install → deploy → start.
A Task Scheduler watchdog (`watchdog.ps1`) restarts a dead server and pauses agents while the model API is unreachable;
pauses rely on the agent-execution-stop fix in this branch.
