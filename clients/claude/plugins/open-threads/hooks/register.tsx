import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Registry, Thread, ThreadState } from '../types'
import { convention } from './convention'
import {
  applyOps,
  block,
  byState,
  citedHandles,
  detail,
  detailsOf,
  fitted,
  emptyRegistry,
  handleWidth,
  handle,
  listing,
  liveCount,
  normalized,
  parseFilter,
  parseHandles,
  registerForModel,
  sessionOf,
} from './lib'
import type { Op } from './lib'

const PLUGIN = 'open-threads'
const TOOL = 'mcp__open-threads__threads'
const COMMAND = 'ot'
const KEEP_DAYS = 90

// Change the tag when a thread's fields or state names change: it declines what an earlier
// version left in the session's state, which outlives a reload.
const held = atom({ plugin: 'open-threads', key: 'registry' } as const, null, {
  shape: 'registry-2',
})

// Which states the band lists. `/ot <states>` sets it; bare `/ot` puts it
// back to the open threads alone.
const DEFAULT_FILTER: readonly ThreadState[] = ['open']
const shownStates = atom(
  { plugin: 'open-threads', key: 'filter' } as const,
  DEFAULT_FILTER,
)

type Dollar = EngineInterface

const storeKey = (sessionId: string): string => `registry:${sessionId}`

const isRegistry = (value: unknown): value is Registry =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as Registry).threads) &&
  typeof (value as Registry).next === 'number'

const BAND_ROWS = 8
// Rows sit two columns in from the summary line, and read as the reply
// block's bullets do: the handle, an em dash, the text.
const ROW_INDENT = 2
const ROW_DASH = ' — '
// A theme key, so the handles follow the person's theme.
const HANDLE_COLOR = 'suggestion'
// The pane this plugin opened until 2026-12-01; closed where one is left.
const OLD_PANE = 'open-threads'

// A pressed row prints its thread to the transcript, as `/ot OT<n>` does.
// It can't go through the command: a plugin's own hooks don't hear a
// command the plugin itself runs, so `/ot` run from here goes unanswered.
const showDetail = async ($: Dollar, n: number): Promise<void> => {
  const registry = await load($)

  $.ui.log(detailsOf(registry, [n]))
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
  // Whether the person has the band collapsed, as its last drawing saw it.
  let isBandCollapsed = false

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
      description:
        'Choose which threads the band lists, or print threads by handle',
      argumentHint: '[OT<n>... | open | waiting | parked | closed | all]',
    })
    await load($)
    await sweep($)
    void $.ui.close({ id: OLD_PANE }).catch(() => undefined)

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
    const handles = parseHandles(args)

    if (handles !== undefined) {
      return { text: detailsOf(registry, handles), isTextDisplayOnly: true }
    }

    const filter = parseFilter(args)

    if (filter === undefined) {
      return {
        text: `/ot takes thread handles such as OT7, or any of: open, waiting, parked, closed, all. Not "${args}".`,
        isTextDisplayOnly: true,
      }
    }

    await update($, shownStates, () => filter)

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
    const registry = await read($, held)
    const filter = await read($, shownStates)
    const listed =
      registry === null ? [] : filter.flatMap(state => byState(registry, state))

    // Nothing to list and nothing live: the band gives its rows back.
    if (
      registry === null ||
      e.props.hasSurvey ||
      (listed.length === 0 && liveCount(registry) === 0)
    ) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const parts = [
      [byState(registry, 'open').length, 'open'],
      [byState(registry, 'waiting').length, 'waiting'],
      [byState(registry, 'parked').length, 'parked'],
    ] as const
    const summary = parts
      .filter(([count]) => count > 0)
      .map(([count, label]) => `${count} ${label}`)
      .join(' · ')
    const isDefault = filter.length === 1 && filter[0] === 'open'

    // One row per listed thread, cut to the band's width; what doesn't fit is
    // counted. Closed threads read newest first, since the recent ones are the
    // ones looked for. A band taller than its slot is the engine's to scroll.
    const ordered = [
      ...listed.filter(thread => thread.state !== 'closed'),
      ...listed.filter(thread => thread.state === 'closed').reverse(),
    ]
    const rows = ordered.slice(0, BAND_ROWS)
    const hidden = ordered.length - rows.length
    const gutter = handleWidth(rows)
    const room = e.props.bodyColumns - ROW_INDENT - gutter - ROW_DASH.length
    const indent = ' '.repeat(ROW_INDENT)

    // A rule across the top sets the band apart from the transcript's last
    // line, as the `---` did above the reply block. A Box border has no
    // top-only form, so the rule is a row of its own.
    return (
      <Box flexDirection="column">
        <Text dimColor>{'─'.repeat(Math.max(1, e.props.bodyColumns))}</Text>
        <Text dimColor>
          Open Threads: {summary === '' ? 'none open' : summary}
          {isDefault ? '' : ` · showing ${filter.join(', ')}`} · /ot
          {hidden > 0 ? ` (${hidden} more)` : ''}
        </Text>
        {rows.map(thread => {
          const isOpen = thread.state === 'open'
          const text = isOpen ? thread.text : `${thread.state}: ${thread.text}`

          return (
            <Button
              key={`band-${thread.n}`}
              plain
              dimColor={!isOpen}
              onPress={() => showDetail($, thread.n)}
            >
              {indent}
              <Text color={isOpen ? HANDLE_COLOR : undefined} dimColor={!isOpen}>
                {handle(thread.n).padEnd(gutter)}
              </Text>
              <Text dimColor={!isOpen}>
                {ROW_DASH}
                {fitted(text, room)}
              </Text>
            </Button>
          )
        })}
      </Box>
    )
  })
}
