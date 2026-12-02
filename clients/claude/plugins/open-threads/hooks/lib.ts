// The register's rules, free of the engine: every function here is pure, so
// the tests exercise numbering and state changes without a session.

import type { Registry, Thread, ThreadState } from '../types'

export type Op = {
  action?: unknown
  handle?: unknown
  text?: unknown
  context?: unknown
  reason?: unknown
  state?: unknown
}

export type Applied = {
  registry: Registry
  /** One line per op, for the model. */
  lines: string[]
  /** Handles this batch touched, for the end-of-turn check. */
  touched: number[]
}

const STATES: readonly ThreadState[] = ['open', 'waiting', 'parked', 'closed']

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
export const asState = (value: unknown): ThreadState | undefined =>
  value === 'needs-you' ? 'open' : STATES.find(state => state === value)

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
    state: ThreadState,
    action: string,
    reason: string | undefined,
  ): void => {
    thread.state = state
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

      const state = asState(op.state) ?? 'open'

      if (state === 'closed') {
        lines.push('open: a thread cannot be opened closed.')
        continue
      }

      const n = next
      next += 1
      threads.push({
        n,
        text: oneLine(text),
        context,
        state,
        reason,
        openedAt: now,
        updatedAt: now,
        history: [{ at: now, action: 'open', note: oneLine(text) }],
      })
      touched.add(n)
      lines.push(`Opened ${handle(n)} (${state}).`)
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

      const state = asState(op.state) ?? 'open'
      threads.push({
        n,
        text: oneLine(text),
        context,
        state,
        reason,
        openedAt: now,
        updatedAt: now,
        history: [{ at: now, action: 'import', note: oneLine(text) }],
      })
      next = Math.max(next, n + 1)

      // A thread imported already closed is history, not a change to report.
      if (state !== 'closed') {
        touched.add(n)
      }

      lines.push(`Imported ${handle(n)} (${state}).`)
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

export const byState = (registry: Registry, state: ThreadState): Thread[] =>
  registry.threads
    .filter(thread => thread.state === state)
    .sort((a, b) => a.n - b.n)

/** Threads not yet closed, whatever their state. */
export const liveCount = (registry: Registry): number =>
  registry.threads.filter(thread => thread.state !== 'closed').length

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
    ['Open (needs the user)', byState(registry, 'open')],
    ['Waiting on someone else', byState(registry, 'waiting')],
    ['Parked', byState(registry, 'parked')],
  ] as const
  const body = sections
    .filter(([, threads]) => threads.length > 0)
    .map(([title, threads]) =>
      [`${title}:`, ...threads.map(thread => row(thread, now))].join('\n'),
    )
  const closed = byState(registry, 'closed').map(thread => handle(thread.n))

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
    `State: ${thread.state}${thread.reason === undefined ? '' : ` (${thread.reason})`}`,
    thread.context === undefined ? '' : `Context: ${thread.context}`,
    'History:',
    ...thread.history.map(
      event =>
        `- ${when(event.at)} ${event.action}${event.note === undefined ? '' : `: ${event.note}`}`,
    ),
  ]
    .filter(line => line !== '')
    .join('\n')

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

/** The record of each named thread, or a line saying there is none. */
export const detailsOf = (
  registry: Registry,
  handles: readonly number[],
): string =>
  handles
    .map(n => {
      const thread = registry.threads.find(one => one.n === n)

      return thread === undefined
        ? `${handle(n)}: no such thread. The next handle is ${handle(registry.next)}.`
        : detail(thread)
    })
    .join('\n\n')

/** The handles a text cites, as numbers, in order and without repeats. */
export const citedHandles = (text: string): number[] => [
  ...new Set([...text.matchAll(/\bOT(\d+)\b/g)].map(match => Number(match[1]))),
]

/** The in-reply block for the given handles, in the format replies use. */
export const block = (registry: Registry, handles: readonly number[]): string => {
  const rows = handles
    .map(n => registry.threads.find(thread => thread.n === n))
    .filter(thread => thread !== undefined)
    .map(thread =>
      thread.state === 'closed'
        ? `- \`${handle(thread.n)}\` — Closed: ${thread.reason ?? 'resolved'}`
        : thread.state === 'open'
          ? `- \`${handle(thread.n)}\` — ${thread.text}`
          : `- \`${handle(thread.n)}\` — ${thread.state === 'waiting' ? 'Waiting' : 'Parked'}: ${thread.text}`,
    )

  return rows.length === 0 ? '' : ['---', '', '**Open Threads**', '', ...rows].join('\n')
}

/**
 * The states `/ot`'s arguments name: any of the four, `all`, or `some`
 * (all but the closed). No argument
 * is `fallback`, the configured default; a word that names no state is no
 * filter.
 */
export const parseFilter = (
  args: string,
  fallback: readonly ThreadState[] = ['open'],
): ThreadState[] | undefined => {
  const words = args.toLowerCase().split(/[\s,]+/).filter(word => word !== '')

  if (words.length === 0) {
    return [...fallback]
  }

  if (words.includes('all')) {
    return [...STATES]
  }

  // Everything not yet closed.
  if (words.includes('some')) {
    return STATES.filter(state => state !== 'closed')
  }

  const states = words.map(asState)

  return states.every(state => state !== undefined)
    ? STATES.filter(state => states.includes(state))
    : undefined
}

/** The threads in the given states, as `/ot` prints them where no band can. */
export const listing = (
  registry: Registry,
  now: number,
  states: readonly ThreadState[],
): string => {
  const titles = { open: 'Open', waiting: 'Waiting', parked: 'Parked', closed: 'Closed' }
  const body = states
    .map(state => [titles[state], byState(registry, state)] as const)
    .filter(([, threads]) => threads.length > 0)
    .map(([title, threads]) =>
      [`**${title}**`, ...threads.map(thread => row(thread, now))].join('\n'),
    )

  return body.length > 0 ? body.join('\n\n') : `No ${states.join(', ')} threads.`
}

/**
 * A register as stored, brought to the shape this version reads: a state
 * name that has since changed is mapped to its new one.
 */
export const normalized = (registry: Registry): Registry => ({
  ...registry,
  threads: registry.threads.map(thread => ({
    ...thread,
    state: asState(thread.state) ?? 'open',
  })),
})

/** The width of the widest handle among threads, so a column fits them all. */
export const handleWidth = (threads: readonly Thread[]): number =>
  threads.reduce((most, thread) => Math.max(most, handle(thread.n).length), 0)

/** A text cut to a width, its end marked when anything was left out. */
export const fitted = (text: string, columns: number): string =>
  text.length <= columns ? text : `${text.slice(0, Math.max(1, columns - 1))}…`

/**
 * What the rows leave out, as one line: `+ 3 parked, 9 closed`. A state the
 * filter lists is never named: its threads are the rows. If some of those
 * rows didn't fit, they are counted together as `more`. Empty when nothing
 * is left out.
 */
export const hiddenCounts = (
  registry: Registry,
  shown: readonly Thread[],
  filter: readonly ThreadState[],
): string => {
  const listed = filter.reduce(
    (count, state) => count + byState(registry, state).length,
    0,
  )
  const overflow = listed - shown.length
  const counts = [
    overflow > 0 ? `${overflow} more` : '',
    ...STATES.filter(state => !filter.includes(state)).map(state => {
      const count = byState(registry, state).length

      return count > 0 ? `${count} ${state}` : ''
    }),
  ].filter(count => count !== '')

  return counts.length === 0 ? '' : `+ ${counts.join(', ')}`
}

/** How the band orders its rows: grouped by state, or by handle number. */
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
 * The listed threads in the order the band draws them. Grouped by state, the
 * closed ones read newest first, since the recent ones are the ones looked
 * for; sorted by id, every thread is in handle order whatever its state.
 */
export const ordered = (listed: readonly Thread[], sort: Sort): Thread[] =>
  sort === 'id'
    ? [...listed].sort((a, b) => a.n - b.n)
    : [
        ...listed.filter(thread => thread.state !== 'closed'),
        ...listed.filter(thread => thread.state === 'closed').reverse(),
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
