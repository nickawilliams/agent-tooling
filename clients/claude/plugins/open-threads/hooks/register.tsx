import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Registry, Thread, ThreadStatus } from '../types'
import { toolDescription } from './convention'
import {
  answerLine,
  applyOps,
  notice,
  parseAnswer,
  parseVerb,
  verbOps,
  byStatus,
  citation,
  citedHandles,
  detail,
  detailsOf,
  fitted,
  fittedRuns,
  segments,
  shown,
  ASK_CHIP,
  commandDraft,
  LEAVE_LABEL,
  MOVE_LABEL,
  askOf,
  movesFor,
  answered,
  opFor,
  typedFor,
  NERD_GLYPH,
  STATUS_GLYPH,
  withinLines,
  wrappedLines,
  emptyRegistry,
  handleWidth,
  hiddenCounts,
  handle,
  listing,
  liveCount,
  normalized,
  ordered,
  parseFilter,
  parseHandles,
  parseSort,
  registerForModel,
  sessionOf,
} from './lib'
import type { Op, Segment, Sort } from './lib'

const TOOL = 'mcp__open-threads__threads'
const COMMAND = 'ot'
const KEEP_DAYS = 90

// Change the tag when a thread's fields or status names change: it declines what an earlier
// version left in the session's state, which outlives a reload.
const held = atom({ plugin: 'open-threads', key: 'registry' } as const, null, {
  shape: 'registry-3',
})

type Dollar = EngineInterface

const storeKey = (sessionId: string): string => `registry:${sessionId}`

const isRegistry = (value: unknown): value is Registry =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Registry).threads) &&
  typeof (value as Registry).next === 'number'

// A row is the handle, a gap, the text. In an app, rows sit two columns in
// from the heading; in the terminal the border already sets them off.
const ROW_INDENT = 2
const COLUMN_GAP = 2
// The border in the terminal: an edge and a column of padding on each side.
const FRAME_COLUMNS = 4
const TITLE = 'Open Threads'
// A theme key, so the handles follow the person's theme.
const HANDLE_COLOR = 'suggestion'
// The color replies give inline code, so a code span reads the same here.
const CODE_COLOR = 'suggestion'
// The theme's main text color: white on a dark theme.
const TITLE_COLOR = 'text'
// Dimming has one level, so a closed row goes a step further than a
// waiting or parked one by being dimmed from the theme's faintest gray.
const CLOSED_COLOR = 'subtle'
// The band's first column is one mark per status (the `status_style` setting).
// Each is a single cell wide in a terminal and has no emoji form, which the
// likelier marks (a pause sign, an hourglass) don't manage.
const GLYPH_COLUMNS = 1

// In a terminal the dim attribute overrides the color beneath it, so a
// closed row there shows its faint color undimmed; an app composes the two.
const isDimmed = (thread: Thread, isGrid: boolean): boolean =>
  thread.status === 'closed' ? !isGrid : thread.status !== 'open'
// The pane this plugin opened until 2026-12-01; closed where one is left.
const OLD_PANE = 'open-threads'

// A pressed handle is written into the prompt, in one of two ways (the
// `press_action` setting):
//
// - `answer` starts a line `OT7: ` of its own at the end of the draft and
//   leaves the caret there, so each press sets up the next answer.
// - `cite` writes the handle at the cursor, as if typed, and joins handles
//   pressed one after another with commas.
//
// It doesn't print the thread's record. A plugin can't answer a command it
// runs itself (`$.command.run` reaches every plugin's hooks but the
// caller's), so a press could never be the real `/ot OT7`.
type PressAction = 'answer' | 'cite' | 'command'

const press = async (
  $: Dollar,
  n: number,
  action: PressAction,
): Promise<void> => {
  const box = await $.prompt.read().catch(() => ({ text: '', cursor: 0 }))

  if (action === 'command') {
    const next = commandDraft(box.text, n)

    if (next === undefined) {
      $.ui.toast('Clear the prompt to build an /ot command.')

      return
    }

    await $.prompt
      .fill({ text: next.text, mode: 'replace', cursor: next.cursor })
      .catch(() => undefined)

    return
  }

  if (action === 'answer') {
    const next = answerLine(box.text, n)

    await $.prompt
      .fill({ text: next.text, mode: 'replace', cursor: next.cursor })
      .catch(() => undefined)

    return
  }

  const text = citation(box.text.slice(0, box.cursor), n)

  // Already in the group at the cursor: nothing to add.
  if (text === '') {
    return
  }

  await $.prompt.fill({ text, mode: 'insert' }).catch(() => undefined)
}

// Session ids whose missing register has already been looked for in the
// conversation, so an empty session scans its messages once, not per prompt.
const searched = new Set<string>()

/**
 * The register a continued conversation brought with it. Leaving a session
 * and coming back, or forking one, carries the conversation on under a new
 * session id, and the tool results in it still name the session they were
 * written in: the last of them is the register this one continues.
 */
const inherited = async (
  $: Dollar,
  sessionId: string,
): Promise<Registry | undefined> => {
  // Best effort: a host that can't read the conversation back leaves the
  // session with an empty register, which `import` can still fill.
  const messages = await $.session.messages().catch(() => [])
  const from = messages
    .flatMap(message => message.toolUses)
    .filter(use => use.tool === TOOL)
    .map(use => sessionOf(use.text ?? ''))
    .filter(id => id !== undefined && id !== sessionId)
    .at(-1)
  const stored = from === undefined ? undefined : await $.store.get(storeKey(from))

  return isRegistry(stored) ? { ...normalized(stored), sessionId } : undefined
}

/**
 * The register of the session now running. The state holds it between hooks;
 * the store holds it between runs, so a resumed session finds its handles.
 * A `/clear` starts a new session id with no `session.start`, hence the check.
 */
const load = async ($: Dollar): Promise<Registry> => {
  const sessionId = await $.session.id()
  const inState = await read($, held)
  const isCurrent = inState !== null && inState.sessionId === sessionId

  if (isCurrent && (inState.threads.length > 0 || searched.has(sessionId))) {
    return inState
  }

  const stored = await $.store.get(storeKey(sessionId))
  const own =
    isRegistry(stored) && stored.threads.length > 0
      ? normalized(stored)
      : undefined
  searched.add(sessionId)
  const carried = own === undefined ? await inherited($, sessionId) : undefined
  const registry =
    own ?? carried ?? emptyRegistry(sessionId, await $.clock.now())
  await update($, held, () => registry)

  if (carried !== undefined) {
    await $.store.set(storeKey(sessionId), carried)
  }

  return registry
}

const save = async ($: Dollar, registry: Registry): Promise<void> => {
  await update($, held, () => registry)
  await $.store.set(storeKey(registry.sessionId), registry)
}

// The store is one file capped at 4 MiB, so registers of sessions long gone
// are dropped.
const sweep = async ($: Dollar): Promise<void> => {
  const cutoff = (await $.clock.now()) - KEEP_DAYS * 86_400_000

  for (const key of await $.store.keys()) {
    const value = await $.store.get(key)

    if (isRegistry(value) && value.updatedAt < cutoff) {
      await $.store.delete(key)
    }
  }
}

const inputSchema = {
  type: 'object',
  required: ['ops'],
  properties: {
    ops: {
      type: 'array',
      minItems: 1,
      description: 'Changes to the register, applied in order.',
      items: {
        type: 'object',
        required: ['action'],
        properties: {
          action: {
            type: 'string',
            enum: [
              'open',
              'update',
              'close',
              'park',
              'wait',
              'reopen',
              'import',
              'list',
            ],
            description:
              'open: a new thread, the tool assigns its handle. update: reword the same ask, or add context. close: resolved or dropped, with a reason. park: the user deferred it. wait: it depends on someone else, the reason says who or what. reopen: back to open, from any other status. import: bring in a thread that already has a handle from before the register existed. list: change nothing and read the register back.',
          },
          handle: {
            type: ['integer', 'string'],
            description:
              'The thread, as 7 or "OT7". Every action but open needs it.',
          },
          text: {
            type: 'string',
            description:
              'One self-contained line: the thing itself, then the ask or next step.',
          },
          context: {
            type: 'string',
            description:
              'Background a cold reader needs to answer it. Shown by /ot <n>, not in replies.',
          },
          reason: {
            type: 'string',
            description:
              'Why it closed, why it is parked, or who or what it waits on.',
          },
          status: {
            type: 'string',
            enum: ['open', 'waiting', 'parked', 'closed'],
            description:
              'For open and import only; default open. closed is for import alone.',
          },
        },
      },
    },
  },
} as const

export const register: Register = (on, options) => {
  // What a bare `/ot` goes back to, and what a session starts with: the
  // plugin's `default_filter` and `default_sort` settings. A value that names
  // no filter or sort falls back to the open threads, grouped by status.
  const defaultFilter: readonly ThreadStatus[] =
    parseFilter(String(options.default_filter ?? '')) ?? ['open']
  const defaultSort: Sort = options.default_sort === 'id' ? 'id' : 'status'
  // The `title_position` setting also turns the title off: `hidden`, the
  // band is its rows alone.
  const hasTitle = options.title_position !== 'hidden'
  // The `status_style` setting: a mark in a column before the handle, or a
  // `(status)` prefix on the text of a thread that isn't open.
  const hasGlyphs = (options.status_style ?? options.state_style) !== 'prefix'
  // The `text_overflow` setting: a thread too long for its row wraps onto
  // more lines, or is cut to one with an ellipsis.
  const wrapsText = options.text_overflow !== 'truncate'
  // The `max_lines` setting: the most lines of threads the band draws, with
  // the rest counted on its last line. 0 leaves the height to the engine.
  const maxLines = Math.max(0, Math.floor(Number(options.max_lines ?? 0)) || 0)
  // The `nerd_font` setting: the status marks come from a Nerd Font. Only a
  // terminal draws in the person's own font, so an app keeps the plain marks.
  const hasNerdFont = options.nerd_font === true
  // The `record_view` setting: `/ot OT7` asks about the thread in the
  // engine's own question dialog, or prints its record in the transcript.
  const asksAbout = options.record_view !== 'print'
  // The `answer_delivery` setting: an answer typed in the thread dialog is
  // put in the prompt for the person to send, or sent for them. Sent, it
  // reaches the model as a message from this plugin, not as the person's
  // own prompt, and without the register beside it (both seen by trial), so
  // the default leaves the sending to them.
  const sendsAnswers = options.answer_delivery === 'send'
  // The `press_action` setting: what pressing a handle writes.
  const pressAction: PressAction =
    options.press_action === 'cite' || options.press_action === 'answer'
      ? options.press_action
      : 'command'
  // The `title_position` setting: where along the top the title sits.
  const titleJustify =
    options.title_position === 'right'
      ? 'flex-end'
      : options.title_position === 'center'
        ? 'center'
        : 'flex-start'

  // Which statuses the band lists, and in what order. `/ot` sets both for the
  // session; whichever it leaves out goes back to its default.
  const shownStatuses = atom(
    { plugin: 'open-threads', key: 'filter' } as const,
    defaultFilter,
  )
  const rowSort = atom(
    { plugin: 'open-threads', key: 'sort' } as const,
    defaultSort,
  )
  // The band turned off by the person with a bare `/ot`: nothing is drawn
  // until they turn it back on or ask for a view.
  const bandHidden = atom(
    { plugin: 'open-threads', key: 'hidden' } as const,
    false,
  )

  // The handles the register changed during the main turn now running, for
  // the end-of-turn check. A reload mid-turn loses them, and the check with
  // them: the worst case is a turn whose changes show in the pane alone.
  let touched = new Set<number>()
  // Whether the person has the band collapsed, as its last drawing saw it.
  let isBandCollapsed = false
  // The surfaces that have asked this load of the plugin for a band.
  const drawnOn = new Set<string>()

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'threads',
      description: toolDescription,
      inputSchema,
      isDeferred: false,
    })
    await $.command.register({
      name: COMMAND,
      description:
        'Show or hide the Open Threads band, filter it, or act on threads by handle',
      argumentHint:
        '[<n>… [answer] | close|park|reopen|show <n>… [reason] | open|waiting|parked|closed|active|all | reset] [--sort=id]',
    })
    await load($)
    await sweep($)
    void $.ui.close({ id: OLD_PANE }).catch(() => undefined)
    // The thread pane that `/ot OT7` opened before it became a dialog.
    void $.ui.close({ id: 'open-threads-record' }).catch(() => undefined)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const registry = await load($)

    if (registry.threads.length === 0) {
      return next(e)
    }

    // A closed thread is only a handle in the register, so one the user
    // cites comes with its record: what it was, and how it ended.
    const cited = citedHandles(e.text)
      .map(n => registry.threads.find(thread => thread.n === n))
      .filter((thread): thread is Thread => thread?.status === 'closed')
      .map(thread => `The user cites a closed thread.\n${detail(thread)}`)

    return next({
      ...e,
      context: [
        ...(e.context ?? []),
        registerForModel(registry, await $.clock.now()),
        ...cited,
      ],
    })
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      touched = new Set()
    }

    return next(e)
  })

  // Answered at `tool.call`, ahead of the permission check: the register is
  // the plugin's own state, and a prompt per change would defeat it.
  on('tool.call', { tool: TOOL }, async ($, e) => {
    const ops = Array.isArray(e.ops) ? (e.ops as Op[]) : []

    if (ops.length === 0) {
      return { deny: 'Give the changes as a non-empty "ops" list.' }
    }

    const now = await $.clock.now()
    const applied = applyOps(await load($), ops, now)
    await save($, applied.registry)

    if (e.agentId === undefined) {
      applied.touched.forEach(n => touched.add(n))
    }

    return {
      result: [
        ...applied.lines,
        '',
        registerForModel(applied.registry, now),
      ].join('\n'),
    }
  })

  // A turn that changed threads and named none of them in its answer gets the
  // block added beneath it, so a change never goes unreported.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)

    if (e.agentId !== undefined || e.reason !== 'answer' || touched.size === 0) {
      return done
    }

    const changed = [...touched].sort((a, b) => a - b)
    touched = new Set()
    const named = new Set(citedHandles(e.answer))
    const missing = changed.filter(n => !named.has(n))

    if (missing.length === 0) {
      return done
    }

    return { ...done, text: notice(await load($), missing) }
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const registry = await load($)
    const now = await $.clock.now()
    const args = e.args.trim()
    // The first word decides the job: nothing flips the band on or off, a
    // verb acts on threads by handle, a handle asks about a thread, and
    // anything else is a view of the band.
    const word = args.toLowerCase()

    // Bare, it turns the band off or back on. Off, nothing is drawn; the
    // line a turn's changes get still prints, so a new thread isn't missed.
    if (word === '') {
      const isHidden = !(await read($, bandHidden))

      await update($, bandHidden, () => isHidden)

      // Nothing draws a band here, so the list is what there is to show.
      if ((await $.session.surfaces()).length === 0) {
        return {
          text: listing(registry, now, await read($, shownStatuses)),
          isTextDisplayOnly: true,
        }
      }

      $.ui.toast(
        isHidden
          ? 'Open Threads hidden. /ot shows it again.'
          : 'Open Threads shown.',
      )

      return {}
    }

    // `/ot reset` goes back to the configured view, and shows the band.
    if (word === 'reset') {
      await update($, shownStatuses, () => defaultFilter)
      await update($, rowSort, () => defaultSort)
      await update($, bandHidden, () => false)

      return {}
    }

    const asked = parseVerb(args)

    if (asked !== undefined && asked.handles.length === 0) {
      return {
        text: `/ot ${asked.verb} needs a thread, such as /ot ${asked.verb} 7${asked.verb === 'close' || asked.verb === 'park' ? ' and an optional reason after it' : ''}.`,
        isTextDisplayOnly: true,
      }
    }

    if (asked !== undefined && asked.verb !== 'show') {
      const { ops, lines } = verbOps(registry, asked.verb, asked.handles, asked.reason)

      if (ops.length > 0) {
        await save($, applyOps(registry, ops, now).registry)
      }

      return { text: lines.join('\n'), isTextDisplayOnly: true }
    }

    // Handles and then words are the person's answer to those threads. It
    // is sent to the model as a prompt, `OT7, OT9: <words>`, so one command
    // answers a thread. A prompt the plugin submits is recorded as the
    // plugin's, and the plugin's own prompt hook doesn't see it; but the
    // command the person typed, with the same words, is in the transcript
    // just before it, and the register goes along as the command's context.
    const said = asked === undefined ? parseAnswer(args) : undefined

    if (said !== undefined) {
      const missing = said.handles.filter(
        n => !registry.threads.some(thread => thread.n === n),
      )

      if (missing.length > 0) {
        return {
          text: `${missing.map(handle).join(', ')}: no such thread. Nothing was sent.`,
          isTextDisplayOnly: true,
        }
      }

      const text = `${said.handles.map(handle).join(', ')}: ${said.message}`

      // A prompt can't be submitted from inside the command's own hook: it
      // would wait on the turn the hook is holding. So it goes once the
      // hook has returned.
      $.clock.after(0, () => {
        void $.prompt.submit({ text }).catch(async () => {
          // Where a prompt can't be sent, it is left in the box to send.
          await $.prompt.fill({ text, mode: 'replace' }).catch(() => undefined)
        })
      })

      return { context: [registerForModel(registry, now)] }
    }

    // `/ot debug` says where the session draws, for when a band is missing:
    // a remote app shows mod UI only once it has attached as a surface.
    if (word === 'debug') {
      const surfaces = await $.session.surfaces()
      const filter = await read($, shownStatuses)

      return {
        text: [
          `Surfaces attached: ${surfaces.length > 0 ? surfaces.join(', ') : 'none'}`,
          `Band last drawn on: ${drawnOn.size > 0 ? [...drawnOn].join(', ') : 'nothing yet'}`,
          `Band collapsed: ${isBandCollapsed ? 'yes' : 'no'}`,
          `Band hidden: ${(await read($, bandHidden)) ? 'yes' : 'no'}`,
          `Listing: ${filter.join(', ')}, sorted by ${await read($, rowSort)}`,
          `Threads: ${registry.threads.length} (${liveCount(registry)} not closed), next ${handle(registry.next)}`,
          `Session: ${registry.sessionId}`,
        ].join('\n'),
        isTextDisplayOnly: true,
      }
    }

    // `/ot show 7` prints the record; a handle alone asks about the thread.
    const handles = asked === undefined ? parseHandles(args) : asked.handles
    const isShow = asked !== undefined

    if (handles !== undefined) {
      // The dialog needs someone to ask, and a thread to ask about. Handles
      // the register doesn't hold are still answered in the transcript.
      const known = handles.filter(n =>
        registry.threads.some(thread => thread.n === n),
      )
      const attached = await $.session.surfaces()

      if (!isShow && asksAbout && known.length > 0 && attached.length > 0) {
        const unknown = handles.filter(n => !known.includes(n))
        // One dialog per thread, in turn. The plugin owns the store, so a
        // chosen move changes the register with no model turn; the model
        // reads the new status beside the next prompt. Text typed under Other
        // is the person's answer to the thread, for the model. A dialog
        // dismissed stops the run; answers already typed are still kept. Not awaited: the command returns so the dialog can
        // take the screen.
        void (async () => {
          const typed: [number, string][] = []

          try {
            for (const n of known) {
              const thread = (await load($)).threads.find(one => one.n === n)

              if (thread === undefined) continue

              const answer = await $.ui.ask(askOf(thread, sendsAnswers), {
                options: [
                  LEAVE_LABEL,
                  ...movesFor(thread.status).map(move => MOVE_LABEL[move]),
                ],
                header: ASK_CHIP,
              })
              const op = opFor(thread, answer)
              const words = typedFor(thread, answer)

              if (op !== undefined) {
                const applied = applyOps(
                  await load($),
                  [op],
                  await $.clock.now(),
                )

                await save($, applied.registry)
              }
              if (words !== undefined) typed.push([n, words])
            }
          } finally {
            // The answers typed are for the model, a line per thread. They
            // are written into the prompt once the dialogs are done, since
            // it can't be filled while one is up, or sent as one prompt
            // where the setting says so; the person's draft then stays put.
            if (typed.length > 0) {
              const sent =
                sendsAnswers &&
                (await $.prompt
                  .submit({
                    text: typed
                      .map(([n, words]) => `${handle(n)}: ${words}`)
                      .join('\n'),
                  })
                  .then(
                    () => true,
                    () => false,
                  ))

              // Where a prompt can't be sent, the answers are left in the
              // box for the person to send.
              if (!sent) {
                for (const [n, words] of typed) {
                  const box = await $.prompt
                    .read()
                    .catch(() => ({ text: '', cursor: 0 }))
                  const next = answered(box.text, n, words)

                  await $.prompt
                    .fill({ text: next.text, mode: 'replace', cursor: next.cursor })
                    .catch(() => undefined)
                }
              }
            }
          }
        })().catch(() => {})

        return unknown.length === 0
          ? {}
          : { text: detailsOf(registry, unknown), isTextDisplayOnly: true }
      }

      // The terminal's dim code would show as stray characters in an app.
      const surfaces = await $.session.surfaces()
      const isTerminalOnly = surfaces.length === 1 && surfaces[0] === 'terminal'

      return {
        text: detailsOf(
          registry,
          handles,
          isTerminalOnly,
          hasNerdFont && isTerminalOnly ? NERD_GLYPH : STATUS_GLYPH,
        ),
        isTextDisplayOnly: true,
      }
    }

    // A view: which statuses the band lists, and in what order. A sort given
    // alone keeps the statuses as they are. Asking for a view shows the band.
    const { rest, sort } = parseSort(args, await read($, rowSort))
    const filter =
      sort === undefined
        ? undefined
        : rest === ''
          ? await read($, shownStatuses)
          : parseFilter(rest, defaultFilter)

    if (filter === undefined || sort === undefined) {
      return {
        text: [
          `/ot doesn't know "${args}". It takes:`,
          '  /ot                          show or hide the band',
          '  /ot open|waiting|parked|closed|active|all [--sort=id|status]',
          '  /ot reset                    back to your default view',
          '  /ot 7, 9                     ask about threads',
          '  /ot 7, 9 <your answer>       answer threads',
          '  /ot close|park 7 [reason]    close or park threads',
          '  /ot reopen 7                 reopen threads',
          '  /ot show 7                   print a thread with its history',
          '  /ot debug                    where the band draws',
        ].join('\n'),
        isTextDisplayOnly: true,
      }
    }

    await update($, shownStatuses, () => filter)
    await update($, rowSort, () => sort)
    await update($, bandHidden, () => false)

    // The band shows the list, so the transcript repeats it only where the
    // band can't: collapsed by the person, or on a host that draws nothing.
    const isBandShowing =
      !isBandCollapsed && (await $.session.surfaces()).length > 0

    return isBandShowing
      ? {}
      : { text: listing(registry, now, filter), isTextDisplayOnly: true }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    isBandCollapsed = e.props.isCollapsed
    drawnOn.add(e.surface)
    const registry = await read($, held)
    const filter = await read($, shownStatuses)
    const listed =
      registry === null ? [] : filter.flatMap(status => byStatus(registry, status))

    // Nothing to list and nothing live: the band gives its rows back.
    if (
      registry === null ||
      e.props.hasSurvey ||
      (await read($, bandHidden)) ||
      (listed.length === 0 && liveCount(registry) === 0)
    ) {
      return next(e)
    }

    const { Box, Button, Link, Text } = $.ui.resolve(e)
    // A thread's text as its runs are set: bold, italic, struck through,
    // a code span in the color replies give one, a link pressable. Text
    // with nothing set stays one string. A row that isn't open is dimmed
    // as a whole, so its code spans keep the row's own color.
    const drawn = (runs: readonly Segment[], isOpen: boolean) =>
      runs.every(run => Object.keys(run).length === 1)
        ? runs.map(run => run.text).join('')
        : runs.map(run => {
            const isSet =
              run.bold === true ||
              run.italic === true ||
              run.strike === true ||
              run.code === true
            const words = isSet ? (
              <Text
                bold={run.bold}
                italic={run.italic}
                strikethrough={run.strike}
                color={run.code === true && isOpen ? CODE_COLOR : undefined}
              >
                {run.text}
              </Text>
            ) : (
              run.text
            )

            return run.href === undefined ? (
              words
            ) : (
              <Link href={run.href}>{words}</Link>
            )
          })

    // One row per listed thread, up to the `max_lines` budget when one is
    // set. Without one, a band taller than its slot is the engine's to
    // scroll.
    const isGrid = e.surface === 'terminal'
    const sorted = ordered(listed, await read($, rowSort))
    const gutter = handleWidth(sorted)
    const room =
      e.props.bodyColumns -
      FRAME_COLUMNS -
      gutter -
      COLUMN_GAP -
      (hasGlyphs ? GLYPH_COLUMNS + COLUMN_GAP : 0)
    const glyphOf = hasNerdFont && isGrid ? NERD_GLYPH : STATUS_GLYPH
    const prefixed = (thread: Thread): string =>
      hasGlyphs || thread.status === 'open'
        ? thread.text
        : `(${thread.status}) ${thread.text}`
    const rows = withinLines(
      sorted,
      thread =>
        isGrid && wrapsText ? wrappedLines(shown(prefixed(thread)), room) : 1,
      maxLines,
    )
    // Under the rows, one line counts the threads not on show, by status:
    // those the filter leaves out and those that didn't fit. It starts in
    // the text column, under the thread texts.
    const unseen = hiddenCounts(registry, rows, filter)
    const label = prefixed
    const handleColor = (thread: Thread): string | undefined =>
      thread.status === 'open'
        ? HANDLE_COLOR
        : thread.status === 'closed'
          ? CLOSED_COLOR
          : undefined

    // The rows are two columns that size themselves: every handle in one box
    // and every text in the box beside it, each a stack of one-line rows. So
    // the text lines up in any typeface, which a width counted in cells does
    // not give: the desktop app clipped `OT1` to a sliver at three. The
    // handle is a button that writes it into the prompt, the way the
    // `press_action` setting says. A press reports no modifier keys, so a
    // shift-click can't choose between the two ways; a second button per row
    // for the other way was tried and dropped as clutter.
    //
    // The terminal is a grid of cells, so there each text is cut to the room
    // by hand; an app draws in its own type and cuts each row itself.

    const nothing = `Nothing ${filter.join(', ')}.`
    const body = rows.length === 0 ? (
      <Box flexDirection="column">
        <Text dimColor>{nothing}</Text>
        {unseen !== '' && <Text dimColor>{unseen}</Text>}
      </Box>
    ) : isGrid && wrapsText ? (
      // Wrapped text makes rows of different heights, so the stacked columns
      // would drift apart. Each thread is a row of its own here instead, and
      // the columns line up because the terminal's cells are a fixed width:
      // the mark is one cell and every handle is padded to the widest.
      <Box flexDirection="column">
        {rows.map(thread => (
          <Box flexDirection="row" columnGap={COLUMN_GAP}>
            {hasGlyphs && (
              <Box flexShrink={0}>
                <Text color={handleColor(thread)} dimColor={isDimmed(thread, true)}>
                  {glyphOf[thread.status]}
                </Text>
              </Box>
            )}
            <Box flexShrink={0}>
              <Button
                key={`band-${thread.n}`}
                plain
                dimColor={isDimmed(thread, true)}
                onPress={() => press($, thread.n, pressAction)}
              >
                <Text
                  bold
                  color={handleColor(thread)}
                  dimColor={isDimmed(thread, true)}
                >
                  {handle(thread.n).padEnd(gutter)}
                </Text>
              </Button>
            </Box>
            <Box width={room} flexShrink={1}>
              <Text
                color={thread.status === 'closed' ? CLOSED_COLOR : undefined}
                dimColor={isDimmed(thread, true)}
                wrap="wrap"
              >
                {drawn(segments(label(thread)), thread.status === 'open')}
              </Text>
            </Box>
          </Box>
        ))}
        {unseen !== '' && (
          <Box flexDirection="row" columnGap={COLUMN_GAP}>
            {hasGlyphs && <Text>{' '.repeat(GLYPH_COLUMNS)}</Text>}
            <Text>{' '.repeat(gutter)}</Text>
            <Text dimColor>{fitted(unseen, room)}</Text>
          </Box>
        )}
      </Box>
    ) : (
      <Box flexDirection="row" columnGap={COLUMN_GAP}>
        {hasGlyphs && (
          <Box flexDirection="column" flexShrink={0}>
            {rows.map(thread => (
              <Text
                color={handleColor(thread)}
                dimColor={isDimmed(thread, isGrid)}
              >
                {glyphOf[thread.status]}
              </Text>
            ))}
            {unseen !== '' && <Text> </Text>}
          </Box>
        )}
        <Box flexDirection="column" flexShrink={0}>
          {rows.map(thread => (
            <Button
              key={`band-${thread.n}`}
              plain
              dimColor={isDimmed(thread, isGrid)}
              onPress={() => press($, thread.n, pressAction)}
            >
              <Text
                bold
                color={handleColor(thread)}
                dimColor={isDimmed(thread, isGrid)}
              >
                {isGrid ? handle(thread.n).padEnd(gutter) : handle(thread.n)}
              </Text>
            </Button>
          ))}
          {unseen !== '' && <Text> </Text>}
        </Box>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          {rows.map(thread => (
            <Text
              color={thread.status === 'closed' ? CLOSED_COLOR : undefined}
              dimColor={isDimmed(thread, isGrid)}
              wrap={isGrid ? undefined : 'truncate-end'}
            >
              {drawn(
                isGrid
                  ? fittedRuns(segments(label(thread)), room)
                  : segments(label(thread)),
                thread.status === 'open',
              )}
            </Text>
          ))}
          {unseen !== '' && (
            <Text dimColor wrap={isGrid ? undefined : 'truncate-end'}>
              {isGrid ? fitted(unseen, room) : unseen}
            </Text>
          )}
        </Box>
      </Box>
    )

    // An app draws the band in a frame of its own, so there the title is a
    // heading on the first row and the rows sit indented beneath it.
    if (!isGrid) {
      return (
        <Box flexDirection="column">
          {hasTitle && (
            <Box flexDirection="row" justifyContent={titleJustify}>
              <Text bold color={TITLE_COLOR} size="heading">
                {TITLE}
              </Text>
            </Box>
          )}
          <Box paddingLeft={hasTitle ? ROW_INDENT : 0}>{body}</Box>
        </Box>
      )
    }

    // In the terminal the rows sit in a border, with the title set into its
    // top edge. A Box has no title of its own, and one can't draw on its own
    // edge: whatever a child puts there is clipped. So the title belongs to a
    // wrapper around the box and is placed over the wrapper's first row,
    // which is the box's top edge, and spans it, so the title can sit at
    // either end or in the middle. It comes after the box, because the later
    // sibling is the one painted on top. The spaces at its ends break the
    // edge around it. (Tried in a live terminal on Claude Code 2.1.330: a
    // child with a negative top margin, a child placed at row -1, and a
    // sibling before the box all drew nothing on the edge.)

    return (
      <Box flexDirection="column">
        <Box
          flexDirection="column"
          borderStyle="round"
          borderDimColor
          paddingX={1}
        >
          {body}
        </Box>
        {hasTitle && (
          <Box
            position="absolute"
            top={0}
            left={0}
            right={0}
            paddingX={2}
            flexDirection="row"
            justifyContent={titleJustify}
          >
            <Text bold color={TITLE_COLOR}>
              {' '}
              {TITLE}
            </Text>
            <Text> </Text>
          </Box>
        )}
      </Box>
    )
  })
}
