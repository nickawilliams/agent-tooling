---
name: pickup
description: Take up work dispatched to this repo by an earlier session. Expands a pending dispatch, restates it, and clears it once absorbed. Use when the user asks to pick up a dispatch, wants to see what's pending here, or responds to a session-start dispatch notice.
user-invocable: true
argument-hint: "[which one]"
---

Take up work that an earlier session dispatched to this repo.

Pending dispatches live in `.claude/dispatches/*.md` relative to the
project root. Each is a kickoff prompt parked here for whenever someone got
around to it. That gap is usually days, so treat every one as potentially
stale.

Most come from a session in a different repo. Some were queued by a session
in this one, as a todo for later; `dispatches` reports those as "queued
here" rather than naming the repo back at the user.

`$ARGUMENTS`, if present, selects which dispatch: a number from a listing,
or a few words matching its summary.

## Steps

1. **List them with the bundled script, not by reading files.** Run:

   ```bash
   bash "${CLAUDE_PLUGIN_ROOT}/skills/pickup/dispatches"
   ```

   It parses the queue and prints it sorted, newest first, flagging
   anything over a week old as stale. One Bash call, no file reads, no
   guesswork about format.

   Never reimplement this by globbing the directory and reading frontmatter
   yourself. The script is the one definition of how the queue is read, and
   the SessionStart hook runs the same code via its `hook` argument.

2. **Go straight to the one they meant.** Invoking `/pickup` *is* the
   request, so don't announce and ask again; that dance belongs to the
   session-start notice, which fires unprompted and has to be dismissible.
   Here:

   - One pending, or `$ARGUMENTS` identifies one → expand it now.
   - Several and no argument → show the list and ask which. Only here.
   - None → say so in one line and stop.

3. **Expand it.** Read the chosen file in full, and in the same turn ask
   the script where it came from:

   ```bash
   bash "${CLAUDE_PLUGIN_ROOT}/skills/pickup/dispatches" origin <file>
   ```

   Keep what it prints; step 6 deletes the file, and this is the only
   record of how to reach the session that wrote it. Then, in your own
   words: restate the task, name any constraints it carries, and propose a
   concrete first move. Absorbing a dispatch is not authorization to act on
   it. Never start editing off the back of one.

   Where the dispatch is thin on a point the first move depends on, get the
   answer from its source (next section) before proposing, rather than
   guessing at what it meant.

4. **Ask for the go with `AskUserQuestion`.** End the expansion with the
   question as a prompt, not as a sentence trailing off into "let me know".
   A dispatch lands mid-session, often against whatever the user was
   already doing, so the answer is a real fork and deserves a real choice.
   One question, three options, matching the answers the next section
   describes:

   - **Start on it** — proceed with the first move you just proposed.
   - **Not now** — leave it pending and carry on with something else.
   - **Drop it** — delete the file without acting.

   Phrase the options against *this* dispatch rather than generically:
   "Start on the render harness" beats "Start on it". Then stop. The prompt
   is the last action in the response, but never the last text — anything
   that has to accompany it goes above the tool call, since the question
   renders as a UI component and prose after it is lost.

5. **Check the premise if it's old.** Past about a week (the script marks
   these "stale"), verify the dispatch still describes reality before
   proposing anything: does the code it names still exist, is the problem
   still there, has someone already fixed it. Say what you found. Acting on
   a stale dispatch wastes more time than the dispatch ever saved.

6. **Clear it once absorbed.** Both "start on it" and "drop it" are the
   go-ahead to delete the file; only "not now" leaves it pending. It was
   transport, and its content is now in the conversation. Taking one leaves
   any others pending. Don't delete anything the user hasn't accepted or
   explicitly dropped.

## Reaching the session that sent it

A dispatch is a summary, and the session that wrote it knew more than it
wrote down. `origin` reports the ways back, and which lines it prints
decides what you do. Go to the source when a gap in the dispatch
matters to the work, not as a routine step: most dispatches stand on their
own.

- **`live <name>`: the session is still running. Ask it.** It has the
  whole conversation loaded and answers in one turn what would take you a
  long read. `SendMessage` to that name, exactly as printed. Say which
  dispatch you're picking up (its summary and file name), then ask one
  specific question it can answer without looking anything up. It is
  mid-task on something else, so don't hand it work, don't ask it to
  re-explain the dispatch, and don't send a second question before the
  first is answered. Carry on with whatever doesn't depend on the answer;
  if none has come by the time you need it, read the transcript instead.
- **`transcript <path>`: read it yourself.** No `live` line means the
  session has ended, and its transcript is all that's left. It is JSONL
  and usually far too large to read whole: search it for the dispatch's
  own terms (file paths, function names, the summary's wording) and read
  around the hits, or hand the path and your question to a subagent and
  keep only its answer. The stretch just before the dispatch file was
  written is where the tangent was discussed.
- **`transcript? <path>`: a guess.** The dispatch recorded no session id,
  and these transcripts merely mention the file. Check that one actually
  discusses the work before trusting anything in it.
- **`running <name>`: still running, but out of reach.** The session is
  live under a different Claude Code config directory, and `SendMessage`
  only reaches sessions under this one. Don't try the name. Use the
  transcript, and if the gap needs the session itself, tell the user it is
  still open under that name so they can ask it there.
- **`boundary <dir>`: another config directory.** Everything `origin`
  found sits outside this session's own config directory, which usually
  means another account: a work setup sending to a personal one, or the
  reverse. The dispatch was written to cross that line; the rest of that
  conversation wasn't. What to do is the `cross_config_transcripts`
  setting, currently `${user_config.cross_config_transcripts}`:

  - `ask`, the default, and what an empty value or a literal
    `${user_config…}` placeholder means: before opening a transcript
    there, tell the user which directory it is in and what you want from
    it, and read it only on a yes.
  - `read`: read it as you would one of this directory's own.

  Either way, take the answer to your question and leave the rest where it
  is.
- **`harness <name>`: written by another tool.** The sender wasn't Claude
  Code, so its session can't be looked up or messaged from here. If it
  recorded a transcript path, that is printed, but the file is in that
  tool's own format: search it as text for the dispatch's terms rather
  than expecting the structure of a Claude Code transcript.
- **`elsewhere <host>`: written on another machine.** The dispatch arrived
  with a synced repo, and the session that wrote it isn't running on this
  machine, so there is nothing to message. A transcript line can still
  appear, when the sender's config directory syncs too. If that session
  has since been resumed here, `origin` prints `live` or `running`
  instead of this line.
- **No transcript line.** `origin` prints a `searched` line for each
  config directory it looked in. The transcript is on another machine
  (`elsewhere`), under a config directory not in that list, or old enough
  to have been cleaned up. Say which it looks like, and treat the unclear
  point as a question for the user. If they name the config directory,
  look for `projects/*/<session>.jsonl` under it.

What comes back from either source is the originating session's
understanding at the time it wrote the dispatch, and as stale as the
dispatch is. It fills in what was meant; it doesn't establish what is
true now.

## Responses to expect

The three options cover the common answers; "Other" catches the rest, of
which this last one comes up often enough to offer unprompted.

- **"not now"**: leave everything pending, say nothing more about it, and
  carry on with whatever the user actually wants.
- **"drop it"**: delete without acting. Confirm in one line.
- **"what else did that session know?"**: find out yourself, from the
  live session or its transcript, as the section above describes. Only
  when the user wants to continue that conversation themselves is the
  answer `cd <from>` and `claude --resume <session>`.

## Listing without a model round trip

The script has five modes, and two of them never involve a model:

| Mode | Output | Used by |
|---|---|---|
| *(none)* | human-readable list, stale flags | step 1 above |
| `origin <file>` | the sending session's id, transcript, and whether it's reachable | step 3 above |
| `stamp` | frontmatter lines identifying the running session | the `dispatch` skill |
| `count` | bare number, empty when zero | the oh-my-posh status-line segment |
| `hook` | SessionStart JSON | the plugin's `SessionStart` hook |

When the user only wants to look, they don't need this skill at all: the
status line shows a live count and the session-start notice names the
newest. This skill is for the part that genuinely needs a model: absorbing
one. `${CLAUDE_PLUGIN_ROOT}` is set when the model runs step 1, but not in
the shell behind a `!`-prefixed command, so there's no stable one-liner to
hand the user for a bare look — point them at the status line instead.

## Packaging note

The script lives inside this skill's directory on purpose, so the skill and
the code the hook runs move together. The `relay` plugin ships the
`SessionStart` hook in `hooks/hooks.json`, which runs the script as
`${CLAUDE_PLUGIN_ROOT}/skills/pickup/dispatches hook` — no hand-wired entry
in `settings.json`.

One thing outside the plugin still points at the script, and it's glue, not
part of the plugin:

- `~/.config/oh-my-posh/claude-statusline.sh` — the status-line wrapper
  that calls `dispatches count`. It exists only because oh-my-posh 30 has no
  `command` segment and resolves `glob` against its own process cwd rather
  than the session's project directory. It can't use `${CLAUDE_PLUGIN_ROOT}`
  (unset at render time), so it points at the script in the local checkout
  (`clients/claude/plugins/relay/skills/pickup/dispatches`). Update that path
  if the checkout moves.
