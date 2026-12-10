# Design

The master plan for this repo: where it is headed, not where it is. The
README describes the repo as it actually is today.

This is a living document. The repo's real shape comes from what each new
piece of content actually needs. This plan keeps those pieces cohesive. When
an addition doesn't fit the plan, either move the repo toward the plan or
revise the plan, and say which in the commit. Rework any part of it when
reality shows it was wrong.

Each section carries a status:

- **Adopted**: the repo works this way today.
- **Not yet**: the intended direction, not built.
- **Open**: undecided; settle it when real content forces the question.

## Purpose

*Adopted.*

A central repository for all of my custom AI agent tooling. It should be
DRY and support multiple clients. It should reduce vendor lock-in, but not
at all costs. Claude Code is the only client in use today.

It is meant to hold:

- Skills (Agent Skills `SKILL.md` folders)
- Claude Code plugins, mods (panes, bands, status lines, toasts), and hooks
- MCP servers written locally (cloud-hosted MCP services live in
  `~/Projects/mcp`)
- Subagent definitions, slash commands, and prompt templates
- Shared instructions (`CLAUDE.md`, `AGENTS.md`) and their parts
- Settings fragments, scripts, workflows, and playbooks
- Configs for tools around the agents, such as the oh-my-posh status line
- Cloud routines (scheduled tasks) and their local triggers
- Cloud environment definitions and the script that applies them

## Priorities

*Adopted (draft order, may be revised).*

1. **Works for me today.** Adding or editing an item is low-friction, and
   changes take effect quickly.
2. **Easy to rebuild on a new machine.** Setup works even after I've
   forgotten how a thing works.
3. **Single home.** Each item has exactly one editable copy, in this repo.
   Clients use it from a checkout through their own install mechanism (the
   marketplace, or the item's setup step), never through copies kept in
   sync by hand.
4. **Portable content.** Open formats, with harness glue kept separate so
   moving to another client is mechanical.
5. **Multi-client support.** Built when a second client is actually in use,
   not before. Keeping items DRY across clients (extracting `common/`)
   belongs here.

When ease of use today conflicts with portability, ease of use wins, except
where portability is cheap. Ease of use does not justify a second copy: a
scattered copy may exist briefly while an item moves in, never as a resting
state.

Bringing items in from `~/.claude` and project `.claude/` directories
serves both #2 and #3, since a machine can only be rebuilt from the repo if
everything lives in it.

## Content versus glue

*Adopted.*

The expensive parts to write are already in open formats: Agent Skills
`SKILL.md`, MCP, and `AGENTS.md`. The Claude-specific parts are glue: plugin
manifests, hooks, routines, tool names such as `AskUserQuestion`, launchd and
Keychain setup. Glue is cheap to rewrite.

So the guard against lock-in is a writing habit, not a directory rule: keep
glue out of `SKILL.md` content where that's easy. Where it isn't easy, keep
the glue and move on.

Anything that runs off this machine must not assume local-only tools. That
covers hook scripts shipped in a plugin and anything a cloud routine runs.
In particular, such scripts don't use `module-sh`, even though the shell
style guide in my global `CLAUDE.md` otherwise calls for it. They depend
only on what the target environment is known to provide.

## Layout

### Client-first

*Adopted.*

Each item starts complete inside `clients/claude/`, in whatever shape it
needs. Nothing goes in `common/` while Claude Code is the only client:
deciding up front where the shared line falls is a guess that one client
can't test, and it costs effort on every item.

### Target layout

*Not yet.* Reached by extraction, once a second client is in use.

```
agent-tooling/
├── common/                 # client-neutral source, the only copy of each item
│   └── <type>/             #   skills, agents, commands, mcp, instructions, …
│       └── <name>/
├── clients/                # client-specific items, and overlays on common/
│   └── <client>/           #   claude (later: codex, gemini, …)
│       └── <type>/         #   plugins, mods, hooks, settings, or a common type
│           └── <name>/
└── dist/                   # build output; gitignored, never hand-edited
    └── <client>/
```

- **When to extract.** Move an item to `common/` when a second client
  actually uses it, or when it is client-neutral by design, as the global
  `AGENTS.md` is; that file started `common/` on 2026-11-02. Extract the part both clients share, and leave each
  client's glue in `clients/<client>/` as an overlay.
- **Overlays.** An item in `clients/<client>/` with the same type and name as
  one in `common/` adds to or replaces parts of it for that client.
- **`common/` at the root.** It is the base layer every client inherits, not
  a client, so it doesn't sit under `clients/`. If a layer shared by only
  some clients ever appears (e.g. Codex and ChatGPT), switch to a neutral
  parent such as `layers/{common,openai,claude}/`.

### Packages

*Adopted* for where plugins live; *open* for includes.

A Claude plugin lives at `clients/claude/plugins/<name>/`, with its manifest
and everything it ships, skills included. Packaging rules differ per client,
so there is no client-neutral package format. If the same include lists
start repeating across clients, move them to `common/packages/`.

Once `common/` exists, a plugin will need to pull items in from it. See
the open questions on includes.

### Linked items

*Adopted.* Linked by `clients/claude/scripts/install`, checked by
`install doctor`. Called "standalone items" until 2026-11-02; renamed for
what happens to them rather than for what they aren't.

An item that isn't part of any plugin lives at its kind's directory under
`clients/claude/`, and the install script symlinks it into each config dir:

| Kind | Source | Linked as |
|---|---|---|
| Skill | `skills/<name>/` | `<config_dir>/skills/<name>` |
| Output style | `output-styles/<name>.md` | `<config_dir>/output-styles/<name>.md` |
| Hook | `hooks/<name>/` | `<config_dir>/hooks/<name>`, plus its `settings.json` fragment merged into `<config_dir>/settings.json` |
| Instructions | `common/instructions/AGENTS.md` | `<config_dir>/CLAUDE.md` |

Sources are under `clients/claude/` except the instructions, which are the
first item in `common/` and link to the fixed file name Claude Code reads.

**Opting out.** A config dir lists items it doesn't want in
`<config_dir>/.agent-tooling-ignore`, one `kind/name` per line as linked
(`skills/make-it-so`, `output-styles/eli5.md`). `install` skips them and
removes their link and settings entries if present; `doctor` reports a
lingering link as stale. The file is named for this repo because it sits
in a directory Claude Code owns. Its first use keeps the GitHub
`make-it-so` out of the Clearstory config dir, where the bare
`/make-it-so` must fall through to `work:make-it-so`; a personal skill
would otherwise win the name.

**Settings fragments.** A hook has no discovery directory: Claude Code
reads hooks from `settings.json`. So a hook item is a directory holding
the script and a `settings.json` fragment, the `hooks` object its entries
belong in, with the literal `{{config_dir}}` standing for the config dir
(hook commands get no variable for it). `install` substitutes the path,
adds each entry the config dir's `settings.json` lacks, and removes
entries it owns that no item wants any more; `doctor` reports both. An
entry is owned when one of its commands names a path under
`<config_dir>/hooks/`. Nothing else in the file is touched; `jq` rewrites
it and keeps its two-space layout. The permission allowlist stays out of
the repo: it grows with every approval, so a fragment would be a second
copy to keep in step by hand, and bypass mode makes it inert anyway.

**Plugin or linked.** Ease of install doesn't decide it: both install in
one step from the same single copy. Make an item part of a plugin when it
belongs to a bundle, needs plugin-only features (`userConfig`,
`${CLAUDE_PLUGIN_ROOT}`), or is meant for other people. A hook on its own
is linked too; a hook that belongs with a skill ships in that skill's
plugin, as `relay`'s does. Keep an item linked when it is personal, stands
alone, and a namespace would add nothing, or when it must not ship in a
plugin at all, such as a personal override of a built-in command name (see
[Command names](#command-names)). A plugin reaches everyone who installs
it; linked items reach only my machines. Promote a linked item into a
plugin once it gains siblings or needs a plugin feature.

## Distribution

### Root marketplace on `main`

*Adopted.*

The marketplace is named `nickawilliams`, the same identifier as my npm
scope, so install ids read `<plugin>@nickawilliams`. A generic name such as
`agent-tooling` adds no information and is likelier to collide with another
marketplace on the same machine.

`.claude-plugin/marketplace.json` sits at the root of `main`, with entries
pointing straight at `./clients/claude/plugins/<name>`. `main` is then
directly installable:

```bash
claude plugin marketplace add nickawilliams/agent-tooling    # remote
claude plugin marketplace add ./                             # local dev
```

With a local directory marketplace, edits apply on `/reload-plugins` or at
the next session start, with no build step. For a one-off test:
`claude --plugin-dir ./clients/claude/plugins/<name>`.

### Build and `dist` branch

*Not yet.* Needed only once `common/` exists and must be merged in.

The build merges `common/` with `clients/<client>/` into `dist/<client>/`
by copying, never symlinking, and CI publishes `dist/claude/` as the root of
a `dist` branch. Then:

- Install from `nickawilliams/agent-tooling@dist`.
- Local dev registers `./dist/claude` once, rebuilds on save with a file
  watcher (e.g. `watchexec`), and runs `/reload-plugins`.
- **Trade-off:** moving from the root marketplace to `dist` changes the
  install ref, so every existing install has to be pointed at the new one.
- Build script: bash, following the shell style guide in my global
  `CLAUDE.md`. After CI exists, test `marketplace add …@dist` end to end.

### Claude Code marketplace constraints

Reference facts, checked against code.claude.com docs on 2026-10-07.
Recheck before relying on them.

- A git-hosted marketplace needs `.claude-plugin/marketplace.json` at the
  root of the ref. `marketplace add` has no subdirectory option, and
  `--sparse` only limits the checkout.
- `owner/repo@ref` and `owner/repo#ref` both pin a branch or tag.
- Relative plugin sources must start with `./` and must not contain `..`.
  Each entry's `name` must match the `name` in that plugin's `plugin.json`.
- A plugin can't declare components outside its own directory: a `..`
  path or a symlink leading out of the plugin is rejected. The exception is
  a symlink to another plugin in the same marketplace (rechecked
  2026-10-28). A plugin can also declare `dependencies` on other plugins.
- A directory marketplace reads plugins in place: edits apply at the next
  session start or on `/reload-plugins`.
- Not chosen: a `command` plugin source runs a command at install time and
  installs the directory it prints.

### Command names

*Adopted.* Reference facts, from the docs and tests on Claude Code 2.1.308
(2026-10-28).

- A plugin skill always runs as `/<plugin>:<skill>`. It also answers to the
  bare `/<skill>`, but only while no other command uses that name. The
  plugin name is never a command on its own. A skill named after its
  plugin is what makes `/<plugin>` work.
- When names collide, the bare name goes to, in order: a personal skill,
  a project skill, a built-in command or alias, then a plugin skill.
- So a plugin skill can't take a name a built-in alias holds, such as
  `/review` (an alias of `/code-review`). Setting `skillOverrides` to turn
  `code-review` off doesn't free the alias, it just makes `/review` fail.
  `disableBundledSkills` frees it, but turns off every bundled skill.
- To claim such a name, use a personal [linked skill](#linked-items)
  that forwards to the plugin skill, with `disable-model-invocation: true`
  so Claude only sees the real one. Keep it out of the plugin, so other
  people who install the plugin keep the built-in.
- Skills that call each other, and routine prompts, use the full
  `/<plugin>:<skill>` name, which a later install can't take over.
- A typed `/<skill>` is expanded inline with no tool call, so only a
  `UserPromptSubmit` hook sees it, as the raw text. A skill that forwards
  to another invokes it through the `Skill` tool, which fires
  `PreToolUse` with `tool_input.skill` (tested 2026-11-04).

## Consumers

*Not yet.*

Two things read this repo, and the layout has to serve both:

- **The plugin marketplace**, as above.
- **Cloud routines** (Claude Code scheduled tasks), which clone the repo.
  Checked against code.claude.com/docs/en/routines.md on 2026-10-28:
  - Triggers are schedule, API, and GitHub, and one routine can combine
    them. Schedules run at most hourly.
  - The API `/fire` endpoint allows 30 fires per hour per routine and 100
    per account. Its optional `text` arrives wrapped in
    `<routine-fire-payload>` as untrusted data, and the routine's prompt
    must opt in to acting on it.
  - Cloud runs don't read `~/.claude/skills`, and plugins enabled only in
    user settings don't load. Skills load from the cloned repo's
    `.claude/skills/` and from skills enabled on the claude.ai account.
  - claude.ai connectors such as Slack are available.
  - Plugins: a cloud session installs none on its own. A repo's
    `enabledPlugins` and `extraKnownMarketplaces` are read but not acted
    on, since adding a marketplace needs the trust dialog cloud never
    shows, and user settings aren't read at all. What works, tested
    2026-11-04 in three sessions on an Anthropic-hosted environment: a
    custom environment's setup script running
    `clients/claude/plugins/cloud/environments/base/setup.sh` (then
    `clients/claude/scripts/cloud-setup`). The script runs as root with
    `HOME=/root`, `claude` on `PATH`, and `CLAUDE_CODE_REMOTE=true`;
    the session runs as the same user, so what the script installs
    under `~/.claude/plugins` is what the session loads, hooks included.
    `git clone` of a public repo works through the proxy whether or not
    the repo is attached (the documented 403 covers API and archive
    requests). The install is frozen in the environment snapshot for up
    to seven days; editing the setup script forces a rebuild.
  - The cloud clone is built from a seed bundle and has **no remote**,
    so `git remote get-url origin` is empty and anything that starts
    from `gh pr view` has nothing to resolve against. `gh api
    repos/<owner>/<repo>/…` works once the repo is attached. The web
    UI's "Add repository" sends the session a prompt to clone a second
    copy; it doesn't attach the existing clone.
  - Hook-set session titles don't reach the claude.ai session name. A
    `UserPromptSubmit` hook's `sessionTitle` does set the title in the
    cloud session itself: a later hook payload carries it as
    `session_title`, and `claude --teleport` of that session shows it in
    the terminal. Only the name in the claude.ai sidebar ignores it,
    following `/rename` and the server's own naming alone. So
    `auto-title` can't name cloud sessions where you look for them; see
    its section. Hooks added to `~/.claude/settings.json` mid-session
    are hot-loaded and fire on the next prompt.
  - `AskUserQuestion` works in cloud sessions driven from the claude.ai
    web UI. Tested 2026-11-13 in a session whose only action was one
    question: the card rendered, the chosen option reached the session,
    and the session continued with it. Skills that ask questions run
    unchanged there; only routines, which have no one to answer, need a
    non-interactive path.

Working proposal (open): a routine's prompt says "read
`clients/claude/plugins/<name>/skills/<skill>/SKILL.md` and follow it"
instead of relying on skill discovery.

## Cloud environments

*Adopted 2026-12-07.*

A cloud environment (the VM setup behind `claude --cloud` and
claude.ai/code sessions) is configured in a web dialog, which is easy to
forget between visits. Each one gets a **definition** here, and the
`cloud` plugin pushes it to the live environment.

```
clients/claude/plugins/cloud/
├── bin/cloud-env            # the engine: list, diff, apply, import
├── skills/env/              # /cloud:env, a thin layer that runs it
└── environments/<name>/     # the definitions
    ├── README.md            #   what it is for, what uses it
    ├── environment.yaml     #   description, network, variables, secrets
    └── setup.sh             #   the setup script
```

- **A plugin, with the script as the engine** (2026-12-07). The plugin
  puts `cloud-env` on a session's `PATH` through its `bin/` directory,
  so nothing is added to the shell's own `PATH`, and a session's config
  dir already selects the account. The skill only chooses which call
  to make: diffing and applying stay in the script so they are
  deterministic, keep secrets out of the transcript, and run from a
  terminal or a scheduled job without Claude. Being shipped in a
  plugin, the script is plain bash with no `module-sh`.
- **Named to sit beside the built-ins** (2026-12-08). The plugin is
  `cloud` and the skill `env`, so it is `/cloud:env` in a session next
  to `--cloud` at the shell. A plugin and skill both called `cloud-env`
  gave `/cloud-env`, a bare name the built-in `/remote-env` could well
  be renamed to, since "remote" is the wording being retired
  (`--remote` is already a deprecated alias of `--cloud`); a built-in
  takes a bare name from a plugin skill. The namespaced form can't be
  taken, and leaves room for other cloud tooling such as a session
  picker. The command on `PATH` stays `cloud-env`.
- **The plugin is the container** (decided 2026-12-07). Definitions
  live in the plugin's `environments/`, by the rule under
  [Open questions](#open-questions) that an item stays inside its
  plugin unless it is portable or shared: nothing but `cloud-env`
  reads them, and Claude Code has no native way to load one, so a
  top-level kind would have a single plugin as its only reader. A bare
  name resolves there; an operand with a slash is a path, which is the
  way out when definitions get another home. They would become a kind
  of their own if Anthropic ships a native format or a second consumer
  (Quartermaster, say) appears.
- **What was tried first.** A top-level `cloud-environments/` kind, a
  search path, a private directory per account, and a script that
  found the repo's folder by relative path were each built and removed
  the same day. The per-account directory wasn't in version control,
  and the relative lookup broke installs from the marketplace. The
  same rule as [Client-first](#client-first) applies: build the
  general shape when a real case shows what it is.
- **Account-specific content is still an open, repo-wide matter.** A
  definition is specific to my accounts, and this repo is otherwise
  generic tooling. That is the same tension the `work` plugin has, and
  it is settled with it (see *Work-only definitions* below), not here.

- **`base` is built for its first use, automated PR review** (decided
  2026-12-09), by the rule in `AGENTS.md`: naive now, replaceable, with
  the ideal written down. The ideal is one general-purpose environment
  as close to a workstation as the cloud allows, with every piece drawn
  from a single source. Not built, and parked until a second or third
  use shows the real split:
  - *Layers.* A base layer holds what works anywhere, attended or not,
    and is all a cloud session gets. A workstation layer adds what needs
    me or my machine, and a work layer what is Clearstory's. Layers only
    add, never remove or override, so the base is true everywhere and
    an item's place in the tree says where it applies. The global
    instructions would split along the same line.
  - *Considered and set aside:* an ignore list per target (what applies
    is no longer readable where the content lives) and the same content
    everywhere with conditions written into it (context bloat that
    dilutes what should be used).
  - *Shortcuts in place:* `setup.sh` carries its own list of plugins,
    separate from the config dirs' enabled lists. It also leaves the
    global instructions out, with an `.agent-tooling-ignore` it writes
    before running `install` (decided 2026-12-09). And it is tied to
    the work account: its two variables are 1Password references into
    the work vault, holding the `pr` review task's trigger address and
    token, readable by every session in the environment. A network
    secret can't hold the token; the platform refuses one for
    `api.anthropic.com` (tried 2026-12-09).

  What `base` does today: its `setup.sh` installs the marketplace's
  plugins and then runs `clients/claude/scripts/install` from a clone,
  so the cloud gets its linked items by the same path a workstation
  does. Tested 2026-12-09 in a `claude --cloud` session, before the
  instructions were left out: they were in context, all seven linked
  skills loaded, and the hook was merged into `~/.claude/settings.json` beside the platform's
  own files. Cloud sessions are built for handing off a task, not as a
  remote workstation (`--cloud` creates a session and exits; a terminal
  can't attach to one), so parity is about what a session has, not how
  it is driven. Known gaps:
  - A `claude --cloud` session had no connectors, Graphiti included,
    while a scheduled task has the ones in its own settings. The global
    instructions' rule to stop when Graphiti is unavailable halted such
    a session, which is why they are left out for now.
  - Linked items point into the clone, so they are frozen until the
    snapshot is rebuilt (about seven days, or a script change). Plugins
    update from GitHub and are not.
  - Not shown either way: whether a cloud session has output styles.
  - Not carried: file memory, user settings other than hooks, plugin
    `userConfig`, user-scope MCP servers.

Every file but the README is optional.

- **Definition versus deployment.** A definition says what an
  environment is and names no account, environment ID, or secret. The
  account is whichever one the active config dir is signed in to
  (`CLAUDE_CONFIG_DIR`, else `~/.claude`), so the same definition
  applies to the personal and the work account alike.
- **No local state.** A definition's live environment is the active one
  with the same name as its directory. Names are unique within an
  account (the dialog refuses a duplicate, tried 2026-12-07). The lookup
  is one function, `cloud-env::_resolve`, so the two names can be
  allowed to differ later. Until then a rename is done in the web
  dialog first, then here.
- **Apply is an overlay.** `apply` reads the live config, lays the
  definition over it, writes only what differs, and reads it back to
  confirm.
- **One rule for variables and network secrets** (decided 2026-12-07).
  With no state, the tool can't tell something made in the dialog from
  something removed from the definition, so it never deletes by default
  and the definition can say what is managed by hand:

  | Definition | Live | `apply` |
  |---|---|---|
  | Listed with a value | Missing | Creates it |
  | Listed with a value | Present | Updates a variable that differs; leaves a secret unless `--rotate` names it |
  | Listed without a value | Either | Never touches it; warns when it is missing |
  | Not listed | Present | Reports it; removes it only with `--prune` |

  A secret's value can't be read back, which is why rewriting one takes
  `--rotate`. To drop something, delete its entry and run `apply
  --prune`; to keep a hand-made one through a prune, list it without a
  value, which also records that it exists.
- **Secrets are 1Password references.** A value starting with `op://`
  is resolved by one `op inject` call when it is needed, so nothing
  secret sits in a file. A reference names its vault through a shell
  variable (`op://$CLOUD_ENV_VAULT/item/field`), set per account beside
  `CLAUDE_CONFIG_DIR`, so the definition stays account-neutral.
- **Network secrets carry a `type`.** Only `bearer` (a token in a
  header) is built, on the per-environment route both accounts allow.
  Any other type stops the run with a message, leaving room for the
  dialog's other kinds without changing the file's shape.
- **The API is undocumented.** Found 2026-12-07 in Claude Code 2.1.332:
  `GET /v1/environment_providers` lists, `GET
  /v1/environment_providers/<id>` returns the config, `POST` to the same
  path replaces it, and `POST /v1/environment_providers/cloud/create`
  creates. They take the config dir's claude.ai OAuth token, an
  `x-organization-uuid` header, and `anthropic-beta:
  ccr-byoc-2025-07-29`. The update body is checked strictly, so a
  schema change should fail loudly. Read, update, and the no-op path
  are exercised on the personal account and listing on the Enterprise
  one; create is written from the CLI's own request and untested.
  Neither Anthropic's Terraform provider nor any community one covers
  these environments (checked the same day).

Not covered: sharing and archiving. Network secrets are stored apart
from the environment config, so the config update never disturbs them
(one added in the dialog survived two writing applies, tested
2026-12-07). A variable is part of that config, and the update replaces
all of it: `apply` keeps an unlisted variable only by reading it and
sending it back.

Network secrets, as the claude.ai dialog handles them on a personal
(Max) account, captured 2026-12-07. `cloud-env` uses the simpler route
described after this list, not these.

- Three records under `/v1/code/agent-proxy`, all reachable with the
  same token and headers as the environment routes. A **profile**
  (`capp_…`, listed by `GET /v1/code/agent-proxy-profiles?include_bindings=true`)
  is bound to one environment by a `KIND_ENVIRONMENT` scope. A
  **credential** (`apc_…`) holds the secret. A **rule** (`apr_…`) allows
  the host and injects the credential.
- List: `GET /v1/code/agent-proxy/credentials` and `…/rules`. A
  credential comes back with its id, `display_name`, `host_constraint`,
  `spec_type`, and header names, never the value.
- Add: `POST …/credentials` with `{credential: {agent_proxy_profile_id,
  display_name, host_constraint, spec: {type, headers: [{name,
  secret_value: {inline}}]}}}`, then `POST …/rules` with a rule whose
  `mutations` name the new credential.
- Delete: `DELETE …/rules/<id>`, then `DELETE …/credentials/<id>`.
- Not captured: how the profile and its binding are created for an
  environment's first secret, and replacing a secret in place.
- The Enterprise account answers 403 on all three routes ("requires the
  code:agent-proxy:get permission"), and its dialog offers a different,
  smaller form (Token, or Username and password).

That smaller form uses one higher-level route, which answers the CLI
token on **both** accounts (captured and checked 2026-12-07), so it is
the one `cloud-env` should build on:

- List: `GET /v1/code/agent-proxy/environment-credentials?environment_id=<id>`
  returns `{data: [{credential: {id, display_name, host_constraint,
  spec_type}, header_names}], save_enabled}`. No values.
- Add or replace: `POST` to the same path with `{environment_id, host,
  bearer: {header_name, prefix, value}}`. One call makes the profile,
  credential, and rule as needed; the response's `replaced` says whether
  a secret for that host was already there. The form's other type is
  `basic` (username and password), whose body was not captured.
- Delete: `DELETE …/environment-credentials/<apc id>?environment_id=<id>`.
  It answers 409 for a secret made with the personal dialog's full form,
  whose rule is a separate record; `cloud-env` then deletes the rules
  that use the secret and the secret itself through the lower-level
  routes (found and tested 2026-12-07).
- It is keyed by host, one secret per host, with no wildcards or path
  prefixes. The personal form's other types (AWS SigV4, OAuth, and so
  on) need the lower-level routes above.

Open:

- **Real 1Password use.** Reference resolution is tested against a
  stand-in for `op`, not the real CLI, and which of the two 1Password
  accounts a run uses (likely `OP_ACCOUNT`) is unverified.
- **Work-only definitions.** This repo is public and the environments
  are mostly used from the work account, so what a definition says
  about work is visible. Where work-scoped content lives is a
  repo-wide question, tracked with the dispatch on partitioning work
  config; cloud environments follow whatever that settles. Until then,
  look over a definition before committing it.
- **Per-account variation.** One definition that differs slightly
  between accounts. Likely the overlay rule from
  [Target layout](#target-layout); decide when a case appears.

## Rebuilding on a new machine

*Adopted.*

The layout alone doesn't deliver priority 2. The setup has to be recorded
next to the thing it sets up:

- **Every item that needs machine setup owns an idempotent setup step** (a
  skill or a script) with a `doctor` mode that checks the setup is still
  healthy. Items with no setup need nothing.
- **How items reach the machine:** plugins come from the marketplace, with
  the local checkout added as a directory marketplace so edits apply in
  place. Things a plugin can't deliver (an oh-my-posh config, a launchd
  plist, a settings fragment) are installed by the item's setup step, by
  symlink into the checkout or, where a real file is required, by
  generating it from the repo source.
- **A short root checklist** in the README lists the first steps: add the
  marketplace, then run each item's setup.
- **A top-level script** that runs every setup step comes only once the
  checklist gets tedious.

## Open questions

- **Includes.** How a plugin declares the items it pulls in (list file,
  YAML, …), where they are looked up (`common/` alone, or `common/` with the
  client layer applied on top), and where they land (likely
  `<type>/<name>` inside the plugin).
- **Overlay detection.** Implicitly, by a matching `common/<type>/<name>`, or
  explicitly, e.g. an `overrides/` directory. Implicit was favored.
- **Overlay merging.** File-by-file replacement was favored over merging
  inside a file. A common `SKILL.md` can link to a file only the overlay
  supplies.
- **Plugin-private versus shared items.** Rule, with one instance of
  each direction: an item lives inside its plugin unless it is portable
  or shared. A plugin that needs another plugin's skill invokes it by
  full name and declares a `dependencies` entry in its manifest (Claude
  Code installs the dependency with the plugin), so sharing doesn't
  force a build step; `work`'s `make-it-so` invokes `/auto-title:slug`
  this way since 2026-11-09, and the personal `make-it-so`, which has
  no manifest, states the requirement in its text. The other direction,
  a plugin offering a capability others opt into, is a file convention
  the offering plugin discovers, with no dependency either way (see
  [`auto-title`](#auto-title-plugin)). What stays open is a shared
  *file* rather than a skill: nothing needs one yet.
- **An `automate` convention.** Candidate: a plugin with automation exposes
  an `automate` skill with `install` (default), `doctor`, `off`, and
  `task`, the recurring entry point a routine invokes. Named for the idea
  rather than Claude's term, since the docs now call routines "scheduled
  tasks". Decide when a second plugin needs one.
- **Routines.** Answered by the `pr` routine's first runs (2026-10-28):
  - `gh` is installed and works, but `gh auth status` fails: `GH_TOKEN`
    is a placeholder and a proxy attaches credentials per request. Check
    with a real call such as `gh api user`.
  - claude.ai connectors (Slack) work, including writes such as reactions.
    The connector adds and lists reactions but has no remove tool
    (checked 2026-11-10).
  - A routine can be created with `RemoteTrigger` (via `/schedule`), but
    the API trigger and its token were added in the web UI; the create call
    takes no trigger fields. The server also jitters the cron minute.
  - Still unverified: whether a routine can clone a non-default branch.

## Planned additions

### `pr` plugin

Pull request skills, ported from
`~/Dropbox/Projects/Clearstory/.claude/skills/` (`~/Projects/Clearstory` is a
symlink to the same directory, so each exists once). It's a port and
refactor, not a plain move.

| From | To | Change |
|---|---|---|
| `review` | `/pr:review` | Moved as is; description no longer claims `/review` |
| `review-slack` | `/pr:sweep` | Reworked: adds GitHub review requests; channel is a plugin setting |
| `coderabbit` | `/pr:address` | Generalized: any reviewer's inline threads, not just CodeRabbit |

- A personal linked skill at `clients/claude/skills/review/` claims
  `/review` and forwards to `/pr:review`. It stays outside the plugin.
- `sweep` only finds PRs and reviews each with `/pr:review`. It has no
  single-PR mode; a routine fired for one PR invokes `/pr:review` directly.
- Automation: a cloud routine with an API trigger, fired by a local launchd
  job while the Mac is awake, plus an hourly schedule as a fallback. It's
  managed by a fourth skill, `/pr:automate`:

  | Command | Runs | Does |
  |---|---|---|
  | `/pr:automate` (`install`) | my Mac | create or update the routine and local trigger |
  | `/pr:automate doctor` | my Mac | check both are healthy |
  | `/pr:automate off` | my Mac | remove the trigger, disable the routine |
  | `/pr:automate task` | the routine | sweep, or review the PR a fire payload names, every flag pinned |

  The routine's stored prompt is one line: read
  `clients/claude/plugins/pr/skills/automate/SKILL.md` and follow its
  `task` section. agent-tooling is public, so anyone's routine can clone
  it, and behavior changes are commits rather than routine edits. Per-user
  values (`slack_channel`, the schedule, the cloud environment) are plugin
  `userConfig`, asked for at install. No separate config file; revisit if
  that proves too thin.
- Belongs in `clients/claude/` because `review` names `AskUserQuestion`
  throughout.
- `review` ships an `auto-title` handler (2026-11-04; title fields
  since 2026-11-06) that names the session
  `<issue> · <name> · review → <repo>#<n>`; see the [`auto-title`
  plugin](#auto-title-plugin). Nearly every PR sits under an issue, and
  one issue can have PRs in several repos, so the issue leads and the
  PR is the target. The issue is the first of: `--issue=<key>` on the
  prompt, an upper-case key in the PR's branch name, one in its title
  (branch first since 2026-11-24: the branch is named for the issue,
  while a title can mention another one);
  a short list of look-alikes (`UTF-8`, `CVE-…`) is skipped. `--issue`
  is in the skill's argument hint for that purpose alone and plays no
  part in the review. The name is the slug after the key in the PR's
  branch name, verbatim, else the PR's title, slugified by the plugin
  (see [one slug](#auto-title-plugin)). The PR is the first
  operand: a number for the current checkout's repo, or
  `<owner>/<repo>#<n>` or a PR URL from any directory, forms the skill
  accepts too since 2026-11-06 (`pr:sweep` already passed the first).
  A bare number takes the repo from the `origin` remote; no operand
  means the current branch's open PR. One REST call fetches the
  number, title, and branch. REST, because the cloud GitHub proxy
  rejects GraphQL and with it `gh pr view`.
- The handler keeps up with how `review` resolves its PR (2026-11-24).
  With no operand and no PR on the current branch it looks where the
  skill does, the checkouts one level down and the repository's other
  worktrees, all at once, and titles the session when exactly one has
  an open PR; above sixteen checkouts it declines rather than hold the
  prompt. Several PRs is a choice the skill makes from the conversation
  or by asking, after the hook has run, and a bare `/auto-title` would
  replay the same operand-less prompt, so there the skill names
  `/auto-title /pr:review <owner>/<repo>#<n>` beside its line on how
  the PR was chosen (only when `auto-title:slug` is an available skill,
  since `pr` doesn't depend on the plugin). The skill can't see whether
  a title exists, so the hint also shows in a session renamed by hand.
- `<repo>#<n>` is an operand form of `review` and its handler
  (2026-11-24). It was typed often enough, matched none of the
  handler's patterns, and fell through to "the current branch's PR",
  so the session went untitled. The owner is the first under which the
  PR exists: a checkout here whose remote is that repository, the
  current checkout's owner, the account's login, its organizations
  (asked only when the directory's owners miss). With no owner found
  the handler still gives `review → <repo>#<n>`; the skill stops and
  names the owners it tried. `address` takes the form too, resolved
  the same way, so the two skills' operands stay the same.
- `review` marks the PR's Slack post (2026-11-10): `:eyes:` when it
  starts, then `:pr-approved:`, `:pr-changes-requested:`, or
  `:pr-commented:` for the event it submits with, flipped on later watch
  rounds. Every
  write reads the post first and is a no-op when the post is already
  right, since `sweep` and `automate` reach the same post. The channel is
  the first of `--channel`, the foreman project the cwd is in
  (`foreman config get notification.channels.review`, the channel
  `foreman review` announces in; per project, so it outranks the
  user-wide setting), and the `slack_channel` setting. `sweep` resolves
  it the same way and passes it to each review; `automate` passes it
  explicitly, since a routine has neither foreman nor plugin settings.
  `sweep` uses the same three names and its resolution pass is now the
  catch-up for reviews submitted outside `review`. *Open:* the connector
  has no remove-reaction tool, so
  a flipped outcome leaves the old reaction on the post until it is
  removed by hand; the skill names it. Revisit when the connector gains
  one, or if the stale reactions prove annoying enough to warrant a Slack
  token and `reactions.remove` by hand.

- `address` resolves its PR from the surroundings (2026-11-18). The
  operand forms match `review`: a bare number for the current checkout's
  repository, or `<repo>#<n>` (since 2026-11-24), `<owner>/<repo>#<n>`,
  or a URL from anywhere. With no
  operand and no PR on the current branch, it looks one level down for
  checkouts and at the current repository's other worktrees, since a
  foreman workspace holds one worktree per repository and each carries
  its own PR, and the session often sits at the workspace root. One
  candidate with a PR is used and the choice reported; several are
  narrowed by what the conversation names, then by which has unresolved
  threads, and only then asked about, where picking several runs the
  phases once per PR. Every git command runs in the chosen PR's
  **working checkout**, so a sibling is never edited by mistake.
  `review` resolves a missing operand the same way (same day), in place
  of its old `gh pr list` prompt, which needed a checkout to begin with;
  its tiebreak is which candidates it hasn't reviewed at their current
  head. Both look a branch's PR up with `gh pr list --head … --state
  open`, since `gh pr view` with no number falls back to a merged or
  closed PR, the pitfall `make-it-so` already names.

- `review` keeps its record on the PR (2026-12-08). The JSON artifact
  used to live only in the session scratchpad, so a new session, or a
  cloud session whose machine was replaced, reviewed the same commit
  again. It now also rides in the body of my own review of that commit,
  pending or submitted, as one line of JSON in an HTML comment
  (`<!-- pr-review-record v1`), and a run looks there after its own
  scratchpad before reviewing. The review's `commit_id` keys it, so each
  watch round's review carries its own record. The scratchpad file stays
  as one run's scratch copy and the PR's copy always wins: every run
  starts by reading the PR and overwriting the file, a leftover file is
  used only when the PR has no record for that head, a missing file is
  fetched again rather than rebuilt from the conversation, and every
  change after staging is written to the PR in the same step. Dropping
  the file altogether was considered and doesn't work: before the
  posting answer, under `--publish=none`, and on a pending review with
  no body there is nowhere on the PR to read from. The first of those
  gaps is closed (same day): when the posting question is going to be
  asked, the run first creates a pending review that holds only the
  block, a *holder*, so the findings survive however long the answer
  takes. `Don't post` deletes it, since `sweep` and GitHub would read
  it as a review waiting on me; posting deletes it and creates the full
  review, because adding comments to an existing pending review needs
  GraphQL, which a cloud session lacks. With `--publish` passed there
  is no question and no holder, so `--publish=none` still touches
  nothing. Checked on a scratch PR the same day: a body that
  is the block alone renders as no body; a body of 262,144 bytes is
  accepted and 1,048,576 is not; submitting without a body keeps the
  existing one; a pending review with no body can't be given one until
  submit. Hidden is not private: once submitted, anyone who can read the
  PR can read the block through the API, findings below `--level`
  included. Considered instead: a check run's `output` (the field meant
  for this, but only a GitHub App can write one), a custom git ref
  (needs push access and leaves refs in other people's repos), and a
  separate PR comment (public before the review is submitted). Under
  `--publish=none` nothing is written, so that case still re-reviews.
  Not checked: whether the block appears in notification emails.
  The flag that decides all this is `--publish=none|pending|submit`,
  renamed the same day from `--comments=none|post|submit` in `review`
  and `sweep`: its values are how far the review travels (nowhere,
  private, public), and the record follows it, so "comments" no longer
  named it. The old spelling still works and the output names the new
  one.
  *Watching from the cloud* (2026-12-10) is discovery's job, since the
  watcher is a background shell that a review run's machine doesn't
  keep. Each discovery run also takes every open PR whose latest review
  of mine carrying a record is at a commit other than the head, and
  starts a review run for it, until the PR is merged or closed, after
  an approval too. A head less than ten minutes old is held back to let
  a burst of pushes settle. The review run always leaves a record at
  the new head, even with nothing to say, or the PR would be reviewed
  again every hour; and it only submits on its own when there is a new
  comment or a changed recommendation. A stale pending review is
  discarded when it carries a record and left alone when it doesn't,
  since that one was started by hand. Hourly at best. *Better, later:*
  a GitHub push trigger per repository, once the Claude GitHub App is
  installed on the work organization.

- `automate`'s review mode takes `--submit=none|request-changes`
  (2026-12-09). It is the one setting for how far a review run goes
  without me: `none` stages and waits; `request-changes` also submits a
  review whose recommendation is `request-changes`, never an approval
  and never on my own PR. The stages I expect to add as values of the
  same setting, so the decision stays in one place: re-review after a
  push and approve once the requested changes are addressed, then
  approvals on a first review. Not built.

- A marked Slack post isn't finished until each PR it links has a review
  of mine (2026-12-10). `sweep` found new posts by searching for ones I
  hadn't marked, and the mark belongs to the message, so a post linking
  several PRs dropped out of the search once one was picked up; the
  rest, held back by `--limit` or a failed start, were never found
  again. Seen on a four-PR post where two went unreviewed. Stage 1 now
  also reads marked posts with no outcome and takes their PRs that have
  no review of mine at all. The cost: marking a post by hand no longer
  mutes it. Discovery's limit is 25, not `sweep`'s 5, since each PR gets
  its own run.

Phases, each committed to `main` on its own and leaving things working:

1. **Move `review`.** *Done 2026-10-28.* Root `marketplace.json`,
   `clients/claude/plugins/pr/` with `plugin.json`, `review` copied with
   minimal edits, the `/review` forwarder and its symlink setup. Validate,
   install `pr@nickawilliams` from the local checkout, compare a real
   review against the old skill, then delete the Clearstory copy.
2. **Generalize `coderabbit` into `address`.** *Done 2026-10-28, shipped
   without a dedicated test; the old skill is parked in the Clearstory
   config dir's `retired-skills/`.* Every reviewer's unresolved
   inline threads (narrowed by `--from`), judged on the whole
   conversation. Every fixed or skipped thread gets a reply, and
   `--resolve=on|off` (default `on`) decides whether it is then resolved.
   Commits follow the repo's own conventions rather than a hardcoded Jira
   scope. Test on a PR, then delete the old copy.
3. **Rework `review-slack` into `sweep`.** *Done 2026-10-28, shipped
   without a dedicated test; the old skill is parked beside `coderabbit`.*
   Planned in plan mode. Adds
   GitHub review requests (`gh search prs --review-requested=@me`) beside
   Slack, picked with a positional `slack|github`. The channel moves to the
   plugin's `slack_channel` setting; with none, Slack is skipped. Skips
   drafts and PRs with a pending review of mine; a GitHub re-request is
   reviewed again, while a Slack-only PR I've reviewed is still skipped.
   Dispatches `/pr:review` by full name with every flag pinned, including
   `--watch=off`. Test locally, delete the old copy.
4. **Write `automate`'s `task` and create the routine by hand.** *Done
   2026-10-28.* Routine `pr-automate` (`trig_01XXU4R1jZS6UX7gqQF4P1AE`):
   hourly, Opus, Slack connector, prompt passes `--channel=bb-prs`. Its API
   trigger URL and token are in 1Password at
   `op://Clearstory/clearstory-anthropic-trigger-pr-automate/{url,credential}`.
   The first full run staged a pending review and marked Slack messages.
5. **`automate`'s `install`, `doctor`, and `off`.** The fire script, the
   launchd plist, the `/fire` token read from 1Password with `op read`,
   the routine itself from `userConfig`, and the README checklist.

### `relay` plugin

*Done 2026-10-29.* The `dispatch`/`pickup` pair, ported from
`~/Dropbox/Projects/Clearstory/.claude/skills/` and `~/.claude/skills/`
(identical copies in both). A straight move into one plugin, named `relay`
for the baton-pass metaphor rather than after either skill, so neither half
is subordinated and both still answer to the bare `/dispatch` and `/pickup`
(no built-in collisions).

| From | To | Change |
|---|---|---|
| `dispatch` | `/relay:dispatch` | Moved as is; no glue paths in the skill |
| `pickup` | `/relay:pickup` | Script path and packaging note repointed at `${CLAUDE_PLUGIN_ROOT}` |

- The `dispatches` script stays inside `skills/pickup/`, so the skill and the
  code its hook runs move together. It keeps its deliberate portability: no
  `module-sh`, bash 3.2 compatible, no `$PATH` dependencies, because it runs
  at every session start under a possibly restricted `PATH`.
- The `SessionStart` hook ships in the plugin's `hooks/hooks.json`
  (`matcher: startup|resume`), running the script via `${CLAUDE_PLUGIN_ROOT}`.
  This replaces the hand-wired entry in `~/.claude/settings.json`, which is
  removed as part of the move.
- The oh-my-posh status-line count stays external glue at
  `~/.config/oh-my-posh/claude-statusline.sh`, deliberately not in the
  plugin. It can't read `${CLAUDE_PLUGIN_ROOT}` (unset at render time), so it
  points at the script in the local checkout. This is the one place the
  plugin's install path leaks out; acceptable because the wrapper is
  machine-specific glue that already lives outside the repo.
- No `userConfig` at first: the queue lives in each repo's
  `.claude/dispatches/`, with no per-user values to set. One setting
  arrived later, below.
- *Added 2026-12-02.* A dispatch points back at the session that wrote it.
  `dispatch` records `CLAUDE_CODE_SESSION_ID` in the frontmatter (it had
  named `CLAUDE_SESSION_ID`, which the shell never sets, so every dispatch
  said `unknown`). `dispatches origin <file>` turns that id into the
  session's transcript path and, while the session is still running, the
  name `SendMessage` reaches it by; `pickup` asks the live session first
  and reads the transcript otherwise. The live lookup reads
  `~/.claude/sessions/<pid>.json`, which is Claude Code's own undocumented
  state: if its shape changes, `origin` stops printing `live` and `pickup`
  falls back to the transcript.
- *Added 2026-12-02.* The way back survives a config-directory boundary.
  A session id only resolves inside the `CLAUDE_CONFIG_DIR` it ran under,
  and the Clearstory tree runs under its own, so a dispatch also records
  `config`. `origin` searches this session's directory, the recorded one,
  and any `.claude` holding transcripts above the source repo. What it
  finds in another directory it marks `boundary`, and `pickup` asks before
  reading a transcript there, since the other directory is usually another
  account. Cross-session messaging stops at the same boundary and nothing
  here can change that: `ListAgents` lists only sessions under its own
  config directory, so a sender running elsewhere is reported as `running`
  rather than `live`.
- *Added 2026-12-02.* Asking at the boundary is the
  `cross_config_transcripts` setting, `ask` by default and `read` to skip
  the question. The two cases the lookup can't bridge are named rather
  than chased. A dispatch records `host`, and one written on another
  machine is reported as `elsewhere` unless its session turns up running
  here, resumed or under a changed hostname. A synced registry names the
  other machine's processes, so a running session counts only when its
  messaging socket, which lives in `/tmp` and never syncs, exists. When no
  transcript turns up, `origin` lists the config directories it
  `searched`, so a directory it didn't know about is a visible gap.
- *Added 2026-12-02.* First step toward a dispatch another harness could
  pick up. `harness: claude-code` says whose `session` and `config` these
  are, and `transcript` records the resolved path so a reader needs no
  knowledge of Claude Code's layout. `dispatch` no longer composes the
  identifying frontmatter: `dispatches stamp` prints it. `origin` skips
  its Claude lookups for a dispatch from another harness and reports only
  the transcript path that harness recorded. Still Claude-bound, and left
  until a second client exists: the queue's `.claude/dispatches/` location
  and the script's home inside this plugin.

### `work` plugin

*Done 2026-11-02.* A home for daily and weekly work rituals: `/standup`,
built in the Clearstory project config dir the same day and moved here
once its format settled, then `/15five`. Named for the area rather than
either skill so more can join; both still answer bare (no built-in
collisions).

| From | To | Change |
|---|---|---|
| `standup` | `/work:standup` | Clearstory values moved to `userConfig`; examples use placeholder names |
| `15five` | `/work:15five` | Moved nearly as is; Jira site and Slack user ID read from the shared settings |
| `make-it-so` (Clearstory) | `/work:make-it-so` | Project root from a new `foreman_project` setting; workspace root read from the foreman config; generic repo names |
| `in-my-ready-room` | `/work:ready-room` | Renamed; same settings; GitHub org taken from a repo remote |
| `state-the-nature` | `/work:state-the-nature` | Same settings and org change; cross-references use full plugin names |

- The repo is public, so nothing employer-specific ships in the skill:
  email, Slack user ID, Jira site, standup channel, the calendar event
  titles that set the evidence cutoff, repo globs, and the session cwd
  regex are all `userConfig`. An unset value degrades its source and is
  named in the footer rather than failing the run.
- `sessions` stays beside `SKILL.md` and runs via
  `${CLAUDE_PLUGIN_ROOT}`. Like `dispatches`, it skips `module-sh`; it
  needs only `jq` and a GNU-compatible `date`.
- `15five` drives the live 15Five form through the Safari MCP tools and
  stops before Submit. 15Five's URLs and form selectors are the product's
  own, not employer-specific, so they stay in the skill.
- Graphiti is optional: with no server configured, the reconciliation
  baseline comes from Granola or the last Slack post and nothing is
  persisted.
- The three Jira lifecycle skills ship `auto-title` handlers
  (`make-it-so` 2026-11-04; all three, with names, 2026-11-06) that
  name the session `<issue> · <name> · <verb>` with the verbs `triage`,
  `plan`, and `implement`; see the [`auto-title`
  plugin](#auto-title-plugin). They share `lib/auto-title.sh`, so each
  handler supplies only its verb. The issue is the prompt's first
  operand (a Jira key or URL; for `make-it-so` also a plain number,
  since the bare `/make-it-so` belongs to the GitHub skill in some
  config dirs), else the one key in the branch name, else the one key
  in the last path components. Branch before path: directory names are
  arbitrary, and one named for the branch adds nothing. The name is
  the slug after the key in the branch name, else in the workspace
  name, verbatim: it was written as a name, it costs no network
  call, and it is the same across every session of the issue,
  including the review, which takes the PR's branch. Failing that, a
  `--slug` typed on the prompt (since 2026-11-09), which is the name
  `make-it-so` will give the branch. Failing that
  (usually a `plan` or `triage` session, before a workspace exists)
  the Jira summary, when the cwd is inside a foreman project, fetched
  with one REST call using the credentials `foreman config get`
  returns, because a hook has no MCP; the plugin slugifies it by the
  rule `make-it-so` names the branch with, so the two agree. A key
  Jira reports unknown
  (`utf-8`) is free text. With no issue, the name is the typed slug or
  the free-text argument, which the plugin cuts to five words; a URL,
  a file, or no argument declines. The
  surroundings count whatever the argument is: `/state-the-nature the
  export button 500s` inside the `EX-1337` workspace triages that
  symptom on `EX-1337`, and `ready-room` and `state-the-nature` were
  changed the same day to offer the key in that case, as they already
  did with no argument.
- `15five` ships its own handler (2026-11-06): no issue or name, the
  verb `15five.check-in`, and the check-in's week as the target,
  giving `15five.check-in → 2026-W39`. 15Five weeks run Saturday to
  Friday and the archive lists them as ranges, so the week is named by
  the ISO week of its Friday, which holds its working days and reads
  as a sequence in the list, whatever form the prompt used (`last
  week`, `Sep 19`, `Sep 19 – Sep 25`, nothing for the current week).
  Words that name no week are kept as the target verbatim, in quotes
  (`15five.check-in → "the week after my vacation"`), so the session
  is still findable by what was typed. The dates are worked out in
  bash arithmetic, so the handler needs neither GNU nor BSD `date`
  beyond printing today.
- `standup` ships one too (2026-11-06): the verb `standup` and the
  reference day as the target, `standup → 2026-11-06`. The day is
  resolved as the skill resolves it, with GNU date, so `tomorrow`,
  `last tuesday`, and `10/28` work and an empty argument is today;
  words GNU date can't read are kept verbatim in quotes, as `15five`
  does.
- The three Jira lifecycle skills moved in on 2026-11-02 and call each
  other by full name (`/work:ready-room`, `work:state-the-nature`), so a
  later install can't take the names over. They drive the `foreman` CLI,
  which must be on `PATH`. The GitHub-generic `make-it-so` in
  `~/.claude/skills` is still separate; reconciling the two is open.
- The Jira content the three skills write is addressed to the
  implementer, not to the next skill (2026-11-09). Before that, the
  skills framed the issue as what `make-it-so` reads, kept a
  division-of-labor note inside the bug template's Fix options slot,
  and asked for a comment on what "the ready room" changed, and the
  skill names showed up in descriptions and comments. Each skill now
  names its reader as an engineer or agent reading the issue cold,
  separates what the issue records (the work) from what the session
  report records (the process and the next command), and words the
  record-keeping comment around the decisions rather than the actor.
  Names stay only where they are operative: the frontmatter, the
  Skill tool call, and the next-step command in the user-facing
  report.
- `make-it-so`'s readiness check asks decidable questions inline
  (2026-11-10). It used to stop on any open question and send the
  user to `ready-room`, even when they were at the prompt and the
  question was a product call they could make in a sentence; the
  context already gathered was lost and the ready room repeated it.
  Open questions now sort by who can answer them. Ones the person at
  the prompt can decide are asked in one batch and the answers go on
  the issue as one comment, the one write the skill makes beyond
  foreman's transitions, so Jira stays the record. Ones that need
  research, production data, or an absent person still hand off, and
  an unattended run treats every question that way. The step 2
  workaround for `foreman start --workspace` stays until EX-34341
  merges.
- Every push in `make-it-so` rebases the branch onto its base first
  (2026-11-09): the first push sets the baseline and each push after
  keeps it, with `--force-with-lease --force-if-includes`. The base is
  the open PR's base once a PR exists, else the branch the skill cut
  from, else what the PR tool would target; nothing is stored, since
  before the PR the session knows the base and after it GitHub does.
  Rebasing on every push rather than at milestones keeps conflicts
  small; a conflict that isn't mechanical aborts and asks, so the
  branch is never left mid-rebase. The one accepted degradation: a
  stacked branch whose parent was squash-merged with edits conflicts
  on the parent's commits, and the fix (`--onto` from the stale
  parent ref) is proposed rather than applied. The GitHub-generic
  `make-it-so` carries the same section; the two remain otherwise
  unreconciled.

### `mail-send-guard` hook

*Done 2026-11-02.* The outbound-mail guard, moved from `~/.claude/hooks/`
and its hand-wired `PreToolUse` entry in `~/.claude/settings.json` to the
linked `hooks/` kind. For about an hour the same day it shipped as a
one-hook `mail` plugin, because a plugin's `hooks.json` was the only
one-step install that existed; the settings-fragment merge in
the install script replaced that, and the plugin was removed before
anything but this machine installed it.

- The hook matches the Mail MCP server's send tools by basename
  (`smtp_send_message`, `smtp_reply_message`, `graph_send_message`,
  `ews_send_message`), so the server prefix can change without disarming
  it. It answers `ask` on every send, restoring the prompt that
  `bypassPermissions` mode skips, and `deny` when `smtp_send_message`
  carries hand-built `in_reply_to` or `references` values, which must
  come from the server via `smtp_reply_message`.
- The script has no `.sh` extension (executables have none here) and
  needs only `bash` and `jq`. The install script itself now needs `jq`
  too, for the merge.

### VS Code wrapper

*Done 2026-11-02.* `clients/claude/scripts/claude-vscode-wrapper` is the
`claudeCode.claudeProcessWrapper` for the VS Code extension. It replaces
a script in the Clearstory config dir that hardcoded that one project and
still named the config dir by a path renamed months earlier, so it had
been silently inert.

- The wrapper knows no projects. It runs the CLI through `direnv exec`
  for the workspace directory, so the `.envrc` that sets
  `CLAUDE_CONFIG_DIR` in the terminal governs VS Code too, and the two
  can't drift again. Without direnv, or with a blocked `.envrc`, the CLI
  runs unchanged.
- Plain bash, no `module-sh`: VS Code launches it with its own `PATH`,
  and module routing would treat the wrapped command as a subcommand.
  It looks in the usual package-manager bin dirs for direnv for the same
  `PATH` reason.
- The VS Code setting points at the repo checkout rather than a link,
  since there is one such setting and it names a file, not a directory.

### Global instructions

*Done 2026-11-02.* `common/instructions/AGENTS.md` is the global
instruction file, moved from `~/Dropbox/.system/…/.ai/AGENTS.md`, where
Dropbox synced it but nothing versioned it; the dotfiles repo never
tracked that directory. The install script links it as each config
dir's `CLAUDE.md`, which also closed a gap: the Clearstory config dir had
an empty `CLAUDE.md`, so sessions there ran without the house rules.

- It is the first item in `common/`, ahead of a second client, because it
  is client-neutral by design and the layout reserved the place. Codex or
  Gemini would get it through a `clients/<name>` overlay that links the
  same file to their own instruction path.
- Nothing else read the Dropbox copy, and the rest of the `.ai`
  directory was dead (an empty MCP config and a stale settings copy), so
  the dotfiles installer no longer links `~/.ai` and the directory is
  gone. Sync across machines is unchanged: the repo itself lives in
  Dropbox, so the working tree propagates the same way the old copy did,
  with git for history.
- The dotfiles installer (`.system/macos/install.sh`, step Agent Tooling)
  runs `clients/claude/scripts/install` against `~/.claude` and, when `claude` is
  present, adds the marketplace and installs the plugins. That is the
  rebuild path; the README steps are the same commands by hand.

### `auto-title` plugin

*Done 2026-11-04.* Names a session after the skill that starts it, so
the session list reads `ABC-123 review api#456` instead of the first
prompt. It began as a hook for `pr:review` alone and became a shared
plugin: the hook has to run on every prompt and filter, so one hook any
plugin can opt into costs the same as one serving `pr`, and `pr` stays
unaware of how it was invoked.

**Registration.** A skill opts in by shipping an executable named
`auto-title` beside its `SKILL.md`. That file is the whole registration:
auto-title derives the two spellings the skill answers to,
`/<plugin>:<skill>` and bare `/<skill>`, from the plugin's manifest name
and the skill's frontmatter name, so a consumer never writes a pattern
and never restates the client's naming rule. The handler gets the
`UserPromptSubmit` payload on stdin, runs in the session's cwd, and
prints one line or nothing: a JSON object of title fields (`issue`,
`name` or `slug`, `verb`, `target`), which the plugin assembles into the format
below (since 2026-11-06), or any other text, used verbatim. Empty
output or a non-zero exit declines, and the next matching rule is
tried. Colocation won over a plugin-root
`auto-title.json`: the rule is keyed on the skill, so its location can
carry the key, and skill, rule, and handler move together as `relay`'s
hook script does. A root file with explicit patterns can be added later
for rules that aren't skills; none exist.

- The bare spelling is derived, not resolved. auto-title can't tell
  whether `/review` reached `pr:review`, the personal forwarder, or the
  built-in `code-review` alias; the handler runs on all three and either
  finds the branch's PR or declines. If that ever mis-titles a session,
  the precise fix is an alias file in the personal skill naming the
  plugin skill it forwards to, deliberately not built yet.
- Only `skills/*/` is scanned. Skills a `plugin.json` declares at custom
  paths are missed; extend the scanner when one appears.
- Cloud sessions: the plugin installs and its hooks run there (see
  [Consumers](#consumers)), and the title it sets is kept by the
  session and shows after `claude --teleport`, but the claude.ai
  sidebar name follows only `/rename`. Tested 2026-11-04; nothing a
  plugin does can change it. The `pr` handler
  still degrades sanely there: the cloud clone has no remote, so a bare
  number yields `review → #<n>` (led by the issue if `--issue` was
  passed), a `<owner>/<repo>#<n>` or URL operand still names the repo
  and fetches the title, and no operand declines.

**Title format.** `[<issue> · ]<name> · <verb>[ → <target>]`, settled
2026-11-06 by iterating on a mock session list, with the name as a
hyphenated slug since 2026-11-09:

```
EX-1337 · timecard-sync-drops-overtime · triage
EX-1337 · timecard-sync-drops-overtime · plan
EX-1337 · timecard-sync-drops-overtime · implement
EX-1337 · timecard-sync-drops-overtime · review → api#3442
dedupe-vendor-imports · plan
```

The issue leads because the session list is opened to find a piece of
work, not a kind of session; with it first, every session for an issue
shares a prefix across its lifecycle and across the repos its PRs land
in. The name follows because a bare key says nothing about the work: it
is the slug of the issue's or PR's title, lowercase, so the key stays
the only uppercase landmark, or the slug already in the branch or
workspace name, verbatim, since someone already wrote that as a name.
The verb comes last, lowercase, from
one small vocabulary (`triage`, `plan`, `implement`, `review`), not the
skill's name and not a noun; a target follows it only where one issue
can have several sessions of the same kind, as reviews do, one per PR.
The middle dot separates fields because the hyphen already appears
inside keys and slugs, and the arrow reads as "acting on". An unknown
field is dropped with no placeholder and the order is kept
(`review → api#456`, `dedupe-vendor-imports · plan`). The plugin
assembles the title from the handler's fields, so the format lives in
one place: it slugifies the name, requires an issue, a name, or a
target, and fits the title to 80 characters by shortening the name at a
hyphen, never the issue, verb, or target. The earlier formats were
`<issue> <verb> [<qualifier>]` (2026-11-04) and the same fields with the
name as a spaced slug (2026-11-06). Two things the format doesn't
attempt: sorting as text (keys and verbs don't, and `/resume` orders by
recency), and a table view (a mod can't restyle the `/resume` picker; a
separate pane could, parked).

**One slug** (2026-11-09). The name and the branch used to be made
twice: the plugin lowercased the whole title and spaced it, keeping
every word, while `make-it-so` wrote a branch slug by prose rules (five
words, drop filler, keep an outline prefix) the model applied by
judgment. So the first session for an issue got the long title, every
later one got the branch's slug back, and the two never matched. Now
one deterministic rule, a jq definition in the plugin script, makes
both: drop a leading issue reference (`EX-1337:`, `[EX-1337]`, `#123`)
and an `Area ::` prefix; lift an outline prefix (`A.`, `3)`, `Part 1:`)
to lead the slug untouched; delete apostrophes; lowercase and split on
everything else; drop a fixed stopword list from the body unless that
would empty it; keep the first five body words; join with hyphens.
"A. Create the configuration schema and transition view" gives
`a-create-configuration-schema-transition-view`. The title is that slug
as is, dashes included: one output form, no reverse mapping, and the
session list can be searched for a branch name. Determinism costs the
model's abbreviation and its sense of which nouns matter; `--slug
<slug>` on the `make-it-so` prompt is the override, used as typed for
the branch and, read by the handlers, for the title. The rule reaches
the skills as `auto-title slug <text>`, behind the model-invocable
`/auto-title:slug` skill: the `work` plugin declares the dependency in
its manifest, the personal skill states it, and both tell the model to
use the printed slug verbatim and never write one. A branch or
workspace slug read back from the environment is still used verbatim,
so a hand-named branch keeps its name. `check`, beside the script,
exercises the rule, the format, and the override by hand.

**Model-chosen slug** (2026-11-16). The fixed rule's slugs were as good
as scripting gets and not good enough: it keeps the first five
non-stopwords, so a title's filler leads and its point is cut off. The
words are now picked by a model, and the one-slug property is kept by
making the pick once and caching it. `_slug_for` normalizes the title
(the rule's `strip` step, whitespace collapsed), looks for
`${CLAUDE_PLUGIN_DATA}/slugs/<hash>.json` keyed by the lowercased text,
and on a miss runs one headless turn, `claude -p --model haiku --tools
"" --setting-sources "" --no-session-persistence`, under a ten-second
budget in one fixed empty directory, `${CLAUDE_PLUGIN_DATA}/slug-cwd`
(Claude Code makes a project folder under `~/.claude/projects` for
every cwd it runs in, so a fresh temporary one per call would leave a
folder each), accepting the answer only when it is a slug, then writes
it to the cache with the text and model. No transcript is saved, so
the calls never appear in `claude --resume`. The
hook path (`_format`, for a `name` with no `slug`) and the `slug` mode
share it, so the first caller for an issue, usually the prompt hook
titling the first session, pays about two seconds, and the skill
naming the branch reads the answer back; the `strip` step is why
`EX-1337: Fix sync` from a handler and the bare summary from a skill
hit the same entry. The fixed rule stays as the fallback (model
unreachable, over budget, `AUTO_TITLE_SLUG_MODEL=none`, no hasher), so
the plugin degrades to the 2026-11-09 behavior rather than to nothing;
the prompt hook's timeout went from 15 to 20 seconds to hold the budget
and the Jira lookup. Chosen over the alternative, the session picking
the slug itself and the title catching up on the next prompt or on
resume: the model can't rename its session, so that design reopens the
first-session mismatch this one closes, and a two-second hold on one
prompt per issue was judged the cheaper price. Facts behind the flags:
`--bare` would be the natural isolation but reads no OAuth login, so a
login-based install can't use it; an empty `--setting-sources` loads
no hooks or plugins in the child and is what takes the call from seven
seconds to two. `check cache` runs the whole path against a stub
`claude`; `check model` makes one real call.

**Mechanics.** One script, `auto-title`, with hook modes `index`
(`SessionStart`, every source) and `prompt` (`UserPromptSubmit`), a
`status` mode behind the `/auto-title` skill, and a `slug` mode behind
`/auto-title:slug`. `index` runs
`claude plugin list --json`, the documented enumeration (about 0.6s,
once per session), keeps entries enabled here (project and local scope
only when the cwd is inside their `projectPath`; `enabled` alone is not
cwd-aware), dedupes by id, reads each plugin from `readFromFolder` when
present (in-place plugins, such as this marketplace from a checkout)
else `installPath`, and writes the rules to
`${CLAUDE_PLUGIN_DATA}/sessions/<session_id>.json`. Keying by session
rather than one shared file keeps concurrent sessions in different
projects from racing; files older than seven days are swept. `prompt`
reads only that file: no enumeration per prompt, and a `claude` spawn
only for a slug cache miss (above).
It exits at once when the payload carries `session_title`, which is
present only once a title exists, so a `/rename` is never overwritten
and a session is titled at most once. A branch's first prompt is
checked for a pending title before that (see Branches).

**Naming after the fact** (2026-11-06). The model can't rename a
session, but the `UserPromptSubmit` hook can on any prompt, and it
overrides an existing title as `/rename` does, so the `/auto-title`
command is the one exception to titling once. Bare, the hook reads the
transcript the payload names (`transcript_path`) for the latest skill
invocation that has a handler, typed (`<command-name>` and
`<command-args>` tags in a user entry) or made through the Skill tool
(an assistant tool_use), and replays it in the `cwd` recorded with it,
so the title comes out as it would have at the time. With an invocation
of its own, `/auto-title /pr:review 3442`, it replays that one in the
current cwd. The outcome, the title or the reason there is none, goes
to the skill as `additionalContext`, and the skill only reports it. The
health report moved to `/auto-title status`, which the hook leaves
alone. Only a live session can be named this way: the title lives in
its transcript, and the hook runs inside it, so an old session is
`claude --resume`d first.

**Branches** (2026-12-02). `/branch` starts a new session, and Claude
Code names it for the conversation's first prompt, not for the session
it came from: the branch of `EX-1337 · fix-sync · implement` read
`/make-it-so EX-1337 (Branch)`, and because that is a title, nothing
renamed it. Now the branch takes the title of the session it was
branched from, with `branch-` before its last field, the verb:
`EX-1337 · fix-sync · branch-implement`, and with a target,
`… · branch-review → api#3442`. The mark sits in the verb, where the
format already says what kind of session this is, and keeps the title
lowercase and free of a second notation; the first cut the same day
kept Claude Code's ` (Branch)` suffix. A title with no ` · ` is
prefixed whole (`branch-notes`).
Any title is carried, one from `/rename` included, since the branch's
default name is nobody's choice. Left alone: a branch named on the
prompt (`/branch <name>`, seen as a title without the suffix), and a
branch of a session that has no title. Facts behind the design, tested
on 2.1.330 by logging hook payloads:

- `/branch` fires `SessionStart` with `source: "fork"`, a new
  `session_id`, and `session_title` holding the name Claude Code gave.
  `UserPromptSubmit` doesn't fire for `/branch` itself. `index` runs
  as at any session start, so handlers and `/auto-title` work in a
  branch with no change, and a bare `/auto-title` finds the copied
  invocations in the branch's transcript.
- The payload doesn't name the session branched from. Every entry
  copied into the branch's transcript carries `forkedFrom.sessionId`,
  and that session's transcript sits beside it with its titles as
  `custom-title` entries, so both are read with grep.
- `SessionStart` accepts `sessionTitle`, and the title shows at once,
  but it isn't saved: the next prompt's payload and the transcript
  still carry Claude Code's name. A title from `UserPromptSubmit` is
  saved. So `index` shows the title and leaves it in
  `${CLAUDE_PLUGIN_DATA}/pending/<session_id>.json` beside the name
  Claude Code gave, and the branch's first prompt, whatever it says,
  sets it for good, unless the title has changed since, which means a
  `/rename` or an `/auto-title` got there first. A branch that never
  gets a prompt keeps Claude Code's name in the session list. Should
  Claude Code start saving a `SessionStart` title, the pending step
  becomes a no-op and can go.
- Claude Code numbers its names (`(Branch 2)`) to keep them apart, but
  it numbers the name it gave, and once branches are renamed it sees
  no clash. The number comes instead from a counter per base title
  (the title without a branch suffix) under
  `${CLAUDE_PLUGIN_DATA}/branches/<hash>`, so every branch of a
  session, and every branch of one of its branches, takes the next
  number, written `branch-2-implement`. A branch of a branch is
  therefore `… · branch-2-implement`, not `… · branch-branch-implement`:
  a mark already on the title, this prefix or Claude Code's suffix,
  comes off before the count. The counters are never swept: a swept one
  would hand out a number already in the session list.

`/auto-title` in a branch keeps the mark. A replayed handler knows
nothing of branches and gives the plain title, which left the branch
and the session it came from under one name. The hook now marks the
replay's title when the transcript holds `forkedFrom` entries: with
the mark the session already has (on its title or pending) when that
is for the same base title, so running it twice changes nothing, else
with the next number, as for a branch named on the prompt, where
running `/auto-title` is asking for the house title back.

`claude --resume <id> --fork-session` has the same `source` and was
not tested; it is renamed only if Claude Code gives it a `(Branch)`
name. `check branch` runs the cases over stub transcripts.

**Failing loudly.** The cache layout and `installed_plugins.json` aren't
documented as stable, so nothing globs them. The enumeration is still an
assumption, and `index` checks it every session with the plugin's own
presence as the canary: its `${CLAUDE_PLUGIN_ROOT}` must be one of the
listed plugin paths, and the scanner that finds every consumer's skills
must find its own. Any failure (`claude` or `jq` off `PATH`, the list
command failing or changing shape, self not listed, as under
`--plugin-dir`) is reported once through `systemMessage`, prefixed
`auto-title: DISABLED`, and recorded in the index so `prompt` stays
quiet. `systemMessage` renders muted, like an info line, so the prefix
carries the severity. Success is silent; an index with no rules at all
gets a one-line note.

Reference facts, tested 2026-11-04 on Claude Code 2.1.308:

- `hookSpecificOutput.sessionTitle` sets the title from `SessionStart`
  and `UserPromptSubmit`, with the same effect as `/rename`. `PreToolUse`
  can't, so the `Skill` tool call a forwarder makes is no use for
  titling. `session_title` appears in those two payloads only once a
  title exists, whether set by `-n`, `/rename`, or a hook.
- Hooks inherit the launching shell's `PATH` and get
  `CLAUDE_PLUGIN_ROOT` and `CLAUDE_PLUGIN_DATA` as environment
  variables, not only as substitutions in the command string.
- `claude plugin list --json` works from inside a hook and omits
  `--plugin-dir` plugins. Project-scope entries carry `projectPath`;
  `projectEnabled` says whether the cwd's project enables the plugin,
  not whether it is enabled at all.
- A plugin loaded in place from a directory marketplace still has a
  stale copy in the cache at `installPath`; `readFromFolder` is what
  Claude Code reads.
- Tested 2026-11-16 on 2.1.311: `sessionTitle` is still accepted from
  `SessionStart` and `UserPromptSubmit` only. `claude -p` runs from a
  hook or a Bash tool call of a live session (`CLAUDECODE=1` is only a
  marker); `--bare` fails with "Not logged in" under OAuth; and
  `--setting-sources ""` with `--tools ""` answers a one-line prompt
  with Haiku in about two seconds, against seven with settings loaded.
- `systemMessage` from `SessionStart` is shown in the TUI and persists,
  styled as a muted info line.

### `open-threads` plugin

*Done 2026-12-01.* The Open Threads convention, moved
out of `common/instructions/AGENTS.md` into a plugin that owns the
register. It is the repo's first mod: a TypeScript hooks module rather
than command hooks, because the design needs a tool the model calls, a
pane, and text beside each prompt, and a bash plugin offers none of the
three natively.

**Why.** About 900 blocks in nine past sessions were read before
designing (citations are `<session prefix>:<transcript line>`). The
format never drifted: rule, label, handle, and em dash were right in
every block, so nothing here polices format. What failed was the
register itself, which lived only in the last rendered block:

- It reverted to a stale state, dropping 14 live handles and reviving 10
  closed ones (`642c:16505`); lost seven handles across a compaction
  (`289b:3081`); and reissued two closed numbers to unrelated items
  (`adb4:7391`).
- A handle's ask changed under it (`adb4` OT29 had three meanings).
- The block was missing on dozens of turns with threads open, and before
  about 15% of `AskUserQuestion` calls.
- Waits on other people, FYIs, and parked chores rode along as threads,
  one of them in 71 of 75 blocks (`07c5`).
- Items leaned on the reply around them ("choose below"), and about a
  third of the messages that quote a handle ask what it is.
- About half of all blocks repeated the previous handle set.

**Decisions** (2026-12-01).

- *A mod, not command hooks.* Chosen over a bash plugin shaped like
  `relay`.
- *Delta-only replies.* A reply lists only the threads its turn opened,
  changed, or closed. The full register is in the pane, the band, and
  `/ot`. Chosen over restating the full set, which the prose spec
  required only because the block was the sole register.
- *Named `open-threads`, command `/ot`*, matching the handle prefix.

**Mechanics.**

- The register is one JSON value per session in the plugin's `$.store`
  (`registry:<session id>`), mirrored in `$.state` for the drawings. It
  holds each thread's text, context, state, reason, and history, and the
  next unused number. Registers untouched for 90 days are swept, since
  the store is one file capped at 4 MiB.
- The model changes it through `mcp__open-threads__threads`, a batch of
  ops: `open`, `update`, `close` (reason required), `park`, `wait`
  (reason required), `reopen`, and `import`. The tool assigns numbers, so
  reuse can't happen. It is answered at `tool.call`, ahead of the
  permission check: a prompt per change would defeat it.
- *The tool's transcript row is one line* (2026-12-07): a `ui.render`
  hook on `ToolUse` draws `Open Threads: OT5 and OT9 updated, OT13 closed`
  (handles gathered ahead of each verb, styled as in the band) from the head of
  the result, and one on `ToolResult` draws nothing, since the band
  already shows the register. Both pass when `isExpanded`, so ctrl+o
  shows the ops and the result whole. The result itself is unchanged:
  the model still reads the full register back. A refused op is not
  folded into the statement: each gets a line of its own under the row,
  in the error color, and a call that changed nothing says so.
- `prompt.submit` attaches the register to every prompt, which is what
  carries it across compaction. A closed handle the user cites arrives
  with its record.
- `prompt.compose` adds the convention as a session section, only when
  the request offers the tool, so subagents don't get it.
  `hooks/convention.ts` is then the one copy of the spec.
- `turn.complete` adds the block beneath an answer that changed threads
  and named none of them. That text is shown but not written to the
  transcript.
- `import` brings a session that predates the plugin in with its
  handles.

**Checked** on Claude Code 2.1.330: `claude plugin validate`, nine
`claude plugin test` cases (numbering, close reasons, states, import,
resume, and the pane and band on all four surfaces), and a headless run
with `--plugin-dir` across two resumes, in which the model opened a
thread, closed it on an `OT1:` reply, and explained the closed handle.

**Cutover** (2026-12-01). The plugin was installed in both config dirs
and the "Open Threads" section removed from
`common/instructions/AGENTS.md` in one commit, so two specs that
disagree (full restatement against delta-only) are never both the
standing instructions. Both config dirs link that one file. A session
already running keeps the prose in its context until it compacts or
restarts, and gets the plugin on `/reload-plugins`; `import` carries its
handles over.

**Not yet.**

- The pane and band have been drawn only under the test kit, not in a
  live terminal.
- `/ot prune`, a guided review of long-lived threads, which past
  sessions show being asked for by hand.
- Cloud sessions and the VS Code extension are untested.

**Continued sessions** (2026-12-01, the day of the cutover). Leaving a
session and re-entering it carries the conversation on under a new
session id (the old transcript ends with a `continued-in` row), and the
register, keyed by session id, started empty there. Every rendered
register now ends with the session it belongs to, and a session with no
register of its own looks through its conversation for the last such
line and copies that session's register. A copy, not a shared register,
so a fork and its origin can diverge. The lookup runs once per session
id, and a register that arrives with open threads opens its pane. The
tool also takes `list`, which changes nothing and reads the register
back.

**State names** (2026-12-01). The default state is `open`, renamed from
`needs-you` the day it shipped: it was the only two-word state, and
`open` reads as the opposite of `closed` with `waiting` and `parked`
between the two. "Open Threads" stays the feature's name and covers
every thread not yet closed. Rejected on the way: `pending` (too close
to `waiting`), `yours` (about the person rather than the thread),
`active` (implies it was already picked up), and `unaddressed`. What
`needs-you` did for the model, making it ask whose move a thread is,
now rests on the convention text and on the heading the model reads,
"Open (needs the user)". The `need` action became `reopen`. A stored
register, or a model, that still says `needs-you` or `need` is read as
the new word.

**Band first** (2026-12-01). The pane used to open by itself whenever a
thread was open, and took a large share of the terminal for what is
usually two or three lines. Now the band above the prompt is the
standing view: a summary line, then up to five open threads, one row
each and cut to the band's width, with the rest counted. The pane opens
only on `/ot`, asking the dock for a width that fits its longest row
(32 to 64 columns). A mod can request a pane's width, and its height
when inline, but not which side it docks on or whether it docks at all;
a width the person dragged wins over the request.

**One place at a time** (2026-12-01). With the pane open, the list
showed three times: in the pane, in the band, and in the transcript row
`/ot` printed. Now each view yields to the fuller one. `/ot` prints
nothing when the pane was placed and prints the list only where it
wasn't (a narrow terminal, a surface without panes); `/ot all` shows
closed threads in the pane instead of the transcript. `/ot <n>` still
prints, since nothing else shows a thread's context and history. 
The band is the exception, the same day: it briefly dropped its thread
rows while the pane was open, and also capped them by the height the
engine reported. Both went, because the band is the view that stands in
for the block replies used to end with, and it has to show the open
threads whatever else is on screen. A band taller than its slot is the
engine's to scroll.

**Rows** (2026-12-01). A row in the band or the pane is two columns: the
handle, in a theme color so it follows the person's theme, and the
text. In the pane the text wraps under itself rather than under the
handle. The band also lists waiting and parked threads, dim and tagged
with their state, under the open ones, up to eight rows in all with the
rest counted. A row is a button (in the pane, its handle is): a press
runs `/ot <n>` through `$.command.run`, which queues until the session
is idle. Buttons take a press only while the band or pane holds the
keyboard (ctrl+x tab, or a click).

**Band only** (2026-12-01). The pane is gone. After a day with three
views (pane, band, transcript), the band proved to be the one in use: it
sits where the reply block used to, right above the prompt. So it is now
the only view, and `/ot` filters it instead of opening anything:
`/ot waiting parked`, `/ot closed`, `/ot all`, and bare `/ot` for the
default, open threads alone. The filter is session state, shown in the
summary line when it isn't the default. Non-open rows are dim and tagged
with their state; closed ones read newest first; eight rows at most,
the rest counted. `/ot` prints the list in the transcript only when the
person has the band collapsed or no surface is attached, and `/ot <n>`
always prints. What the pane sections above describe (width requests,
`isPlaced`, the `ui.close` event) no longer applies; a pane left open
by an earlier version is closed at session start.

**Handles in `/ot`** (2026-12-01). `/ot` names threads the way messages
do, `OT7`, and takes several: `/ot OT3, OT4 and OT65`. A bare number
still works. A pressed row no longer runs `/ot` through
`$.command.run`: a plugin's own hooks don't hear a command the plugin
runs, so the press came back as "no command.run hook answered it". It
prints the thread with `$.ui.log` instead. Threads imported already
closed are no longer counted as changes the turn must report; the
end-of-turn fallback had been appending them beneath answers.

**Surfaces** (seen 2026-12-01, Claude Code 2.1.330). The band draws in
the terminal and in a local session the desktop app starts. It does not
draw in the mobile or desktop app attached to a terminal session through
Remote Control: neither attaches as a drawing surface, so
`$.session.surfaces()` stays `terminal` and the session never asks for a
band on their behalf. Nothing in the plugin can change that. There, the
register, the tool, and the reply block still work, since they live in
the conversation. `/ot status` prints the attached surfaces and where
the band has drawn, which is how this was found and how a change in the
apps would show.

**Band, as of 2026-12-01.** The pane's replacement settled through live
trial: a native bordered box in the terminal, its title placed by a
wrapper over the box's top edge (a later sibling, since a box cannot
draw on its own edge); self-sizing handle and text columns shared with
the apps, which get a heading and no border; non-open rows prefixed
`(state)`, closed ones in the theme's `subtle` color; a last line
counting only the states the filter leaves out; no row cap, so Claude
Code's own band scrolling applies. `/ot` gained `some` and `--sort`.
Only the handle is a button. A plugin cannot answer a command it runs
itself, so a press writes into the prompt instead of printing the
record: an `OT7: ` answer line by default, or a comma-joined citation,
deduplicated within its group. Shift-click is not available to a
button, so the choice is the `press_action` setting. `userConfig` holds
that, the default filter and sort, and the title's visibility and
position. A state column in place of the prefix was tried and reverted.

**State marks** (2026-12-01). A one-cell column left of the handles
carries each thread's state: `●` open, `⧗` waiting, `○` parked, `✓`
closed, chosen by eye and each a single cell with no emoji form. It is
the default of a `state_style` setting whose other value keeps the
`(state)` prefix. Handles are bold and, in the terminal, padded to the
widest one listed so every button is the same width. The title's two
settings became one: `title_position` takes `hidden` beside `left`,
`center`, and `right`.

**Wrapping** (2026-12-01). A `text_overflow` setting chooses between
wrapping a long thread onto more lines (the default, on trial) and
cutting it to one. Wrapped rows differ in height, so in the terminal
each thread is a row of its own with the mark and padded handle as
fixed-width cells; the apps keep the stacked one-line columns and still
cut, since their columns only line up while every row is one line tall.

**Record and line cap** (2026-12-01). A command's output is drawn as
Markdown, found by trial with a throwaway mod, so the record `/ot OT7`
prints is formatted: the mark and handle bold and as inline code (which
takes a theme color), the state in italics, and the text, context, and
history in a block quote, whose bar holds on wrapped lines where an
indent of spaces does not. History is dimmed with the terminal's own
code, only when the terminal is the one surface attached. The output
starts with an empty line so the plugin's name, which the transcript
puts first, doesn't offset the first line. A `max_lines` setting caps
the lines of threads the band draws, by an estimate of where each wraps,
and counts the rest on the last line; 0, the default, leaves a tall band
to Claude Code's scrolling. Also seen by trial: a pane opened inline
sits directly above the band, and the AskUserQuestion dialog replaces
both the band and the prompt while it is up.

**Nerd Font icons** (2026-12-01). A `nerd_font` setting, off by default,
swaps the state marks for Octicons from a Nerd Font: U+F444 open, U+F46A
waiting, U+F461 parked, U+F42E closed, picked by eye in the terminal.
They apply only where a terminal draws, and to the first line of a
printed record; the desktop app keeps the plain marks. Getting the icons
into the app was tried on 2026-12-02 and set aside. The app does not
fall back to an installed Nerd Font for the code points. A Markdown code
span is set in the app's code font but comes with a box around it. The
`Svg` element works (commit 2a35abd, reverted): each glyph's outline
drawn as a 14 by 20 pixel image, the icon centered on the app's 20-pixel
line of text. What it can't do is take a theme color, so the open
thread's dot never quite matched its handle, and no text bullet was the
right size to stand in for it. Also found by trial: the
band takes raw colors (hex, `rgb()`, `ansi256()`) for text, background,
and border beside theme keys, and a color it can't read stops the whole
band drawing with no error, so a color setting would have to be checked
first.

**Thread dialog, and the rules in the tool** (2026-12-02). `/ot OT7`
asks about a thread in the engine's question dialog (`$.ui.ask`). A pane
with buttons was tried first and dropped: it sat above the band and took
its height. The dialog's body is plain text in one weight, its chip is
cut at 12 characters, it takes four options at most, and its "Type
something" and "Chat about this" rows are the engine's; a mod can't open
the tabbed multi-question form (the engine refuses `AskUserQuestion`
through `$.tool.call`). So the options are the same four in the same
order for every state, "Leave it" first so Enter is harmless; the move a
thread is already at does nothing. Waiting stays the agent's to set,
since it needs a reason. Typed text is an answer for the model and goes
into the prompt. A press on a handle builds the `/ot` command by
default.

On an Enterprise account, `cc-plugin-sec-default` skips every plugin's
`prompt.compose` hook (and classic SessionStart and UserPromptSubmit
hooks), so the convention never reached the model there; the tool, the
per-prompt register, and the UI were let through. Looking at why showed
the convention was misplaced: most of it is how to use the tool, which
belongs in the tool's description, and the rest was the reply block, a
leftover from when replies were the only view. Both are settled by
putting the rules in the description and dropping the block. The
plugin's end-of-turn notice, built as a fallback, is now the one report
of changes a reply leaves out, as a single line since the transcript
draws a notice on one. Seen working in both accounts. `CLAUDE_CONFIG_DIR`
does redirect the user `CLAUDE.md` (tested with a marker file on
2.1.331); `/memory` labels it `~/.claude/CLAUDE.md` regardless.

**Command grammar** (2026-12-02). `/ot` had grown three jobs told apart
by the shape of its arguments, with thread actions reachable only
through the dialog. Now the first word decides: bare toggles the band
(it used to reset the view, a side effect on what read as "show me");
a state word is a view; `reset` restores the defaults; `close`, `park`,
`reopen`, and `show` act on handles, with whatever follows the handles
as the reason; `debug` replaces `status`. The verbs are imperative and
the filters are states, so `close` and `closed` no longer collide.
`some` became `active`, the old word still read. The rest of the review
is in the notes that follow; its list, `TODO.md`, was deleted once done
(2026-12-04) and is in the git history.

**One word: status** (2026-12-02). The code, the tool's field, and most
settings said "state" while the sort and everyday speech said "status".
Everything now says status: `ThreadStatus`, the thread's `status` field,
the tool's `status` input, `status_style`. A stored register's `state`
field is read and rewritten as `status` on load, the tool still takes
`state`, and a saved `state_style` is still honored. The in-session
shape tag went to `registry-3`.

**Sending a dialog answer** (2026-12-02). An `answer_delivery` setting
lets a typed dialog answer be submitted for the person (`send`) instead
of written into the prompt (`fill`, the default). Tried live:
`$.prompt.submit` works, but the prompt is recorded with the plugin as
its origin and the model reads it as "The open-threads plugin sent a
message", not as the person's own; and the register doesn't ride with
it, since the plugin's prompt hook doesn't see a prompt the plugin
submits and the call can't carry context. An approval sent that way has
a plugin's authority, so sending stays opt-in.

**Answering from the command** (2026-12-02). `/ot 7, 9 <words>` sends
`OT7, OT9: <words>` as a prompt. The engine refuses `$.prompt.submit`
from inside a `command.run` hook (it would wait on the turn the hook
holds), so the send is put off with `$.clock.after(0, …)` until the hook
has returned. The prompt is recorded as the plugin's, as with the
dialog's `send`, but here the person's own command with the same words
sits in the transcript just before it, and the register rides along as
the command's `context`. Seen live: the model reports the register
present, the typed command visible, and the sender as the plugin.

**Links in the band** (2026-12-02). The band draws text, not Markdown,
so a thread's `[label](url)` showed as written. The text is now split
into runs, and a Markdown link or a bare URL is drawn with the engine's
`Link` (an OSC 8 hyperlink in the terminal). A `Markdown` element was
the other way; it would have taken the row's color, dimming, and
truncation out of the plugin's hands. A `Link` given an address the
engine won't take refuses the whole tree, as a bad color does, so only
`https:` (or `http://localhost`) addresses in printable ASCII with no
user part become links; the rest stay text. Widths and the line budget
count what shows, not the Markdown.

**Inline Markdown in the band** (2026-12-02). The run splitting grew
from links to the rest of what one line can hold: bold, italic,
struck-through, and code spans, nested as written, each drawn with a
nested `Text`. A code span takes the color replies give one, on open
rows only, so a dimmed row stays one tone. Underscores and lone stars
set words only at a word's edge, a little stricter than CommonMark, so
`snake_case` and `2*3*4` are left alone. The engine's `Markdown` element
was again passed over: it is a block that wraps and colors itself, and
the app's rows have to stay one line tall.

**The engine's Markdown after all** (2026-12-02). The two notes above
passed over the engine's `Markdown` element; each objection was then
tried in a band and most fell away. It wraps cleanly in a box of fixed
width, has a dim of its own, and draws a bad link as text by itself. It
takes no color, so the faint gray of a closed row's text went: italics
were tried for a third tone and read as too slight, strikethrough and
HTML tags are not rendered, and the text now has two tones, a closed
thread's dimmed and every other's plain, with the mark and handle still
telling waiting and parked from open. An opening that would read as a
heading, quote, or list item is escaped. Clipping to one line leaves no
ellipsis, so the `text_overflow` setting was dropped and text always
wraps. The plugin's own reading of inline marks is kept only to measure
a line for `max_lines`.

**Fewer settings** (2026-12-04). Three went, each a leftover of trying
things: `title_position` and the title itself, which was hidden in both
accounts and whose place in the border took a positioned overlay to
draw; `status_style`, the `(parked)` prefix that glyphs replaced; and
`record_view`, since `/ot show` prints the record. Saved values of
these are no longer read. `press_action` keeps its three modes by
choice. `max_lines` went the same day: the height is the engine's to
scroll, as its default of 0 already had it, and with it went the
plugin's own reading of inline Markdown, which only the line estimate
still used. `answer_delivery` went last: an answer typed in the dialog
always fills the prompt. A trial of the same "go" three ways settled
it. Typed as a prompt, it is the person's own. Sent by `/ot 27 go`, it
arrives as the plugin's message, but the typed command sits in the
transcript just before it and the register comes with it. Sent from
the dialog, it arrives as the plugin's message with no record of the
typing and no register, so the model has only context to go on. Four
settings remain: `default_filter`, `default_sort`, `press_action`, and
`nerd_font`.

**The model asks** (2026-12-04). `/ot OT7, OT9` no longer opens a dialog
of the plugin's own. It sends "Ask me about OT7, OT9." and the model
asks with AskUserQuestion: a tab per thread, four to a call, options
that are the answers each thread calls for, then it acts in the same
turn. The rules for asking are in the tool's description. The plugin's
dialog cost no model turn, but an answer typed into it reached the
model only as a prompt, so it had to be put in the box and sent a second
time to count as the person's; an answer to the model's own question
comes back as theirs. The cost is a turn each time, and the request
waits behind a turn in flight. The moves that need no model stay as
verbs (`/ot close 7`), and `/ot 7 <words>` still answers in words. A
fourth `press_action`, `ask`, sends the same request on a press, with
no command typed before it; that is enough to be asked a question. It
is the default.

That let the apps share the terminal's rows, and the desktop app took
four tries, each seen in a screenshot. It centers a row's cells beside
wrapped text unless they are held to the top. Its type is proportional,
digits included (`OT10` and `OT11` differ), so padding can't line the
text up: trailing figure spaces and a hidden zero-height copy of the
widest handle both failed, the second because a box of no height gives
no width there. A box `width` does hold, in units about a digit wide
(12 is about 100 pixels). The handle is a button, which the app pads by
about ten pixels a side and cuts to "O.." when squeezed, so its cell is
the longest handle's characters plus three, the mark's is two, and the
row has no gap besides.
