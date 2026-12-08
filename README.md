# agent-tooling

A central repository for my custom AI agent tooling: skills, plugins,
hooks, MCP servers, prompts, instructions, and the scripts around them.
Claude Code is the only client in use today.

This README describes the repo as it is. [DESIGN.md](DESIGN.md) is the
living master plan: the priorities, the target structure, and the open
questions. The repo grows toward that plan one real addition at a time.

## Layout

```
agent-tooling/
├── .claude-plugin/
│   └── marketplace.json    # the `nickawilliams` plugin marketplace
├── common/
│   └── instructions/       # client-neutral AGENTS.md, linked as each config dir's CLAUDE.md
├── clients/
│   └── claude/             # everything for Claude Code
│       ├── cloud-environments/ # cloud environment definitions, synced by the cloud-env plugin
│       ├── hooks/          #   linked hooks, each with a settings fragment merged into the config dir
│       ├── output-styles/  #   linked output styles
│       ├── plugins/        #   plugins, installed from the marketplace
│       ├── scripts/        #   the install script and the VS Code process wrapper
│       └── skills/         #   linked skills
├── AGENTS.md               # guidelines for agents working in this repo
├── DESIGN.md               # master plan
└── README.md
```

Items start complete inside `clients/<client>/`. The shared `common/` layer
holds what is client-neutral by design, so far the global instructions;
other items are extracted into it only once a second client uses them
(see DESIGN.md).

## Plugins

| Plugin | Skills |
|---|---|
| `auto-title` | `/auto-title`, `/auto-title:slug` |
| `cloud-env` | `/cloud-env` |
| `open-threads` | `/ot` (a mod: no skills) |
| `pr` | `/pr:review`, `/pr:address`, `/pr:sweep`, `/pr:automate` |
| `relay` | `/dispatch`, `/pickup` |
| `work` | `/standup`, `/15five`, `/state-the-nature`, `/ready-room`, `/make-it-so` |

`/pr:review` and `/pr:sweep` take their Slack channel from `--channel`,
else the foreman project the working directory is in (its
`notification.channels.review`, the channel `foreman review` announces
PRs in), else the plugin's `slack_channel` setting (in `/config`).
`/pr:review` marks the post linking the PR with `:eyes:` when it starts
and with `:pr-approved:`, `:pr-changes-requested:`, or `:pr-commented:`
once a review is submitted, flipping the outcome as later rounds change
it.
`/pr:sweep` finds unreviewed PRs there and catches up posts whose reviews
were submitted elsewhere. Leave the setting empty to skip Slack.

`work` asks for its settings at install (work email, Slack user ID, Jira
site, standup channel and calendar events, repo globs, a session
directory regex, and the foreman project root). Change them later in
`/config` or with `claude plugin configure work`. `/standup` also uses a
Graphiti memory server when one is configured. `/make-it-so` drives the
`foreman` CLI, which must be on `PATH`.

The linked `mail-send-guard` hook gates the Mail MCP server's send
tools: it asks before every send, even in `bypassPermissions` mode, and
denies an `smtp_send_message` call that carries hand-built threading
headers, pointing at `smtp_reply_message` instead.

`relay` ships a `SessionStart` hook that announces work dispatched to a repo
and still waiting there. Its one setting, `cross_config_transcripts`,
decides whether `/pickup` asks before reading the sending session's
transcript from another Claude Code config directory (`ask`, the default)
or reads it outright (`read`). Its oh-my-posh status-line count is separate glue
at `~/.config/oh-my-posh/claude-statusline.sh`, pointed at the script in
this checkout.

`auto-title` names a session after the skill that starts it. A skill in
any plugin opts in with an executable named `auto-title` beside its
`SKILL.md`; it gets the prompt payload on stdin and prints the title's
fields as JSON (or a finished title), or nothing to decline. Titles read
`<issue> · <name> · <verb>`, so every session for one piece of work
shares a prefix and says what the work is. The name is the slug of the
issue's or PR's title, two to five words picked by a short headless
model call (Haiku, about two seconds) and cached per title under the
plugin's data directory, or the slug already in the branch or workspace
name, verbatim. `/auto-title:slug <title>` prints that slug from the
same cache, and `/make-it-so` names branches with it, so a branch and
the sessions for its issue carry the same words; `--slug <slug>` on
`/make-it-so` overrides both. `AUTO_TITLE_SLUG_MODEL=none` in the
launching shell uses the fixed rule instead (a leading key or `Area ::`
dropped, an outline prefix such as `A.` kept, stopwords removed, five
words at most), which is also the fallback when the model is
unreachable or slow. `/work:state-the-nature`,
`/work:ready-room`, and `/work:make-it-so` give
`ABC-123 · timecard-sync-drops-overtime · triage`, `… · plan`, and
`… · implement`, taking the issue from the prompt or, failing that, the
branch or worktree path, and the name from the branch or workspace
slug, else `--slug`, else from Jira when the directory is inside a
foreman project. `/pr:review` (or bare `/review`) gives
`ABC-123 · timecard-sync-drops-overtime · review → <repo>#<n>`, taking
the issue from `--issue=<key>`, else the PR's branch name, else its
title, and the name from the branch's slug, else the PR's title. The PR
is the one on the prompt (`3442`, `api#3442`, `acme/api#3442`, or a
URL), else the current branch's, else the only open one among the
checkouts below the working directory; when several have one,
`/pr:review` picks and names the `/auto-title` command that titles the
session.
`/work:15five` gives `15five.check-in → 2026-W39`, the ISO week of the
check-in, and `/work:standup` gives `standup → 2026-11-06`, the
reference day. An unknown field is dropped
(`dedupe-vendor-imports · plan`, `review → <repo>#<n>`). A name set with
`/rename` is never overwritten. A session made with `/branch` takes the
title of the session it came from, as
`ABC-123 · timecard-sync-drops-overtime · branch-implement`, in place
of Claude Code's name for it (the first prompt); it shows at once and
is saved by the branch's first prompt. `/branch <name>` keeps the name
you typed. To name a session after the fact, run
`/auto-title`: it replays the last skill invoked in the session, or the
one you give it (`/auto-title /pr:review 3442`), and sets the title even
if one exists. `/auto-title status` shows the handlers found at the last
session start and any problem that has disabled it. Needs `jq` and
`claude` on `PATH`.

`open-threads` is a mod (a TypeScript hooks module) that keeps the Open
Threads register outside the conversation, in a store keyed by session,
so handles survive compaction and a resume. The model changes the
register through one tool, which assigns each `OT{n}` handle; a thread
is `open`, `waiting`, `parked`, or `closed`. The rules for keeping the
register are the tool's own description (`hooks/convention.ts`, the one
copy), and the register rides beside every prompt. The plugin adds
nothing to the system prompt, so it works the same where a host stops
plugins doing that, as an Enterprise account does. The model writes no
list of threads in its replies: when a turn changes a thread the reply
doesn't mention, the plugin adds one line saying so.

In the transcript a change draws as one line, `Open Threads: OT5 and OT9 updated,
OT13 closed`, in place of the tool call's arguments and the register it hands
back; ctrl+o shows the call in full. A change the tool refused gets its own
line beneath, in the error color.

A band above the prompt is the one view of the register: in the
terminal a bordered box, with one
row per thread (a mark for its status, then the handle in bold, then its
text, drawn as Markdown and wrapped onto as many lines as it needs), open threads only by default, and a last line counting the statuses
not listed.

The first word after `/ot` decides what it does. Bare, it turns the band
off or back on. A status (`open`, `waiting`, `parked`, `closed`, `active`
for all but closed, or `all`) sets what the band lists, with `--sort=id`
or `--sort=status` for the order, and `/ot reset` goes back to the
defaults. A verb acts on threads by handle: `/ot close 7 [reason]`,
`/ot park 7, 9 [reason]`, `/ot reopen 7`, and `/ot show 7`, which prints
a thread with its context and history. `/ot debug` says where the band
draws. The list is printed in the transcript only where no band shows
it.

Handles followed by words answer those threads in one step:
`/ot 7, 9 go ahead` sends `OT7, OT9: go ahead` to the model.

Handles alone, `/ot OT7` or `/ot OT3, OT4 and OT65`, have the model
ask about those threads in Claude Code's question dialog: a tab per
thread, four to a dialog, each offering the answers its thread calls
for. The model then acts on the answers in the same turn. Pressing a
handle in the band asks about that thread straight away; settings can
make a press build the command instead, `/ot OT7, OT9`, or write an
`OT7: ` answer line or a comma-joined citation.

Settings (`/config`) cover the default filter and sort, whether the
marks are Nerd Font icons, and what a press does. The plugin replaced the "Open Threads" section of the global
instructions on 2026-12-01. A session that was already running picks it
up on `/reload-plugins`. Check the plugin with `claude plugin validate`
and `claude plugin test` on its folder.

## Cloud environments

The `cloud-env` plugin keeps Claude Code cloud environments in version
control. Each directory under `clients/claude/cloud-environments/`
defines one: a `README.md` saying what it is for, an `environment.yaml`,
and a `setup.sh` script. Its `cloud-env` command syncs a definition with the
live environment of the same name. In a session, `/cloud-env diff base`
runs it, or ask in words; the command is on the Bash tool's `PATH` while
the plugin is enabled. From a terminal it is
`clients/claude/plugins/cloud-env/bin/cloud-env`. Like `terraform
apply`, it works on the definitions in the directory it is run from, or
takes a path:

```bash
cloud-env list                   # live environments and their definitions
cloud-env diff base              # what apply would change
cloud-env apply base             # make the live environment match
cloud-env import <name>          # write a definition from a live one
```

```yaml
description: What the environment is for
network:
  allowed_hosts: ["*"]
  allow_default_hosts: true
variables:
  NODE_ENV: production
  API_KEY: op://$CLOUD_ENV_VAULT/service/api-key
  SET_BY_HAND:                  # no value: keep what is set live
network_secrets:
  - host: api.example.com
    value: op://$CLOUD_ENV_VAULT/example/token
  - host: by-hand.example.com   # no value: managed in the web dialog
```

A value starting with `op://` is a 1Password secret reference, resolved
with `op inject` when it is needed; set `CLOUD_ENV_VAULT` (or whatever
variable the reference uses) per account. A network secret is a token
sent in a header (`header` and `prefix` default to `Authorization` and
`Bearer`).

`apply` never deletes on its own. A variable or network secret that is
live but not listed is reported and left alone; `--prune` removes those.
One listed without a value is treated as managed by hand and never
touched. A listed secret that already exists is left as it is, since
its value can't be read back: `--rotate` rewrites them all and
`--rotate=<host>` rewrites one. `diff` takes the same flags to preview.

It acts on the account the active config dir is signed in to
(`CLAUDE_CONFIG_DIR`, else `~/.claude`) and prints which one before doing
anything. Nothing is stored locally: the directory name is the
environment's name. The plugin knows nothing about where definitions
are kept; mine are in `clients/claude/cloud-environments/`.

The script uses the undocumented API behind claude.ai/code, so it may
need fixing when that changes. Creating an environment (`apply
--create`) is untested, and secret references have only been run
against a stand-in for `op`. Sharing and archiving still happen in the
web dialog. Needs `curl`, `jq`, and `yq`, plus `op` for references.

## Install

On my machines the dotfiles installer runs these steps; they are listed
here for doing them by hand.

Run these for each Claude Code config dir in use (`~/.claude` by default,
or whatever `CLAUDE_CONFIG_DIR` points at).

1. Add the marketplace. From a local checkout, edits apply in place on
   `/reload-plugins`:

   ```bash
   claude plugin marketplace add ~/Projects/agent-tooling
   ```

   Elsewhere, use `nickawilliams/agent-tooling` instead.
2. Install the plugins:

   ```bash
   claude plugin install auto-title@nickawilliams
   claude plugin install cloud-env@nickawilliams
   claude plugin install open-threads@nickawilliams
   claude plugin install pr@nickawilliams
   claude plugin install relay@nickawilliams
   claude plugin install work@nickawilliams
   ```

   `work` declares `auto-title` as a dependency, so installing it alone
   pulls `auto-title` in.

3. Link the global instructions (as the config dir's `CLAUDE.md`) and the
   linked skills, hooks, and output styles (such as `/recall`, the
   outbound-mail guard, and `ELI5`), merging each hook's settings fragment
   into the config dir's `settings.json`. Pass every config dir you use,
   and check them later with `install doctor`. The script needs `jq`:

   ```bash
   clients/claude/scripts/install [config_dir...]
   ```

   A config dir opts out of an item with a `.agent-tooling-ignore` file,
   one `kind/name` per line, such as `skills/make-it-so`.

4. For cloud sessions, create the `base` cloud environment
   from its definition, and pick it with `/remote-env` so
   `claude --cloud` uses it:

   ```bash
   cd clients/claude/cloud-environments
   ../plugins/cloud-env/bin/cloud-env apply --create base
   ```

   Its setup script installs the marketplace and the `auto-title`,
   `open-threads`, and `pr` plugins on the session's VM. Session titles
   don't follow `auto-title` there; the claude.ai name only changes with
   `/rename`.

5. If a project's `.envrc` sets `CLAUDE_CONFIG_DIR`, point the VS Code
   extension's `claudeCode.claudeProcessWrapper` setting at
   `clients/claude/scripts/claude-vscode-wrapper`. It runs the CLI through
   `direnv exec` for the workspace, so VS Code and the terminal use the
   same config dir.
