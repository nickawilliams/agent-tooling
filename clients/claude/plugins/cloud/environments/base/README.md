# base

My default cloud environment, and the starting point for any other: it
has this repo's plugins and nothing specific to one project. Used by
`claude --cloud` runs, sessions started at claude.ai/code, and the
`pr-automate` routine. Named `agent-tooling` until 2026-12-07.

## What it sets up

The aim is the same Claude Code setup a workstation has, as far as the
cloud allows.

- **Plugins.** `setup.sh` adds the `nickawilliams` marketplace from GitHub
  and installs `auto-title`, `open-threads`, and `pr`. A cloud session
  installs no plugins on its own, so this script is the only way they
  load there.
- **Linked items.** `setup.sh` clones this repo to `/opt/agent-tooling`
  and runs `clients/claude/scripts/install` against `/root/.claude`, the
  same script a workstation uses. That links the skills, the output
  styles, and the hooks. It fetches `module-sh` first, since `install`
  needs it.
- **Not the global instructions.** `setup.sh` writes an
  `.agent-tooling-ignore` that leaves them out. They assume I am
  present: their rule to stop when Graphiti is unavailable halted a
  `claude --cloud` session, which has no connectors (tested
  2026-12-09). The intended fix is to split them so the parts that hold
  unattended load everywhere.
- **Network.** Full access, because plugin installs and `pr` reviews
  reach hosts outside the default allowlist.
- **Variables.** None.

## Things to remember

- The setup script's result is cached in a snapshot for about seven
  days. A change to the script forces a rebuild on the next session.
- Plugins come from GitHub, so they update in the background after a
  session's first message. Linked items point into the clone, so they
  stay as they were when the snapshot was built.
- A session started with `claude --cloud` has no connectors. A scheduled
  task has the ones in its own settings.
- Every step in `setup.sh` tolerates failure. A non-zero exit would stop
  the session from starting at all. What happened is in
  `/root/setup.log` on the VM.
- To use the environment from the CLI, pick it once with `/remote-env`.

## Changing it

Edit the files here, then, in a session with the `cloud` plugin (or
with `clients/claude/plugins/cloud/bin/cloud-env` from a terminal):

```bash
cloud-env diff base
cloud-env apply base
```
