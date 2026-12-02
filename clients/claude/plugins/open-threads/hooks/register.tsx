import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Registry, Thread } from '../types'
import { convention } from './convention'
import {
  applyOps,
  asNumber,
  block,
  byState,
  citedHandles,
  detail,
  fitted,
  handleWidth,
  emptyRegistry,
  handle,
  listing,
  liveCount,
  normalized,
  paneRow,
  rowText,
  registerForModel,
  sessionOf,
} from './lib'
import type { Op } from './lib'

const PLUGIN = 'open-threads'
const TOOL = 'mcp__open-threads__threads'
const PANE = 'open-threads'
const COMMAND = 'ot'
const KEEP_DAYS = 90

// Change the tag when a thread's fields or state names change: it declines what an earlier
// version left in the session's state, which outlives a reload.
const held = atom({ plugin: 'open-threads', key: 'registry' } as const, null, {
  shape: 'registry-2',
})

const view = atom({ plugin: 'open-threads', key: 'view' } as const, {
  isPaneOpen: false,
  withClosed: false,
})

type Dollar = EngineInterface

const storeKey = (sessionId: string): string => `registry:${sessionId}`

const isRegistry = (value: unknown): value is Registry =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Registry).threads) &&
  typeof (value as Registry).next === 'number'

const BAND_OPEN = 5
const BAND_ROWS = 8
// Rows sit one column in from their heading or summary line.
const ROW_INDENT = 1
// A theme key, so the handles follow the person's theme.
const HANDLE_COLOR = 'suggestion'
const PANE_MIN_COLUMNS = 32
const PANE_MAX_COLUMNS = 64

// The pane opens only when asked for, with `/ot`: the band above the prompt
// is the standing view. It asks for a width that fits its longest row, which
// the dock grants within its own bounds unless the person has sized it.
// A surface that can't place it, or a host with no panes at all, must not
// fail the hook that asked.
const showPane = async (
  $: Dollar,
  registry: Registry,
  withClosed: boolean,
): Promise<boolean> => {
  const longest = registry.threads
    .filter(thread => withClosed || thread.state !== 'closed')
    .reduce((most, thread) => Math.max(most, paneRow(thread).length), 0)
  const columns = Math.min(
    PANE_MAX_COLUMNS,
    Math.max(PANE_MIN_COLUMNS, longest),
  )
  const isPlaced = await $.ui
    .open({ id: PANE, title: 'Open Threads', columns })
    .then(opened => opened.isPlaced)
    .catch(() => false)
  await update($, view, () => ({ isPaneOpen: isPlaced, withClosed }))

  return isPlaced
}

// A pressed row prints its thread, as typing `/ot <n>` would. The command is
// queued until the session is idle; one that can't be queued is let go.
const showDetail = ($: Dollar, n: number): void => {
  void $.command
    .run({ command: COMMAND, args: String(n) })
    .catch(() => undefined)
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
              'open: a new thread, the tool assigns its handle. update: reword the same ask, or add context. close: resolved or dropped, with a reason. park: the user deferred it. wait: it depends on someone else, the reason says who or what. reopen: back to open, from any other state. import: bring in a thread that already has a handle from before the register existed. list: change nothing and read the register back.',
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
          state: {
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

export const register: Register = on => {
  // The handles the register changed during the main turn now running, for
  // the end-of-turn check. A reload mid-turn loses them, and the check with
  // them: the worst case is a turn whose changes show in the pane alone.
  let touched = new Set<number>()

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'threads',
      description:
        'Change the Open Threads register: open, update, close, park, wait, reopen, or import threads. The register assigns each OT handle and is the only record of them. Batch a turn’s changes into one call.',
      inputSchema,
      isDeferred: false,
    })
    await $.command.register({
      name: COMMAND,
      description: 'Show the Open Threads register, or one thread',
      argumentHint: '[<n> | all]',
    })
    await load($)
    await sweep($)

    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)

    // A subagent's prompt offers no register tool, and gets no convention.
    if (!e.tools.includes(TOOL)) {
      return composed
    }

    return {
      sections: [
        ...composed.sections,
        { id: `${PLUGIN}:convention`, text: convention(TOOL), scope: 'session' },
      ],
    }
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
      .filter((thread): thread is Thread => thread?.state === 'closed')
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

    return { ...done, text: block(await load($), missing) }
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const registry = await load($)
    const now = await $.clock.now()
    const args = e.args.trim()
    const n = asNumber(args)

    if (n !== undefined) {
      const thread = registry.threads.find(one => one.n === n)

      return {
        text:
          thread === undefined
            ? `${handle(n)}: no such thread. The next handle is ${handle(registry.next)}.`
            : detail(thread),
        isTextDisplayOnly: true,
      }
    }

    // The pane shows the list, so the transcript repeats it only where no
    // pane could be placed: a narrow terminal, or a surface without panes.
    const withClosed = args === 'all'

    if (await showPane($, registry, withClosed)) {
      return {}
    }

    return {
      text: listing(registry, now, withClosed),
      isTextDisplayOnly: true,
    }
  })

  on('ui.close', { id: PANE }, async ($, e, next) => {
    await update($, view, shown => ({ ...shown, isPaneOpen: false }))

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const registry = await read($, held)
    const { withClosed } = await read($, view)
    const groups = [
      ['Open', registry === null ? [] : byState(registry, 'open')],
      ['Waiting', registry === null ? [] : byState(registry, 'waiting')],
      ['Parked', registry === null ? [] : byState(registry, 'parked')],
      [
        'Closed',
        registry === null || !withClosed ? [] : byState(registry, 'closed'),
      ],
    ] as const
    const shown = groups.filter(([, threads]) => threads.length > 0)
    const gutter = handleWidth(shown.flatMap(([, threads]) => threads)) + 1

    // Two columns, so text that wraps lines up under the text and the
    // handles stay in a gutter of their own. The handle is the button: a
    // press prints that thread's detail.
    return (
      <Box flexDirection="column">
        {shown.length === 0 && <Text dimColor>No open threads.</Text>}
        {shown.map(([title, threads]) => (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold>{title}</Text>
            {threads.map(thread => (
              <Box flexDirection="row" paddingLeft={ROW_INDENT}>
                <Box width={gutter} flexShrink={0}>
                  <Button
                    key={`pane-${thread.n}`}
                    plain
                    onPress={() => showDetail($, thread.n)}
                  >
                    <Text
                      color={title === 'Open' ? HANDLE_COLOR : undefined}
                      dimColor={title !== 'Open'}
                    >
                      {handle(thread.n)}
                    </Text>
                  </Button>
                </Box>
                <Box flexGrow={1} flexShrink={1}>
                  <Text dimColor={title !== 'Open'} wrap="wrap">
                    {rowText(thread)}
                  </Text>
                </Box>
              </Box>
            ))}
          </Box>
        ))}
        <Text dimColor>
          /ot {'<n>'} for one thread, {withClosed ? '/ot' : '/ot all'} to{' '}
          {withClosed ? 'hide' : 'show'} closed
        </Text>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const registry = await read($, held)

    if (registry === null || liveCount(registry) === 0 || e.props.hasSurvey) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const open = byState(registry, 'open')
    const waiting = byState(registry, 'waiting')
    const parked = byState(registry, 'parked')
    const parts = [
      [open.length, 'open'],
      [waiting.length, 'waiting'],
      [parked.length, 'parked'],
    ] as const
    const summary = parts
      .filter(([count]) => count > 0)
      .map(([count, label]) => `${count} ${label}`)
      .join(' · ')

    // The band is the standing view, so it lists the threads whether or not
    // the pane is open: the open ones first, then the waiting and parked ones
    // dim, one row each and cut to the band's width. What doesn't fit is
    // counted. A band taller than its slot is the engine's to scroll.
    const listed = open.slice(0, BAND_OPEN)
    const quiet = [...waiting, ...parked].slice(0, BAND_ROWS - listed.length)
    const hidden = liveCount(registry) - listed.length - quiet.length
    const gutter = handleWidth([...listed, ...quiet])
    const room = e.props.bodyColumns - ROW_INDENT - gutter - 1
    const indent = ' '.repeat(ROW_INDENT)

    return (
      <Box flexDirection="column">
        <Text dimColor>
          Open Threads: {summary} · /ot
          {hidden > 0 ? ` (${hidden} more)` : ''}
        </Text>
        {listed.map(thread => (
          <Button
            key={`band-${thread.n}`}
            plain
            onPress={() => showDetail($, thread.n)}
          >
            {indent}
            <Text color={HANDLE_COLOR}>
              {handle(thread.n).padEnd(gutter)}
            </Text>{' '}
            <Text>{fitted(thread.text, room)}</Text>
          </Button>
        ))}
        {quiet.map(thread => (
          <Button
            key={`band-${thread.n}`}
            plain
            dimColor
            onPress={() => showDetail($, thread.n)}
          >
            {indent}
            <Text dimColor>{handle(thread.n).padEnd(gutter)}</Text>{' '}
            <Text dimColor>
              {fitted(`${thread.state}: ${thread.text}`, room)}
            </Text>
          </Button>
        ))}
      </Box>
    )
  })
}
