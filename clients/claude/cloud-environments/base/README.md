# base

My default cloud environment, and the starting point for any other: it
has this repo's plugins and nothing specific to one project. Used by
`claude --cloud` runs, sessions started at claude.ai/code, and the
`pr-automate` routine. Named `agent-tooling` until 2026-12-07.

## What it sets up

- **Plugins.** `setup.sh` adds the `nickawilliams` marketplace from GitHub
  and installs `auto-title`, `open-threads`, and `pr`. A cloud session
  installs no plugins on its own, so this script is the only way they
  load there.
- **Network.** Full access, because plugin installs and `pr` reviews
  reach hosts outside the default allowlist.
- **Variables.** None.

## Things to remember

- The setup script's result is cached in a snapshot for about seven
  days. A change to the script forces a rebuild on the next session.
- The marketplace comes from GitHub, not from a clone, so plugins update
  in the background after a session's first message instead of staying
  frozen at the snapshot.
- Every step in `setup.sh` tolerates failure. A non-zero exit would stop
  the session from starting at all.
- To use the environment from the CLI, pick it once with `/remote-env`.

## Changing it

Edit the files here, then, from the directory above this one, in a
session with the `cloud-env` plugin (or with
`../plugins/cloud-env/bin/cloud-env` from a terminal):

```bash
cloud-env diff base
cloud-env apply base
```
