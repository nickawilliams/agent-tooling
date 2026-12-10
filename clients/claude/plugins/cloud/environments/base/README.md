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
- **Variables.** `PR_REVIEW_FIRE_URL` and `PR_REVIEW_FIRE_TOKEN`, the
  address and token of the `pr` review task's API trigger. The discovery
  task uses them to start one review run per PR. They come from the work
  1Password vault.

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

## Work account only, for now

The two variables point at the work vault, so this definition is applied
to the work account and nowhere else. Apply it from under
`~/Projects/Clearstory`, with `OP_ACCOUNT` set to the work 1Password
account. Applied anywhere else, it would try to push the work token into
that account's environment. The personal `base` environment exists but
is no longer kept in step.

Shortcuts, and what they should become:

- *Every session in `base` can read the trigger token.* It only starts a
  review of a named PR, so the exposure is small. It moves to an
  environment of its own if `base` is ever shared, or if a token ever
  grants more than that.
- *The definition names one account's vault.* The better version is the
  per-account layer in `DESIGN.md`, or a line here naming the account
  that `cloud-env` checks before applying.

## Changing it

Edit the files here, then, in a session with the `cloud` plugin (or
with `clients/claude/plugins/cloud/bin/cloud-env` from a terminal):

```bash
OP_ACCOUNT=team-extracker.1password.com cloud-env diff base
OP_ACCOUNT=team-extracker.1password.com cloud-env apply base
```
