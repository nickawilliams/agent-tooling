// The register's rules, free of the engine: every function here is pure, so
// the tests exercise numbering and status changes without a session.

import type { Registry, Thread, ThreadStatus } from '../types'

export type Op = {
  action?: unknown
  handle?: unknown
  text?: unknown
  context?: unknown
  reason?: unknown
  status?: unknown
  /** The field's older name, still read. */
  state?: unknown
}

export type Applied = {
  registry: Registry
  /** One line per op, for the model. */
  lines: string[]
  /** Handles this batch touched, for the end-of-turn check. */
  touched: number[]
}

const STATUSES: readonly ThreadStatus[] = ['open', 'waiting', 'parked', 'closed']

export const handle = (n: number): string => `OT${n}`

export const emptyRegistry = (sessionId: string, now: number): Registry => ({
  sessionId,
  next: 1,
  threads: [],
  updatedAt: now,
})

const asText = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

// Accepts 7, "7" and "OT7": the model and the user both write the handle.
export const asNumber = (value: unknown): number | undefined => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.trim().replace(/^OT/i, ''))
        : Number.NaN

  return Number.isInteger(n) && n > 0 ? n : undefined
}

// `needs-you` was the name of `open` until 2026-12-01: registers stored
// before then, and a model that remembers the old word, still say it.
export const asStatus = (value: unknown): ThreadStatus | undefined =>
  value === 'needs-you' ? 'open' : STATUSES.find(status => status === value)

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, ' ')

/**
 * Applies a batch of ops in order. An op that fails is reported and skipped;
 * the rest still apply, so one bad handle doesn't lose a batch.
 */
export const applyOps = (
  before: Registry,
  ops: readonly Op[],
  now: number,
): Applied => {
  let next = before.next
  const threads = before.threads.map(thread => ({ ...thread }))
  const lines: string[] = []
  const touched = new Set<number>()

  const find = (op: Op): Thread | string => {
    const n = asNumber(op.handle)

    if (n === undefined) {
      return `${String(op.action)}: needs a handle.`
    }

    return (
      threads.find(thread => thread.n === n) ??
      `${handle(n)}: no such thread. Handles are assigned by "open".`
    )
  }

  const move = (
    thread: Thread,
    status: ThreadStatus,
    action: string,
    reason: string | undefined,
  ): void => {
    thread.status = status
    thread.reason = reason
    thread.updatedAt = now
    thread.history = [...thread.history, { at: now, action, note: reason }]
    touched.add(thread.n)
  }

  for (const op of ops) {
    const text = asText(op.text)
    const context = asText(op.context)
    const reason = asText(op.reason)

    if (op.action === 'list') {
      continue
    }

    if (op.action === 'open') {
      if (text === undefined) {
        lines.push('open: needs text.')
        continue
      }

      const status = asStatus(op.status ?? op.state) ?? 'open'

      if (status === 'closed') {
        lines.push('open: a thread cannot be opened closed.')
        continue
      }

      const n = next
      next += 1
      threads.push({
        n,
        text: oneLine(text),
        context,
        status,
        reason,
        openedAt: now,
        updatedAt: now,
        history: [{ at: now, action: 'open', note: oneLine(text) }],
      })
      touched.add(n)
      lines.push(`Opened ${handle(n)} (${status}).`)
      continue
    }

    if (op.action === 'import') {
      const n = asNumber(op.handle)

      if (n === undefined || text === undefined) {
        lines.push('import: needs the existing handle and its text.')
        continue
      }

      if (threads.some(thread => thread.n === n)) {
        lines.push(`${handle(n)}: already in the register; not imported.`)
        continue
      }

      const status = asStatus(op.status ?? op.state) ?? 'open'
      threads.push({
        n,
        text: oneLine(text),
        context,
        status,
        reason,
        openedAt: now,
        updatedAt: now,
        history: [{ at: now, action: 'import', note: oneLine(text) }],
      })
      next = Math.max(next, n + 1)

      // A thread imported already closed is history, not a change to report.
      if (status !== 'closed') {
        touched.add(n)
      }

      lines.push(`Imported ${handle(n)} (${status}).`)
      continue
    }

    const thread = find(op)

    if (typeof thread === 'string') {
      lines.push(thread)
      continue
    }

    if (op.action === 'update') {
      if (text === undefined && context === undefined) {
        lines.push(`${handle(thread.n)}: update needs text or context.`)
        continue
      }

      if (text !== undefined) {
        thread.text = oneLine(text)
        thread.history = [
          ...thread.history,
          { at: now, action: 'update', note: thread.text },
        ]
      }

      thread.context = context ?? thread.context
      thread.updatedAt = now
      touched.add(thread.n)
      lines.push(`Updated ${handle(thread.n)}.`)
    } else if (op.action === 'close') {
      if (reason === undefined) {
        lines.push(`${handle(thread.n)}: close needs a reason.`)
        continue
      }

      move(thread, 'closed', 'close', reason)
      lines.push(`Closed ${handle(thread.n)}.`)
    } else if (op.action === 'park') {
      move(thread, 'parked', 'park', reason)
      lines.push(`Parked ${handle(thread.n)}.`)
    } else if (op.action === 'wait') {
      if (reason === undefined) {
        lines.push(`${handle(thread.n)}: wait needs a reason: who or what.`)
        continue
      }

      move(thread, 'waiting', 'wait', reason)
      lines.push(`${handle(thread.n)} is waiting.`)
    } else if (op.action === 'reopen' || op.action === 'need') {
      move(thread, 'open', 'reopen', reason)
      lines.push(`Reopened ${handle(thread.n)}.`)
    } else {
      lines.push(`Unknown action: ${String(op.action)}.`)
    }
  }

  return {
    registry: { ...before, next, threads, updatedAt: now },
    lines,
    touched: [...touched].sort((a, b) => a - b),
  }
}

export const byStatus = (registry: Registry, status: ThreadStatus): Thread[] =>
  registry.threads
    .filter(thread => thread.status === status)
    .sort((a, b) => a.n - b.n)

/** Threads not yet closed, whatever their status. */
export const liveCount = (registry: Registry): number =>
  registry.threads.filter(thread => thread.status !== 'closed').length

const days = (from: number, now: number): string => {
  const count = Math.floor((now - from) / 86_400_000)

  return count < 1 ? 'today' : `${count}d`
}

const row = (thread: Thread, now: number): string => {
  const reason = thread.reason === undefined ? '' : ` [${thread.reason}]`

  return `- \`${handle(thread.n)}\` — ${thread.text}${reason} (opened ${days(thread.openedAt, now)})`
}

/** The register as the model reads it beside each prompt. */
export const registerForModel = (registry: Registry, now: number): string => {
  const sections = [
    ['Open (needs the user)', byStatus(registry, 'open')],
    ['Waiting on someone else', byStatus(registry, 'waiting')],
    ['Parked', byStatus(registry, 'parked')],
  ] as const
  const body = sections
    .filter(([, threads]) => threads.length > 0)
    .map(([title, threads]) =>
      [`${title}:`, ...threads.map(thread => row(thread, now))].join('\n'),
    )
  const closed = byStatus(registry, 'closed').map(thread => handle(thread.n))

  return [
    '<open-threads-register>',
    'The Open Threads register for this session, from the open-threads tool. It is the record: trust it over any earlier reply or summary.',
    body.length > 0 ? body.join('\n\n') : 'No threads open, waiting, or parked.',
    closed.length > 0 ? `Closed: ${closed.join(', ')}.` : '',
    `Next handle: ${handle(registry.next)}.`,
    `Register of session ${registry.sessionId}.`,
    '</open-threads-register>',
  ]
    .filter(line => line !== '')
    .join('\n')
}

const when = (at: number): string => new Date(at).toISOString().slice(0, 16)

/** Everything known about one thread: `/ot <n>`, and a handle the user cites. */
export const detail = (thread: Thread): string =>
  [
    `\`${handle(thread.n)}\` — ${thread.text}`,
    `Status: ${thread.status}${thread.reason === undefined ? '' : ` (${thread.reason})`}`,
    thread.context === undefined ? '' : `Context: ${thread.context}`,
    'History:',
    ...thread.history.map(
      event =>
        `- ${when(event.at)} ${event.action}${event.note === undefined ? '' : `: ${event.note}`}`,
    ),
  ]
    .filter(line => line !== '')
    .join('\n')

/** One mark per status: the band's first column and a record's first line. */
export const STATUS_GLYPH: Record<ThreadStatus, string> = {
  open: '●',
  waiting: '⧗',
  parked: '○',
  closed: '✓',
}

/**
 * The same marks from a Nerd Font, for a terminal whose font has them (the
 * `nerd_font` setting). All four are from the Octicons block, chosen by eye;
 * one set keeps their weight and width alike. Written as escapes because
 * most editors and diffs can't draw them.
 */
export const NERD_GLYPH: Record<ThreadStatus, string> = {
  open: '\uf444',
  waiting: '\uf46a',
  parked: '\uf461',
  closed: '\uf42e',
}

/**
 * The same four Octicons as outlines, for an app: its interface font has no
 * Nerd Font icons and it will not fall back to an installed one, so it draws
 * them as images. Taken from a Nerd Font's glyphs, on a 1000-unit em with y
 * running up.
 */
const NERD_OUTLINE: Record<ThreadStatus, string> = {
  open: 'M224 486Q259 506 300 506Q341 506 376 486Q410 465 430 430Q450 396 450 356Q450 315 430 280Q410 246 376 226Q341 206 300 206Q259 206 224 226Q190 246 170 280Q150 315 150 356Q150 396 170 430Q190 465 224 486Z',
  waiting:
    'M30 355Q32 355 34 356Q47 356 56 348Q65 339 66 327Q72 284 92 246Q112 208 143 180Q174 152 214 136Q255 121 300 121Q352 121 398 142Q444 163 477 200L425 252Q422 255 422 260Q422 264 426 267Q429 270 433 270Q433 270 472 270Q511 270 550 270H589Q593 270 596 267Q600 264 600 259V103Q600 99 596 96Q593 93 589 93Q585 93 582 96Q582 96 567 110Q552 125 537 140L523 154Q480 109 422 82Q365 56 300 56Q243 56 192 76Q140 97 100 132Q61 167 35 216Q9 265 2 320Q2 322 2 324Q2 336 10 345Q18 354 30 355ZM300 591Q248 591 202 570Q156 549 123 511L175 460Q178 457 178 452Q178 448 174 444Q171 441 167 441Q167 441 128 441Q89 441 50 441H11Q7 441 4 444Q0 448 0 452V608Q0 612 4 616Q7 619 11 619Q15 619 18 615Q18 615 33 600Q48 586 63 572L77 557Q120 602 178 628Q235 655 300 655Q357 655 408 635Q460 615 500 580Q539 544 565 496Q591 447 598 392Q598 390 598 388Q598 374 588 365Q579 356 566 356Q553 356 544 364Q535 372 534 384Q528 427 508 466Q488 504 457 532Q426 559 385 575Q344 591 300 591Z',
  parked:
    'M113 552Q113 579 132 598Q151 617 178 617H421Q448 617 468 598Q487 579 487 552V122Q487 110 479 102Q471 93 459 93Q449 93 441 100Q441 100 406 129Q371 158 335 187L300 216L159 100Q151 93 141 93Q129 93 121 102Q113 110 113 122ZM178 562Q175 562 172 559Q169 556 169 552V181L282 274Q290 281 300 281Q310 281 318 274Q318 274 346 250Q374 227 402 204L431 181V552Q431 556 428 559Q425 562 421 562Z',
  closed:
    'M589 511 226 148Q215 136 199 136Q183 136 173 148Q173 148 132 188Q91 229 50 269L10 310Q0 321 0 336Q0 351 11 362Q22 374 38 374Q53 374 63 363Q63 363 97 329Q131 295 166 261L199 227L536 563Q547 575 562 575Q578 575 589 564Q600 552 600 536Q600 521 589 511Z',
}

/**
 * An image can't take a theme color, so each status has one fixed color that
 * reads on a light and a dark background: a blue for open, grays below it.
 */
const NERD_ICON_COLOR: Record<ThreadStatus, string> = {
  open: '#5b8def',
  waiting: '#8a8a8a',
  parked: '#8a8a8a',
  closed: '#a8a8a8',
}

/**
 * A status's Nerd Font icon as an SVG document, for a surface that draws one.
 * The drawing is as tall as an app's line of text (20 pixels to the icon's
 * 14), with the icon in the middle of it: an image sits at the top of its
 * row, and one only as tall as the icon rode about three pixels above the
 * text beside it.
 */
export const nerdIconSvg = (status: ThreadStatus): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -813 640 914">` +
  `<path transform="scale(1,-1)" fill="${NERD_ICON_COLOR[status]}" d="${NERD_OUTLINE[status]}"/></svg>`

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

/** A moment in the reader's own time zone, such as `Dec 1 15:04`. */
const stamp = (at: number): string => {
  const date = new Date(at)
  const pad = (value: number): string => String(value).padStart(2, '0')

  return `${MONTHS[date.getMonth()]} ${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const PAST: Record<string, string> = {
  open: 'opened',
  import: 'imported',
  update: 'reworded',
  close: 'closed',
  park: 'parked',
  wait: 'waiting',
  reopen: 'reopened',
  need: 'reopened',
}

/** A thread's history, one line per event: when, then what was done. */
export const historyOf = (thread: Thread): string[] =>
  thread.history.map(event => {
    const did = PAST[event.action] ?? event.action
    // An open or import event's note is the thread's own text, already shown.
    const isRepeat =
      event.note === undefined ||
      event.note === thread.text ||
      event.note === thread.reason

    return `${stamp(event.at)}  ${isRepeat ? did : `${did}: ${event.note}`}`
  })

/** What a person can do to a thread from its dialog, given where it stands. */
export type ThreadMove = 'reopen' | 'park' | 'close'

/**
 * The moves, in the order the dialog lists them after "Leave it". Every
 * status gets the same ones in the same places, so a number always means the
 * same thing; the move a thread is already at changes nothing. Waiting is
 * the agent's to set, since it needs saying who or what is waited on.
 */
export const movesFor = (_status: ThreadStatus): readonly ThreadMove[] => [
  'close',
  'park',
  'reopen',
]

/** Where a move leaves a thread. */
const MOVE_STATUS: Record<ThreadMove, ThreadStatus> = {
  close: 'closed',
  park: 'parked',
  reopen: 'open',
}

export const MOVE_LABEL: Record<ThreadMove, string> = {
  reopen: 'Reopen',
  park: 'Park',
  close: 'Close',
}

/**
 * The dialog's first option, so the one Enter picks: change nothing. A
 * dialog answered by accident then does no harm.
 */
export const LEAVE_LABEL = 'Leave it'

/**
 * The chip the dialog draws above the question. It is cut at 12 characters
 * (found by trial), too few for a handle with its status, so it names the
 * kind of thing and the body's first line carries the handle.
 */
export const ASK_CHIP = 'Open Thread'

/**
 * What `/ot OT7`'s dialog asks. The dialog draws it as plain text in one
 * weight (Markdown and terminal codes show as written, found by trial), so
 * the shape is all in the lines and labels.
 */
export const askOf = (thread: Thread, isSent = false): string =>
  [
    `${handle(thread.n)} (${thread.status})`,
    '',
    thread.text,
    ...(thread.reason === undefined ? [] : ['', `Reason: ${thread.reason}`]),
    ...(thread.context === undefined ? [] : ['', `Context: ${thread.context}`]),
    '',
    isSent
      ? 'Choose a move, or type an answer to send.'
      : 'Choose a move, or type an answer to put in your prompt.',
  ].join('\n')

/**
 * The register change a dialog answer makes, as the tool would be asked for
 * it, or none: an option's label is its move, and leaving it or typing an
 * answer changes nothing in the register.
 */
export const opFor = (thread: Thread, answer: string): Op | undefined => {
  const move = movesFor(thread.status).find(one => MOVE_LABEL[one] === answer)

  if (move === undefined || MOVE_STATUS[move] === thread.status) return undefined
  if (move === 'reopen') return { action: 'reopen', handle: thread.n }

  return {
    action: move,
    handle: thread.n,
    reason: `${move === 'close' ? 'Closed' : 'Parked'} by the user from the thread dialog.`,
  }
}

/**
 * What the person typed under the dialog's Other, or nothing when they chose
 * an option. It is their answer to the thread, for the model, as
 * `OT7: <answer>`: put in the prompt for them to send, or sent for them.
 */
export const typedFor = (thread: Thread, answer: string): string | undefined => {
  const typed = answer.trim()
  const isLabel =
    answer === LEAVE_LABEL ||
    movesFor(thread.status).some(move => MOVE_LABEL[move] === answer)

  return isLabel || typed === '' ? undefined : typed
}

/** The draft with a typed answer on the thread's own `OT7: ` line. */
export const answered = (
  draft: string,
  n: number,
  typed: string,
): { text: string; cursor: number } => {
  const line = answerLine(draft, n)
  const before = line.text.slice(0, line.cursor)
  const lead = before.endsWith(': ') || before.endsWith(' ') ? '' : ' '
  const text = `${before}${lead}${typed}${line.text.slice(line.cursor)}`

  return { text, cursor: before.length + lead.length + typed.length }
}

/**
 * One thread as `/ot OT7` prints it for a person: a line saying which thread
 * and where it stands, its text, then its context and history under labels.
 * The transcript draws a command's output as Markdown, so the handle and the
 * labels are bold and the history is a list.
 */
export const card = (
  thread: Thread,
  isTerminal = false,
  glyphs: Record<ThreadStatus, string> = STATUS_GLYPH,
): string => {
  // Markdown has no dim, so the history is dimmed with the terminal's own
  // code, and only where a terminal is the one drawing it.
  const dim = (text: string): string =>
    isTerminal ? `\u001b[2m${text}\u001b[22m` : text
  const standing =
    thread.reason === undefined
      ? `*${thread.status}*`
      : `*${thread.status}:* ${thread.reason}`
  const events = historyOf(thread).map(line => `- ${dim(line)}`)

  // Everything under the first line is a block quote, which the transcript
  // draws with a bar down its left edge on every line, wrapped ones too. So
  // a record reads as one block, apart from its neighbors and from whatever
  // else is on screen.
  const body = [
    thread.text,
    ...(thread.context === undefined ? [] : ['', '**Context**', thread.context]),
    '',
    '**History**',
    ...events,
  ].map(line => (line === '' ? '>' : `> ${line}`))

  return [
    // Inline code is drawn in a theme color, the nearest a command's output
    // has to the accent the band gives a handle.
    `**\`${glyphs[thread.status]} ${handle(thread.n)}\`** · ${standing}`,
    ...body,
  ].join('\n')
}

/** The session a rendered register names, to find it again after the id changes. */
export const sessionOf = (text: string): string | undefined =>
  [...text.matchAll(/Register of session ([\w-]+)\./g)].at(-1)?.[1]

/**
 * The handles `/ot`'s arguments name: `OT7`, or several (`OT3, OT4 and OT65`
 * reads as three). A bare number is taken too. Anything else is no handle
 * list, so the words can be read as a filter instead.
 */
export const parseHandles = (args: string): number[] | undefined => {
  const words = args
    .split(/[\s,]+/)
    .filter(word => word !== '' && word.toLowerCase() !== 'and')
  const numbers = words.map(word =>
    /^(OT)?\d+$/i.test(word) ? asNumber(word) : undefined,
  )

  return words.length > 0 && numbers.every(n => n !== undefined)
    ? [...new Set(numbers)]
    : undefined
}

/**
 * The record of each named thread, or a line saying there is none. It starts
 * on a line of its own: the transcript puts the plugin's name before the
 * first line, which would otherwise push a record's first line out of step
 * with the rest.
 */
export const detailsOf = (
  registry: Registry,
  handles: readonly number[],
  isTerminal = false,
  glyphs: Record<ThreadStatus, string> = STATUS_GLYPH,
): string =>
  '\n' +
  handles
    .map(n => {
      const thread = registry.threads.find(one => one.n === n)

      return thread === undefined
        ? `${handle(n)}: no such thread. The next handle is ${handle(registry.next)}.`
        : card(thread, isTerminal, glyphs)
    })
    .join('\n\n')

/** The handles a text cites, as numbers, in order and without repeats. */
export const citedHandles = (text: string): number[] => [
  ...new Set([...text.matchAll(/\bOT(\d+)\b/g)].map(match => Number(match[1]))),
]

/**
 * What a turn did to the given threads, as the one line the plugin adds
 * after a reply that didn't mention them. The transcript draws a notice on
 * a single line, so several changes are joined, not listed.
 */
export const notice = (registry: Registry, handles: readonly number[]): string =>
  handles
    .map(n => registry.threads.find(thread => thread.n === n))
    .filter(thread => thread !== undefined)
    .map(thread =>
      thread.status === 'closed'
        ? `${handle(thread.n)} closed: ${thread.reason ?? 'resolved'}`
        : `${handle(thread.n)} ${thread.status}: ${thread.text}`,
    )
    .join(' · ')

/**
 * The statuses `/ot`'s arguments name: any of the four, `all`, or `active`
 * (all but the closed). No argument
 * is `fallback`, the configured default; a word that names no status is no
 * filter.
 */
export const parseFilter = (
  args: string,
  fallback: readonly ThreadStatus[] = ['open'],
): ThreadStatus[] | undefined => {
  const words = args.toLowerCase().split(/[\s,]+/).filter(word => word !== '')

  if (words.length === 0) {
    return [...fallback]
  }

  if (words.includes('all')) {
    return [...STATUSES]
  }

  // Everything not yet closed.
  // `some` is the older name for `active`.
  if (words.includes('active') || words.includes('some')) {
    return STATUSES.filter(status => status !== 'closed')
  }

  const statuses = words.map(asStatus)

  return statuses.every(status => status !== undefined)
    ? STATUSES.filter(status => statuses.includes(status))
    : undefined
}

/** The threads in the given statuses, as `/ot` prints them where no band can. */
export const listing = (
  registry: Registry,
  now: number,
  statuses: readonly ThreadStatus[],
): string => {
  const titles = { open: 'Open', waiting: 'Waiting', parked: 'Parked', closed: 'Closed' }
  const body = statuses
    .map(status => [titles[status], byStatus(registry, status)] as const)
    .filter(([, threads]) => threads.length > 0)
    .map(([title, threads]) =>
      [`**${title}**`, ...threads.map(thread => row(thread, now))].join('\n'),
    )

  return body.length > 0 ? body.join('\n\n') : `No ${statuses.join(', ')} threads.`
}

/**
 * A register as stored, brought to the shape this version reads: a status
 * name that has since changed is mapped to its new one.
 */
export const normalized = (registry: Registry): Registry => ({
  ...registry,
  threads: registry.threads.map(stored => {
    // A register written before 2026-12-02 calls the field `state`.
    const { state, ...thread } = stored as Thread & { state?: unknown }

    return { ...thread, status: asStatus(thread.status ?? state) ?? 'open' }
  }),
})

/** The width of the widest handle among threads, so a column fits them all. */
export const handleWidth = (threads: readonly Thread[]): number =>
  threads.reduce((most, thread) => Math.max(most, handle(thread.n).length), 0)

/**
 * A run of a thread's text as the band draws it: its words, and how they
 * are set. A run with an `href` is a link.
 */
export type Segment = {
  text: string
  href?: string
  bold?: true
  italic?: true
  strike?: true
  code?: true
}

/**
 * A URL as a `Link` will take it, or nothing. The engine refuses the whole
 * tree a bad `href` is in, which would blank the band, so anything it
 * wouldn't take is drawn as plain text instead: only `https:` (or
 * `http://localhost`), printable ASCII, no user part, at most 2048 long.
 */
const linkable = (raw: string): string | undefined => {
  try {
    const url = new URL(raw)
    const isWeb =
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && url.hostname === 'localhost')

    return isWeb &&
      url.username === '' &&
      url.href.length <= 2048 &&
      /^[\x21-\x7e]+$/.test(url.href) &&
      !url.href.includes('@')
      ? url.href
      : undefined
  } catch {
    return undefined
  }
}

type Style = Omit<Segment, 'text'>

// The inline Markdown a thread's one line can hold, leftmost match first:
// a code span, a link, a bare address, bold, struck-through, italic. An
// underscore or a lone star sets words only at a word's edge, so
// `snake_case_name` and `2*3*4` are left alone.
const INLINE = new RegExp(
  [
    '`([^`\\n]+)`',
    '\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)',
    '(https?:\\/\\/[^\\s<>()\\]]+)',
    '\\*\\*(?=\\S)(.+?)(?<=\\S)\\*\\*',
    '(?<![A-Za-z0-9_])__(?=\\S)(.+?)(?<=\\S)__(?![A-Za-z0-9_])',
    '~~(?=\\S)(.+?)(?<=\\S)~~',
    '(?<![A-Za-z0-9*])\\*(?=\\S)([^*\\n]+?)(?<=\\S)\\*(?![A-Za-z0-9*])',
    '(?<![A-Za-z0-9_])_(?=\\S)([^_\\n]+?)(?<=\\S)_(?![A-Za-z0-9_])',
  ].join('|'),
  'g',
)

const runsOf = (text: string, style: Style): Segment[] => {
  const runs: Segment[] = []
  const plain = (words: string): void => {
    if (words !== '') runs.push({ text: words, ...style })
  }
  let at = 0

  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0
    const [whole, code, label, target, bare, starred, underlined, struck, slanted, leaned] =
      match

    plain(text.slice(at, start))

    if (code !== undefined) {
      runs.push({ text: code, ...style, code: true })
    } else if (label !== undefined) {
      const href = linkable(target!)

      // A link the engine wouldn't take stays as it was written.
      if (href === undefined) plain(whole)
      else runs.push(...runsOf(label, { ...style, href }))
    } else if (bare !== undefined) {
      // Punctuation closing the sentence is not part of the address.
      const url = bare.replace(/[.,;:!?'"]+$/, '')
      const href = linkable(url)

      if (href === undefined) plain(url)
      else runs.push({ text: url, ...style, href })
      plain(bare.slice(url.length))
    } else if (starred !== undefined || underlined !== undefined) {
      runs.push(...runsOf((starred ?? underlined)!, { ...style, bold: true }))
    } else if (struck !== undefined) {
      runs.push(...runsOf(struck, { ...style, strike: true }))
    } else {
      runs.push(...runsOf((slanted ?? leaned)!, { ...style, italic: true }))
    }

    at = start + whole.length
  }

  plain(text.slice(at))

  return runs
}

/**
 * A thread's text as runs, its inline Markdown read: `**bold**`, `*italic*`,
 * `~~struck~~`, a code span, a link `[label](url)` as its label, and a bare
 * address linking to itself. The band draws text, not Markdown, and a
 * thread is one line, so the inline marks are all there is to read.
 */
export const segments = (text: string): Segment[] => runsOf(text, {})

/**
 * A thread's line as the engine's Markdown element should be given it. A
 * thread is one line of running text, so an opening that Markdown would
 * read as a heading, a quote, or a list item is escaped to stay the text it
 * is.
 */
export const markdownLine = (text: string): string =>
  text
    .trim()
    .replace(/^(#{1,6}(?=\s|$)|>|[-+*](?=\s))/, '\\$1')
    .replace(/^(\d+)([.)])(?=\s)/, '$1\\$2')

/** A thread's text as the band shows it, its Markdown marks left out. */
export const shown = (text: string): string =>
  segments(text)
    .map(run => run.text)
    .join('')

/** A text cut to a width, its end marked when anything was left out. */
export const fitted = (text: string, columns: number): string =>
  text.length <= columns ? text : `${text.slice(0, Math.max(1, columns - 1))}…`

/**
 * What the rows leave out, as one line: `+ 3 parked, 9 closed`. A status the
 * filter lists is never named: its threads are the rows. If some of those
 * rows didn't fit, they are counted together as `more`. Empty when nothing
 * is left out.
 */
export const hiddenCounts = (
  registry: Registry,
  shown: readonly Thread[],
  filter: readonly ThreadStatus[],
): string => {
  const listed = filter.reduce(
    (count, status) => count + byStatus(registry, status).length,
    0,
  )
  const overflow = listed - shown.length
  const counts = [
    overflow > 0 ? `${overflow} more` : '',
    ...STATUSES.filter(status => !filter.includes(status)).map(status => {
      const count = byStatus(registry, status).length

      return count > 0 ? `${count} ${status}` : ''
    }),
  ].filter(count => count !== '')

  return counts.length === 0 ? '' : `+ ${counts.join(', ')}`
}

/**
 * How many lines a text takes when wrapped at word breaks to a width. It is
 * an estimate of what the terminal will draw, close enough to budget rows.
 */
export const wrappedLines = (text: string, columns: number): number => {
  const width = Math.max(1, columns)
  let lines = 1
  let used = 0

  for (const word of text.split(/\s+/).filter(part => part !== '')) {
    // A word longer than the row is broken across rows of its own.
    const length = word.length
    const needed = used === 0 ? length : used + 1 + length

    if (needed <= width) {
      used = needed
    } else {
      lines += used === 0 ? 0 : 1
      lines += Math.ceil(length / width) - 1
      used = length % width || width
    }
  }

  return lines
}

/**
 * The threads that fit a budget of lines, from the top, given how many lines
 * each takes. A budget of 0 is no limit. The first thread always shows, so a
 * small budget never empties the band.
 */
export const withinLines = (
  threads: readonly Thread[],
  linesOf: (thread: Thread) => number,
  budget: number,
): readonly Thread[] => {
  if (budget <= 0) return threads

  let used = 0
  const kept: Thread[] = []

  for (const thread of threads) {
    used += linesOf(thread)
    if (kept.length > 0 && used > budget) break
    kept.push(thread)
  }

  return kept
}

/** How the band orders its rows: grouped by status, or by handle number. */
export type Sort = 'status' | 'id'

/**
 * `/ot`'s arguments with any `--sort` flag taken out: `--sort=id` or `--sort
 * id`. The rest is left for the filter words. With no flag the sort is
 * `fallback`, the configured default. An unknown sort is `undefined`,
 * so the command can say so instead of guessing.
 */
export const parseSort = (
  args: string,
  fallback: Sort = 'status',
): { rest: string; sort: Sort | undefined } => {
  const match = /(?:^|\s)--sort(?:=|\s+)(\S+)/i.exec(args)

  if (match === null) {
    return { rest: args, sort: fallback }
  }

  const word = match[1]?.toLowerCase()
  const rest = args.replace(match[0], ' ').trim()

  return {
    rest,
    sort: word === 'id' ? 'id' : word === 'status' ? 'status' : undefined,
  }
}

/**
 * The listed threads in the order the band draws them. Grouped by status, the
 * closed ones read newest first, since the recent ones are the ones looked
 * for; sorted by id, every thread is in handle order whatever its status.
 */
export const ordered = (listed: readonly Thread[], sort: Sort): Thread[] =>
  sort === 'id'
    ? [...listed].sort((a, b) => a.n - b.n)
    : [
        ...listed.filter(thread => thread.status !== 'closed'),
        ...listed.filter(thread => thread.status === 'closed').reverse(),
      ]

/**
 * What to write into the prompt for a pressed handle. A handle pressed right
 * after another joins it with a comma, so pressing three in a row reads
 * `OT7, OT9, OT13`; after anything else, typed text included, it is written
 * bare. A handle already in the comma group it would join writes nothing, so
 * a group never repeats one; the same handle elsewhere in the message is
 * left alone. "Right after" is read off the draft: the text before the cursor
 * ends in a handle, whoever put it there.
 */
export const citation = (before: string, n: number): string => {
  const group = /(?:\bOT\d+,\s*)*\bOT\d+$/.exec(before)?.[0]

  if (group === undefined) {
    return handle(n)
  }

  return citedHandles(group).includes(n) ? '' : `, ${handle(n)}`
}

/** What `/ot` can be told to do to threads by name. */
export type Verb = 'close' | 'park' | 'reopen' | 'show'

/**
 * `/ot`'s arguments when they lead with a verb: `close 9 done in abc`,
 * `park OT9, OT13`, `reopen 9`, `show 9 and 12`. The handles come first,
 * and whatever follows them is the reason. No verb leading: undefined.
 */
/**
 * The handles a run of words leads with, and whatever follows them:
 * `9, OT13 and 15 go ahead` is 9, 13, 15 and "go ahead". An "and" counts
 * only between two handles, and a colon ends the handles, so words that
 * start with a number can follow one: `9: 3 tries were enough`.
 */
export const leadingHandles = (
  text: string,
): { handles: number[]; rest: string } => {
  const words = text.split(/\s+/).filter(word => word !== '')
  const handlesOf = (word: string): number[] | undefined => {
    const parts = word.replace(/:$/, '').split(',').filter(part => part !== '')
    const numbers = parts.map(part =>
      /^(OT)?\d+$/i.test(part) ? asNumber(part) : undefined,
    )

    return parts.length === 0 || numbers.some(n => n === undefined)
      ? undefined
      : (numbers as number[])
  }
  const handles: number[] = []
  let at = 0

  for (; at < words.length; at += 1) {
    const word = words[at]!
    const next = words[at + 1]

    if (
      word.toLowerCase() === 'and' &&
      handles.length > 0 &&
      next !== undefined &&
      handlesOf(next) !== undefined
    ) {
      continue
    }

    const found = handlesOf(word)

    if (found === undefined) break

    handles.push(...found)

    if (word.endsWith(':')) {
      at += 1
      break
    }
  }

  return {
    handles: [...new Set(handles)],
    rest: words.slice(at).join(' ').replace(/^[-–—:]\s*/, '').trim(),
  }
}

export const parseVerb = (
  args: string,
): { verb: Verb; handles: number[]; reason?: string } | undefined => {
  const match = /^(close|park|reopen|show)(?:\s+([\s\S]*))?$/i.exec(args.trim())

  if (match === null) return undefined

  const { handles, rest } = leadingHandles(match[2] ?? '')

  return {
    verb: match[1]!.toLowerCase() as Verb,
    handles,
    ...(rest === '' ? {} : { reason: rest }),
  }
}

/**
 * `/ot`'s arguments when they are an answer to threads: handles, then what
 * the person has to say about them, `9, 13 go ahead`. Handles alone ask
 * about the threads instead, and anything not led by a handle is no answer.
 */
export const parseAnswer = (
  args: string,
): { handles: number[]; message: string } | undefined => {
  const { handles, rest } = leadingHandles(args)

  return handles.length === 0 || rest === ''
    ? undefined
    : { handles, message: rest }
}

/**
 * What a verb does to the register, and the line that says so: one op per
 * thread it changes, and a line for each thread it changed, found already
 * there, or didn't find.
 */
export const verbOps = (
  registry: Registry,
  verb: Exclude<Verb, 'show'>,
  handles: readonly number[],
  reason: string | undefined,
): { ops: Op[]; lines: string[] } => {
  const target = MOVE_STATUS[verb]
  const done = { close: 'Closed', park: 'Parked', reopen: 'Reopened' }[verb]
  const ops: Op[] = []
  const lines: string[] = []

  for (const n of handles) {
    const thread = registry.threads.find(one => one.n === n)

    if (thread === undefined) {
      lines.push(`${handle(n)}: no such thread.`)
    } else if (thread.status === target) {
      lines.push(`${handle(n)} is already ${target}.`)
    } else if (verb === 'reopen') {
      ops.push({ action: 'reopen', handle: n })
      lines.push(`${done} ${handle(n)}.`)
    } else {
      ops.push({
        action: verb,
        handle: n,
        reason: reason ?? `${done} by the user with /ot ${verb}.`,
      })
      lines.push(
        reason === undefined ? `${done} ${handle(n)}.` : `${done} ${handle(n)}: ${reason}`,
      )
    }
  }

  return { ops, lines }
}

/**
 * The draft after a handle is pressed in command mode: `/ot OT7`, and each
 * further press adds a handle, `/ot OT7, OT9`, none twice. A draft holding
 * anything else is the person's own writing, which a slash command can't
 * share a prompt with: no draft comes back, and it is left as it is.
 */
export const commandDraft = (
  draft: string,
  n: number,
): { text: string; cursor: number } | undefined => {
  const typed = draft.trim()
  const rest = /^\/ot(\s|$)/i.test(typed) ? typed.slice(3).trim() : undefined
  const named =
    typed === '' || rest === '' ? [] : rest === undefined ? undefined : parseHandles(rest)

  if (named === undefined) return undefined

  const text = `/ot ${[...new Set([...named, n])].map(handle).join(', ')}`

  return { text, cursor: text.length }
}

/**
 * The draft after a handle is pressed in answer mode: a line `OT7: ` of its
 * own at the end, with the caret after it, ready for the answer. Each press
 * adds another such line. A handle that already has a line gets no second
 * one; the caret goes to the end of the line it has.
 */
export const answerLine = (
  draft: string,
  n: number,
): { text: string; cursor: number } => {
  const prefix = `${handle(n)}: `
  const lines = draft.split('\n')
  const at = lines.findIndex(line => line.startsWith(prefix.trimEnd()))

  if (at !== -1) {
    return { text: draft, cursor: lines.slice(0, at + 1).join('\n').length }
  }

  const text =
    draft === '' || draft.endsWith('\n')
      ? `${draft}${prefix}`
      : `${draft}\n${prefix}`

  return { text, cursor: text.length }
}
