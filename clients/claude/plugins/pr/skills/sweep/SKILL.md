---
name: sweep
description: Sweep for pull requests awaiting your review, from a Slack channel and from GitHub review requests, and review the ones you haven't looked at yet with pr:review, staging a pending review on each. Use when asked to sweep PRs, catch up on PRs posted to Slack or requested on GitHub, check the PR channel, or batch review unseen PRs.
argument-hint: "[slack|github] [--channel=<name>] [--days=<n>] [--limit=<n>] [--publish=<none|pending|submit>] [--level=<severity>] [--yes]"
---

Find pull requests waiting on your review, from a Slack channel and from
GitHub review requests, run `pr:review` on each in its own subagent, and
report back. State lives in Slack reactions and on GitHub. This skill keeps
no ledger of its own.

This is a convenience for staying on top of review requests. It is not a
system of record. A PR that slips through is a missed convenience, not a
failure worth engineering around.

## Arguments

| Argument     | Default         | Meaning                                                                                       |
| ------------ | --------------- | --------------------------------------------------------------------------------------------- |
| `slack` or `github` | both     | Positional. Sweep only that source.                                                           |
| `--channel`  | foreman, else plugin setting | Slack channel to sweep, with or without the leading `#`. Overrides the sources below and is passed to `pr:review`. |
| `--days`     | 7               | How far back to look for _new_ Slack posts. Bounds Slack discovery only. GitHub requests and the reaction sync in stage 4 ignore it. |
| `--limit`    | 5               | Most PRs to review in one run. Held-back PRs are named in the digest.                         |
| `--publish`  | `pending`       | Passed to `pr:review`. `none` makes the run a dry run. `--comments` is its old name and still works, with `post` read as `pending`. |
| `--level`    | `major`         | Passed to `pr:review`.                                                                        |
| `--yes`      | off             | Skip the confirmation prompt. Scheduled runs pass it.                                         |

### The Slack channel

The channel is resolved as `pr:sync`'s **The channel** describes:
`--channel`, then the foreman project's `notification.channels.review`,
then the `pr` plugin's `slack_channel` setting. When this file was read by
path rather than loaded as a plugin skill, `pr:sync` isn't loaded either:
read `sync/SKILL.md` beside this file's directory and follow it, here and
wherever this skill runs `pr:sync`.

If none yields a value, there is no channel. Skip the Slack source, keep
going with GitHub, and say in the digest that Slack was skipped, naming
`--channel`, the foreman key, and the plugin's `slack_channel` setting.
When only `slack` was requested and there is no channel, stop and say so.

## 1. Find candidates

### Slack

Resolve the channel to an id with `slack_search_channels`. Then let Slack do
the filtering:

```
in:#<channel> has:link -hasmy::eyes: after:<YYYY-MM-DD>
```

`hasmy::eyes:` matches your own reaction, so `-hasmy::eyes:` is exactly the
set you have not marked. Sort by timestamp, not relevance, and page until
the window is covered. If search returns nothing and you suspect indexing
lag, fall back to `slack_read_channel` and filter on the reactions it
returns inline.

That search alone would lose PRs. The reaction belongs to the message, so
a post that links four PRs is marked as soon as one of them is picked up,
and `--limit`, a failed start, or a draft can leave the others untouched
with nothing to find them again. So also read the posts you *have* marked
that carry no outcome yet, within the same window:

```
in:#<channel> has:link hasmy::eyes: -hasmy::pr-approved:
  -hasmy::pr-changes-requested: -hasmy::pr-commented: after:<YYYY-MM-DD>
```

From those, take only the linked PRs that have **no review of yours at
all**, pending or submitted. A PR with any review of yours was handled, and
stage 4 brings its post's reactions up to date. Stage 2's checks still apply to the ones taken.

A message you react to with `:eyes:` by hand is therefore no longer muted:
its PRs are reviewed like any other until each has a review of yours.
There is no mute.

Parse GitHub PR URLs from message text and from any attachment or block
content, since app-posted messages often put the link there rather than in
the body. Reduce each to `owner/repo#number`. Keep the mapping from message
to PRs: reactions apply to the message, so a message linking three PRs gets
one reaction reflecting all three.

### GitHub

```bash
gh search prs --review-requested=@me --state=open \
  --json repository,number,title,author,isDraft,url,createdAt --limit 100
```

This includes requests made to teams you're on. It isn't bounded by
`--days`: an open request is wanted however old it is.

### Merge

Combine both lists into one set keyed by `owner/repo#number`. One PR is
reviewed once per run, however many times and places it appeared. Record
each PR's source (`slack`, `github`, or `both`) and, for Slack, the
messages that carried it.

## 2. Decide what to review

For each PR, two cheap checks before spending a subagent:

```bash
gh pr view <owner>/<repo>#<n> --json state,isDraft,headRefOid,author
gh api repos/<owner>/<repo>/pulls/<n>/reviews \
  --jq '[.[] | select(.user.login == "'"$(gh api user --jq .login)"'")
        | {id, state, record_only: ((.body // "")
            | startswith("<!-- pr-review-record v1"))}]'
```

Skip, recording the reason, when:

- the PR is closed, merged, or unreadable;
- it is a draft;
- it is your own: `author.login` equals `gh api user --jq .login`. Your own
  PR is never awaiting your review, however it got here (foreman posts your
  PRs to the channel too, and a team request covers its author). Run
  `pr:review` on it directly if you want a pass over your own work;
- you have a `PENDING` review on it. A previous sweep staged it and it is
  waiting for you to submit. A **holder** is not one: a pending review
  marked `record_only` above that also has no comments
  (`gh api repos/<owner>/<repo>/pulls/<n>/reviews/<id>/comments --jq length`
  is 0) is what a `pr:review` run leaves when it was interrupted before its
  posting question was answered. Review that PR; `pr:review` reuses the
  holder's findings or, if the PR has moved, deletes it;
- it came **only from Slack** and you have any submitted review on it.
  Skipping on any review of yours means a clean PR you never approved comes
  back next sweep, which is the correct nudge: go approve it.

A PR that GitHub currently requests from you is reviewed even if you
reviewed it before. GitHub clears the request when you submit a review and
adds it back when the author re-requests, so being requested means "look
again now". `pr:review` handles the earlier threads on a re-run.

Apply `--limit` after filtering, taking the **oldest** first: by the Slack
message's timestamp, or the PR's `createdAt` for a PR only GitHub found.
Selection has to run oldest-first or an old PR starves whenever new ones
arrive faster than the cap.

### Confirm before spawning

Print the surviving PRs, one per line, with enough to judge them: repo and
number, title, author, `+n/-n`, source, and how long ago it was posted or
opened. Size and author are what let you spot the one you would rather read
yourself.

Sort the list newest first, breaking ties on PR number ascending so a
message linking several stays in a stable order. This is the reverse of the
selection order above: the oldest are chosen, then shown newest first.
Choosing oldest-first prevents starvation, and reading newest-first matches
how you scan a channel. Use the same order everywhere the skill lists PRs,
including the digest.

Then ask with `AskUserQuestion`. Not in prose, and not by assuming.

- header: `Review PRs`
- question: `Review these <n> PRs?`
- options:
  1. `Review all <n>` — Stages a pending review on each. Nothing is
     submitted.
  2. `Dry run` — Reviews and reports, posts nothing. Same as
     `--publish=none`.
  3. `Skip this run` — Nothing is marked, nothing is reviewed.

Keep the list in the printed output rather than in the question text, so it
stays readable past four PRs. The free-text option covers naming a subset,
and an answer like "just 2141 and 2150" is honored as given.

Nothing has been marked at this point, and that is deliberate. The Slack
connector cannot remove a reaction, so marking a post with `:eyes:` before
the answer would permanently mark a batch the user declined. Confirm
first, sync second.

With `--yes`, skip the prompt and proceed as `Review all`. Without it and
with no one at the prompt, skip the run and say so: an unattended sweep
that reviews without being asked is the failure mode this prompt exists to
prevent, and a scheduled run should be passing `--yes` anyway.

## 3. Review

### Dispatch

Before reacting or spawning, resolve the posting flags. They apply to every
review in this run, so ask once here rather than having each subagent
prompt separately, which they cannot do unattended anyway. If `--publish`
was not passed, ask with `AskUserQuestion` using the same header, question,
and options as the `pr:review` skill's stage 6 prompt. If `--level` was not
passed and `--publish` is not `none`, ask the `--level` question in the
same call, again mirroring `pr:review`. Pass the resolved values explicitly
to every dispatch below.

Run `pr:sync` on the PR with `--reviewing` and `--channel=<channel>`
first, then dispatch. It marks every post in the channel that links the
PR with `:eyes:`, however the PR was found, and finds the posts itself,
including ones older than stage 1's window. Marking first is deliberate:
it signals in the channel that the PR is being looked at while the work is
still running. No post is normal, and then there is no reaction.

`pr:review` runs `pr:sync` itself, with `--reviewing` when it starts and
again when it submits, so pass it the channel this sweep used as
`--channel=<channel>`. Its first run finds the `:eyes:` already there and
adds nothing. Leave `--channel` off when Slack was skipped.

**When exactly one PR survived filtering**, invoke `pr:review` directly in
this session rather than via subagent, with the resolved flags,
`--watch=off`, and `--channel`. The output is fully visible and no rollup
table is needed. Skip the digest for that PR and go straight to stage 4.

**When two or more PRs**, spawn one subagent per PR, at most three at a
time. GitHub's secondary rate limits on mutations are real and twenty
concurrent reviewers will trip them.

Every subagent dispatch names the skill by its full name and pins every
flag:

```
Run the pr:review skill on <owner>/<repo>#<n>
with --publish=<value> --level=<value> --watch=off --channel=<channel>.
```

When this file was read by path rather than loaded as a plugin skill, as
in a cloud routine, `pr:review` isn't loaded as a skill either. Then use
`review/SKILL.md` beside this file instead, here and for the single-PR
case above, and add to each dispatch: `The pr:review skill isn't loaded;
read <absolute path to review/SKILL.md> and follow it.`

This is not optional. A subagent has nobody at the prompt, so an unflagged
`pr:review` falls through to `--publish=none`, does the entire review, and
posts nothing. The run would look successful and land no comments.

Ask each subagent to return only: PR, recommendation, comments staged,
comments skipped as already present, review link, anything it listed as
`unverified`, and whether the review body was suppressed because it
appended to a bodyless pending review. Not its report. Ten full reports
defeat the point of fanning out.

If a review fails, say so in the output and leave its Slack message
alone. `:eyes:` says the message was seen and acted on, which stays true,
and the failure is the invoker's to deal with, not the channel's.

## 4. Sync reactions

Runs whenever the Slack source is active, including when stage 1 found
nothing new and under `--publish=none`. It writes no reviews, only
reactions, so a dry run still catches the channel up. Skip it when there is
no channel or only `github` was requested.

Run `pr:sync --channel=<channel>`. It reads every post from the last 30
days and every post of any age still waiting on an outcome, works out from
GitHub what each should carry, and adds what is missing. That covers the
posts the rest of this skill doesn't touch: a PR reviewed by hand on
GitHub, a PR skipped in stage 2 because you had already reviewed it or it
had merged, a `pr:automate` review session that had no channel, and a run
where Slack failed. It isn't bounded by `--days`, since a PR reviewed a
month ago can be approved today.

Fold its digest into this skill's report.

## 5. Report

One digest, grouped:

**Reviewed**: a table, one row per PR:

| PR | Source | Recommendation | Comments | Review |
| --- | --- | --- | --- | --- |
| [`<repo>#<n>`](<pr-url>) <title> | slack / github / both | request-changes / comment / approve-with-nits | `<n> staged` / `<n> posted` / `none` | [<STATUS>: <repo>#<n>](<review-url>) |

PR column: the linked text is `<repo-name>#<pr-number>`, followed by the PR
title as plain text. Comments column: `<n> staged` under `--publish=pending`,
`<n> posted` under `--publish=submit`, `none` under `--publish=none`.
Review column: the review link from `pr:review` (see **The review link**
under its **Submit** section) when a review was created or appended to,
`—` when nothing was posted.

**Skipped**: with the reason: draft, your own PR, pending review awaiting
you, already reviewed (Slack only), closed, merged, unreadable.

**Held back** by `--limit`.

**Failed**: with the error.

**Reactions**: `pr:sync`'s digest: posts changed, stale reactions left
for you to remove, and posts it couldn't settle.

**Sources**: if Slack was skipped for want of a channel, say so, naming
`--channel`, foreman's `notification.channels.review`, and the
`slack_channel` setting. Otherwise name which of the three supplied the
channel.

Say the count of reviews left pending and unsubmitted, since nothing in
this skill submits them unless `--publish=submit` was passed. Submitting
stays a human act by default, and a batch that published reviews on
colleagues' PRs unattended is the one bad outcome available here.
