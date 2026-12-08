---
name: cloud-env
description: Sync Claude Code cloud environments (the VM setup behind `claude --cloud` and claude.ai/code sessions) with their definitions in version control. Lists live environments, shows what a definition would change, applies it, or imports a live environment as a new definition. Use when the user asks what a cloud environment is set up with, wants to change its setup script, network access, variables, or network secrets, or wants to capture or create one.
user-invocable: true
argument-hint: "[list | diff <name> | apply <name> | import <name>] [flags]"
allowed-tools: Bash(cloud-env list:*), Bash(cloud-env diff:*), Bash(cd:*)
---

Run the `cloud-env` command for the user and report what it says. The
command does all the work; this skill only decides which call to make.

`$ARGUMENTS` is the subcommand and its operands, exactly as `cloud-env`
takes them. With none, run `cloud-env list`.

## Running it

`cloud-env` is on the Bash tool's `PATH` while this plugin is enabled. If
the shell can't find it, call `"${CLAUDE_PLUGIN_ROOT}/bin/cloud-env"`.

```bash
cloud-env list                    # live environments and their definitions
cloud-env diff <name>             # what apply would change; writes nothing
cloud-env apply <name>            # make the live environment match
cloud-env import <name>           # write a definition from a live one
```

Flags for `diff` and `apply`: `--prune` removes variables and network
secrets the definition doesn't list; `--rotate` rewrites every listed
network secret and `--rotate=<host>` rewrites one. `apply --create` makes
the environment when none has the name.

The first line it prints names the account it is acting on, which comes
from the session's config dir. Repeat that line to the user: a session
under a different config dir reaches a different account.

## Rules

- **Only write when asked.** `list` and `diff` are always fine. Run
  `apply` or `import` only when the user asked for that, by typing it or
  in their own words. When they ask for a change without naming a step,
  edit the definition, run `diff`, show it, and ask before `apply`.
- **`--prune` and `--rotate` need the user's word each time.** Before
  either, run `diff` with the same flag and show what would be removed
  or rewritten.
- **Never go around the command.** Don't call the environments API
  yourself, and don't run `op`, read the Keychain, or print a token, a
  variable's value, or a secret. The command keeps those out of its
  output on purpose; anything you fetch by hand lands in the transcript.
- **Report failures as they are.** The API is undocumented and can
  change. If a call fails, show the error and stop; don't retry with a
  different route.

## Definitions

A definition is a directory named after its environment:

```
<name>/
├── README.md          # what it is for, what uses it, what to remember
├── environment.yaml   # description, network, variables, network secrets
└── setup.sh           # the setup script
```

Like `terraform apply`, the command works on the definitions in the
directory it is run from: `cloud-env diff base` reads `./base/`, and
`import` writes there. A name with a slash is taken as a path, so
`cloud-env diff path/to/base` works from anywhere. The command doesn't
know where the user keeps theirs. If they haven't said, look for a
`cloud-environments` directory in the project and `cd` to it in the
same Bash call; if there isn't one, ask. The header of `bin/cloud-env`
documents `environment.yaml` in full; read it before writing one.

Definitions belong in version control, which is the point of them. Say
so if the directory isn't in a git repository. Don't commit them for
the user: after an `import` or an edit, leave the commit to them, and
point out anything in a setup script or host list that reads as
internal, since the repository may be public.

Things that are easy to get wrong:

- The directory name **is** the environment's name. Renaming one without
  the other makes `apply` look for a different environment.
- A value starting with `op://` is a 1Password reference. Write secrets
  that way, never as plain text, and name the vault through a shell
  variable (`op://$CLOUD_ENV_VAULT/item/field`) so the definition fits
  any account.
- A variable or network secret listed **without** a value is managed by
  hand: `apply` never writes or removes it.
- Changing `setup.sh` rebuilds the environment's cached snapshot, so the
  next session there starts slowly once.

## After an import

`import` writes `environment.yaml` and `setup.sh` but no `README.md`.
Offer to write one: what the environment is for, what uses it, and
anything a future reader would otherwise have to rediscover. Ask the
user for what the files don't show.

## A new environment

Copy the closest definition (usually `base`) to a directory with the new
name, edit it, show the result, and on the user's go-ahead run
`cloud-env apply --create <name>`.
