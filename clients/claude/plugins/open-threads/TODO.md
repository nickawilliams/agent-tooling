# open-threads: bringing `/ot` into order

Recommendations from a review of the command, its arguments, and the
plugin's settings on 2026-12-02. The review found that `/ot` does three
unrelated jobs (setting the band's view, acting on threads, diagnostics)
told apart only by the shape of its arguments, that actions on a thread
are reachable only through a dialog, and that the settings hold several
leftovers from experiments.

Suggested order: 1 with 5, then 4, with 2 and 3 riding along.

- [x] **1. Give the command a grammar where the first word decides the
      job.** Make bare `/ot` toggle the band on and off instead of
      resetting it, and add `/ot reset` to return the filter and sort to
      the defaults (showing the band if it was hidden). Keep
      `/ot <state…>` (filter the band, and show it if hidden) and
      `/ot 9, 13` (ask about those threads in the dialog). Hidden means
      the plugin draws nothing, with a notice saying how to get it back. Rename the `some` filter to `active`. Add direct verbs:
      `/ot close 9 [reason]`, `/ot park 9, 13 [reason]`, `/ot reopen 9`,
      and `/ot show 9` for the full record with history. Rename the
      diagnostics from `/ot status` to `/ot debug`. The verbs are
      imperative and the filters are states, so the two stop colliding;
      the dialog becomes the "let me look first" path and the verbs the
      fast one.

- [ ] **2. Say what the band is showing.** When a filter or sort other
      than the default is on, name it in the band's title edge, such as
      "Open Threads · parked".

- [x] **3. Use one word for a thread's status.** "Status" everywhere:
      code, the tool's field, settings, and docs. A register stored with
      the old `state` field, the tool's old `state` field, and a saved
      `state_style` setting are all still read.

- [ ] **4. Cut the settings to real preferences.** Keep `default_filter`,
      `default_sort`, `title_position`, `nerd_font`, `max_lines`, and
      `press_action` reduced to `command` and `answer`. Remove
      `status_style`, `text_overflow` (done), `record_view` (replaced by
      `/ot show`), `answer_delivery` (once OT24 is decided), and the
      `cite` press mode. Give what remains a consistent naming pattern.

- [x] **5. Make a wrong invocation helpful.** An unknown first word
      lists the verbs and the filters. `/ot 9, 13 some text` was the
      wrong invocation that prompted this; it is now a form of its own,
      sending `OT9, OT13: some text` to the model as the answer to those
      threads.

- [ ] **Follow-ups.** Close OT18, which recommendation 4 mostly removes.
      Decide OT24 before removing `answer_delivery`. Update `README.md`
      and `DESIGN.md` for the new grammar and the shorter settings list.

## Left alone on purpose

The band's look, the dialog's four fixed options, the rules in the tool
description, and a handle press building the `/ot` command. Those have
settled.
