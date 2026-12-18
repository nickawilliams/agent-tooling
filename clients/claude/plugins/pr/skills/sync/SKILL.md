---
name: sync
description: Bring the review reactions on Slack posts that link pull requests in line with GitHub. Marks a post with :eyes: once you have reviewed or started reviewing any PR it links, and with :pr-approved:, :pr-changes-requested:, or :pr-commented: once every PR it links has your verdict. Works on one post, every post linking a PR, or a whole channel. Use when asked to sync, refresh, fix, or catch up PR reactions in Slack, and from pr:review, pr:sweep, and pr:automate wherever they mark a post.
argument-hint: "[<slack permalink> | <pr url> | --channel=<name>] [--days=<n>] [--reviewing]"
---

A PR is usually announced in a Slack channel, and that post is where its
author looks for a reviewer's state. This skill is the one place that
decides which of your reactions a post carries and puts them there. Every
other skill that touches a post's reactions runs this instead of reacting
itself, so a post reached from a review, a sweep, a routine, or by hand
ends up in the same state.

It is idempotent: it reads before writing, adds only what is missing, and
running it twice changes nothing the second time. A Slack failure of any
kind is reported and never stops the caller: the review is the work, and
the reaction is a courtesy to the channel.

## The reactions

| Reaction                 | Carried when                                                                  |
| ------------------------ | ----------------------------------------------------------------------------- |
| `:eyes:`                 | You have any review, in any state, on a PR the post links, or one is starting |
| `:pr-changes-requested:` | Every PR left in has your verdict, and at least one requests changes          |
| `:pr-commented:`         | Every PR left in has your verdict, the most blocking being a comment          |
| `:pr-approved:`          | Every PR left in has your verdict, and each approves                          |

The outcome is one reaction for the whole post, the most blocking across
its PRs, down that table. Your own PRs are left out, and so are merged and
closed PRs you have no verdict on, since nobody is waiting on them. Until
every PR left in has a verdict, the post carries `:eyes:` alone: a post
that flips outcomes as its PRs land one at a time is worse than one that
waits. A post whose PRs are all left out carries no outcome.

Your verdict on a PR follows GitHub's reviewer list: your latest approval
or request for changes, else a submitted comment. A pending review is not
a verdict; nobody in the channel can see it. The three outcome reactions
are custom emoji and have to exist in the workspace.

`:eyes:` is never removed. It says the post was seen and acted on, which
stays true whatever happens next.

These rules live in a script, `reactions` beside this file, so the
decision doesn't depend on reading them right. It reads GitHub and prints
what the post should carry; this skill does the Slack side. When this
file was loaded as a plugin skill the script is
`${CLAUDE_PLUGIN_ROOT}/skills/sync/reactions`. When it was read by path,
as in a cloud routine, it is `reactions` in the same directory as this
file. In a cloud session, attach every repository a post links before
running it (`pr:automate`'s `task` section says how); a PR it can't read
leaves the outcome alone rather than guessing.

## Arguments

| Argument             | Meaning                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| a Slack permalink    | Sync that post.                                                                                             |
| a PR URL or `<owner>/<repo>#<n>` | Sync every post in the channel that links it.                                   |
| `--channel=<name>`   | The channel. With no post or PR, sync the channel: see **A whole channel**.                                |
| `--days=<n>`         | Channel sync only: how far back to read every post, default 30.                                             |
| `--reviewing`        | A review of the PR is starting now. Counts toward `:eyes:` before any review exists on GitHub.              |
| `--login=<login>`    | Your GitHub login, passed through to the script so a caller that already knows it saves a lookup.           |

A permalink names its channel. For the other two, the channel is resolved
as below.

## The channel

The channel is the first of these that yields a value, with or without the
leading `#`:

1. `--channel=<name>`.
2. The foreman project the working directory is in, when `foreman` is on
   `PATH`. Its `notification.channels.review` is the channel
   `foreman review` announces PRs in:

   ```bash
   foreman config get notification.channels.review
   ```

   It prints the bare value and exits 0. Outside a project, or with the key
   unset, it exits 1 with the reason on stderr; either way, move on to the
   next source. Foreman finds its project by walking up from the working
   directory, so this names the project being worked in, not necessarily
   the PR's; pass `--channel` when they differ.
3. `${user_config.slack_channel}`, the `pr` plugin's `slack_channel`
   setting.

Foreman's value comes before the setting because it is per project, and the
setting is one value for every repository.

If none yields a value, or the setting still reads as a literal
`${user_config…}` placeholder (as it does when this file is read by path
rather than loaded as a plugin skill), there is no channel. Do nothing, and
say so in one line naming `--channel`, the foreman key, and the
`slack_channel` setting. When there is a channel, the one-line result
names which source supplied it.

Resolve the channel to an id with `slack_search_channels`.

## Finding posts

### For a PR

Search the channel for the PR's URL:

```
in:#<channel> <pr url>
```

with bot messages included, since foreman and other apps post PRs too. If
that returns nothing, which happens under indexing lag and when the link
sits in an attachment, fall back to `slack_read_channel` over the last 30
days and look for the link yourself. Every post that links the PR is
synced, so a PR posted twice gets the same reactions on both.

No post is the common case for a PR that reached a review some other way,
and is not an error. Say so in one line.

### A whole channel

Sync two sets of posts, once each when they overlap:

1. **Every post in the window.** Read the channel with
   `slack_read_channel` from `--days` ago to now, paging until the window
   is covered. This is what catches a post nothing marked yet, and an
   outcome that changed after a review submitted by hand.
2. **Every post still waiting on an outcome, however old.** These leave
   the set for good once they resolve, so the set stays small:

   ```
   in:#<channel> has:link hasmy::eyes: -hasmy::pr-approved:
     -hasmy::pr-changes-requested: -hasmy::pr-commented:
   ```

   Sort by timestamp and page to the end.

Top-level posts only; thread replies are not synced.

### The PRs a post links

Parse GitHub PR URLs from the message text and from any attachment or
block content, since app-posted messages often put the link there rather
than in the body. Match on `<owner>/<repo>/pull/<n>` exactly: `pull/344` is
not `pull/3442`. Keep the post's full set of PRs: its outcome depends on
all of them. A post that links no PR is skipped.

## Syncing a post

1. **Work out what it should carry.** Run the script with every PR the
   post links, plus `--reviewing` when given (it applies to posts that
   link the PR being reviewed) and `--login` when known:

   ```bash
   "<script>" [--reviewing] [--login=<login>] <owner>/<repo>#<n>...
   ```

   It prints one line of JSON: `eyes`, `outcome` (a reaction name or
   null), `settled`, and the per-PR detail behind them. `settled: false`
   means a PR couldn't be read: add `:eyes:` if it says so, and leave the
   outcome as it is.
2. **Read what it carries.** Only your own reactions count: a colleague's
   `:eyes:` says nothing about your review. Use the reactions the message
   came with when they name who reacted, else `slack_get_reactions`. Your
   Slack user ID is the connector's logged-in user, which the Slack search
   tool's description names.
3. **Add what is missing.** `:eyes:` when `eyes` is true and it isn't
   yours yet. The outcome when `settled` is true, `outcome` names one, and
   it isn't yours yet. Use `slack_add_reaction`. If adding an outcome fails
   with `invalid_name`, the custom emoji doesn't exist: say so and add
   nothing in its place.
4. **Take off what is stale.** An outcome reaction of yours that isn't the
   one the script named (including any outcome at all when it named none)
   is stale, when `settled` is true. Remove it with
   `slack_remove_reaction` when the connector offers that tool. As of
   2026-11-10 the claude.ai Slack connector has no way to remove a
   reaction, so then leave it and report it, so it can be removed by
   hand. Two outcome reactions on one post is worse than one, but a post
   that still says `:pr-changes-requested:` after an approval is worse
   than both, so the add in step 3 happens either way.

## Result

For a single post or PR, one line: the post's permalink and what was
added, or that it was already in sync, plus any stale reaction left for
you to remove.

For a channel, a short digest a caller can fold into its own report:

- **Changed**: each post, with the reactions added.
- **Stale**: each post carrying an outcome reaction it shouldn't, to
  remove by hand.
- **Unsettled**: each post linking a PR that couldn't be read, with the
  PR, so the missing access can be fixed.
- A count of posts checked and already in sync.
