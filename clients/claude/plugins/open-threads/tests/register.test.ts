import { expect, mock, test } from 'claude-code/testing'

import {
  answerLine,
  applyOps,
  notice,
  citation,
  citedHandles,
  emptyRegistry,
  fitted,
  card,
  commandDraft,
  markdownLine,
  parseAnswer,
  segments,
  shown,
  parseVerb,
  askOf,
  movesFor,
  answered,
  opFor,
  typedFor,
  hiddenCounts,
  withinLines,
  wrappedLines,
  normalized,
  ordered,
  parseFilter,
  parseSort,
} from '../hooks/lib'

const TOOL = 'mcp__open-threads__threads'

// Each failure named here was seen in a real session; the citation is
// `<session-id-prefix>:<transcript line>`.

test('handles are never reused after a close (adb4:7391)', () => {
  const start = emptyRegistry('s', 0)
  const opened = applyOps(
    start,
    [
      { action: 'open', text: 'Pick the encrypt endpoint.' },
      { action: 'open', text: 'Re-request the review?' },
    ],
    1,
  )
  const closed = applyOps(
    opened.registry,
    [
      { action: 'close', handle: 1, reason: 'answered' },
      { action: 'close', handle: 'OT2', reason: 'answered' },
    ],
    2,
  )
  const again = applyOps(
    closed.registry,
    [{ action: 'open', text: 'Something unrelated.' }],
    3,
  )

  expect(again.touched).toEqual([3])
  expect(again.registry.next).toBe(4)
  expect(again.registry.threads.map(thread => thread.status)).toEqual([
    'closed',
    'closed',
    'open',
  ])
})

test('a close needs a reason, and keeps its record (adb4:4640)', () => {
  const opened = applyOps(
    emptyRegistry('s', 0),
    [{ action: 'open', text: 'Rotate the Jira token.' }],
    1,
  )
  const refused = applyOps(opened.registry, [{ action: 'close', handle: 1 }], 2)

  expect(refused.lines).toEqual(['OT1: close needs a reason.'])
  expect(refused.registry.threads[0]?.status).toBe('open')

  const closed = applyOps(
    opened.registry,
    [{ action: 'close', handle: 1, reason: 'rotated by hand' }],
    3,
  )

  expect(closed.registry.threads[0]?.history.map(event => event.action)).toEqual([
    'open',
    'close',
  ])
  expect(notice(closed.registry, [1])).toContain(
    'OT1 closed: rotated by hand',
  )
})

test('waiting and parked threads leave the open set (adb4:3827)', () => {
  const opened = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'open', text: 'Reviewer has to approve the PR.' },
      { action: 'open', text: 'Session table mod.' },
    ],
    1,
  )
  const moved = applyOps(
    opened.registry,
    [
      { action: 'wait', handle: 1, reason: 'reviewer approval' },
      { action: 'park', handle: 2, reason: 'not now' },
    ],
    2,
  )

  expect(moved.registry.threads.map(thread => thread.status)).toEqual([
    'waiting',
    'parked',
  ])
})

test('an import keeps the handle and lifts the high-water mark', () => {
  const imported = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'import', handle: 46, text: 'Close the PR after the retest.' },
      { action: 'import', handle: 84, text: 'Old item.', status: 'closed' },
    ],
    1,
  )

  expect(imported.registry.next).toBe(85)
  // The closed one is history: it is not a change the turn has to report.
  expect(imported.touched).toEqual([46])
  expect(
    applyOps(imported.registry, [{ action: 'import', handle: 46, text: 'x' }], 2)
      .lines,
  ).toEqual(['OT46: already in the register; not imported.'])
})

test('a bad op is reported and the rest of the batch applies', () => {
  const applied = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'close', handle: 9, reason: 'done' },
      { action: 'open', text: 'A real one.' },
    ],
    1,
  )

  expect(applied.lines[0]).toContain('OT9: no such thread')
  expect(applied.touched).toEqual([1])
})

test('handles a text cites are read once each, in order', () => {
  expect(citedHandles('OT50: drop this\nOT49: stale?\nand OT50 again')).toEqual([
    50, 49,
  ])
})

test('the tool numbers threads and the register rides each prompt', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: 1_000 })
  on('session.id', () => ({ value: 'session-a' }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('command.register', () => ({ value: { command: 'ot' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  let seen: readonly string[] = []
  on('prompt.submit', (_, e) => {
    seen = e.context ?? []

    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const first = await $.tool.call({
    tool: TOOL,
    ops: [{ action: 'open', text: 'Merge now or wait for the retest?' }],
  })

  expect(String(first.result)).toContain('Opened OT1 (open).')

  await $.tool.call({
    tool: TOOL,
    ops: [{ action: 'close', handle: 1, reason: 'merged' }],
  })
  await $.prompt.submit({
    text: 'OT1: what was this?',
    wait: false,
    origin: { kind: 'composer' },
  })

  // The register survives in the store, and a closed handle the user cites
  // arrives with its record (the dispatch's "say what a closed handle was").
  expect(seen.join('\n')).toContain('Closed: OT1.')
  expect(seen.join('\n')).toContain('The user cites a closed thread.')
  expect(seen.join('\n')).toContain('Next handle: OT2.')
})

test('a resumed session finds its register in the store', async ($, on) => {
  const stored = applyOps(
    emptyRegistry('session-b', 0),
    [{ action: 'open', text: 'Carried over a restart.' }],
    1,
  ).registry
  mock.store(on, { 'registry:session-b': stored })
  mock.clock(on, { now: 2_000 })
  on('session.id', () => ({ value: 'session-b' }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('command.register', () => ({ value: { command: 'ot' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const opened = await $.tool.call({
    tool: TOOL,
    ops: [{ action: 'open', text: 'A second thread.' }],
  })

  expect(String(opened.result)).toContain('Opened OT2 (open).')
})

const BAND = {
  plugin: 'open-threads',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 8,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 8 },
    view: {},
  },
} as const

test('the band lists the open threads on every surface', async ($, on) => {
  const filled: string[] = []
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', (_, e) => {
    filled.push(`${e.mode}:${e.text}`)

    return { isFilled: true }
  })
  const stored = applyOps(
    emptyRegistry('session-c', 0),
    [
      { action: 'open', text: 'Merge now or wait?' },
      { action: 'open', text: 'Reviewer approval.', status: 'waiting' },
    ],
    1,
  ).registry
  mock.store(on, { 'registry:session-c': stored })
  mock.clock(on, { now: 2_000 })
  on('session.id', () => ({ value: 'session-c' }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('command.register', () => ({ value: { command: 'ot' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const band = await $.ui.mount({ ...BAND, surface })

    // In the terminal the title is spaced to break the border it sits in.
    expect(
      (await band.find({ type: 'Text', text: /Open Threads/ }))?.text?.trim(),
    ).toBe('Open Threads')
    expect(await band.find({ type: 'Button', key: 'band-1' })).toBeDefined()
    // A thread's text is drawn as Markdown on every surface.
    expect(
      (
        await band.find({
          type: 'Markdown',
          text: /Merge now/,
        })
      )?.text?.trim(),
    ).toBe('Merge now or wait?')
    // Only open threads are listed until `/ot` asks for more.
    expect(await band.find({ type: 'Button', key: 'band-2' })).toBeUndefined()
    // The ones not listed are counted on a line under the rows.
    expect((await band.find({ type: 'Text', text: /^\+ 1 waiting/ }))?.text).toBe(
      '+ 1 waiting',
    )

    // Only the handle is a button, and a press writes it into the prompt.
    expect(
      await band.find({ type: 'Button', key: 'band-1-text' }),
    ).toBeUndefined()

    if (surface === 'terminal') {
      filled.length = 0
      await band.press({ key: 'band-1' })
      // The default press builds the command that asks about the thread.
      expect(filled).toEqual(['replace:/ot OT1'])
    }

    await band.unmount()
  }
})

test('a conversation continued under a new id keeps its register', async ($, on) => {
  // Seen 2026-12-01: leaving a session and re-entering it carried the
  // conversation on as a new session id, and the register started empty.
  const before = applyOps(
    emptyRegistry('session-old', 0),
    [
      { action: 'open', text: 'Still open after the id changed.' },
      { action: 'open', text: 'Closed before it.' },
      { action: 'close', handle: 2, reason: 'done' },
    ],
    1,
  ).registry
  mock.store(on, { 'registry:session-old': before })
  mock.clock(on, { now: 2_000 })
  on('session.id', () => ({ value: 'session-new' }))
  on('session.messages', () => ({
    value: [
      {
        role: 'assistant',
        text: '',
        toolUses: [
          {
            tool_use_id: 't1',
            tool: TOOL,
            input: {},
            text: 'Opened OT1.\n\nRegister of session session-old.',
          },
        ],
      },
    ],
  }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('command.register', () => ({ value: { command: 'ot' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const listed = await $.tool.call({ tool: TOOL, ops: [{ action: 'list' }] })

  expect(String(listed.result)).toContain('`OT1` — Still open after the id changed.')
  expect(String(listed.result)).toContain('Closed: OT2.')
  expect(String(listed.result)).toContain('Next handle: OT3.')
  expect(String(listed.result)).toContain('Register of session session-new.')
})

test('a register stored under the old status name reads as open', () => {
  // `needs-you` was renamed `open` on 2026-12-01.
  const stored = {
    ...emptyRegistry('s', 0),
    next: 2,
    threads: [
      {
        n: 1,
        text: 'From before the rename.',
        status: 'needs-you',
        openedAt: 0,
        updatedAt: 0,
        history: [],
      },
    ],
  } as unknown as Parameters<typeof normalized>[0]

  expect(normalized(stored).threads[0]?.status).toBe('open')

  const reopened = applyOps(
    applyOps(normalized(stored), [{ action: 'park', handle: 1 }], 1).registry,
    [{ action: 'reopen', handle: 1 }],
    2,
  )

  expect(reopened.lines).toEqual(['Reopened OT1.'])
  expect(reopened.registry.threads[0]?.status).toBe('open')
})

test('a band row is cut to the width it has', () => {
  expect(fitted('OT7 short', 20)).toBe('OT7 short')
  expect(fitted('OT7 a long thread text', 10)).toBe('OT7 a lon…')
})

test(
  '/ot sets what the band lists and stays out of the transcript',
  { options: { record_view: 'print' } },
  async ($, on) => {
  const stored = applyOps(
    emptyRegistry('session-d', 0),
    [
      { action: 'open', text: 'Still open.' },
      { action: 'open', text: 'Done.' },
      { action: 'close', handle: 2, reason: 'done' },
      { action: 'open', text: 'Deferred.', status: 'parked' },
    ],
    1,
  ).registry
  mock.store(on, { 'registry:session-d': stored })
  mock.clock(on, { now: 2_000 })
  let surfaces: readonly 'terminal'[] = ['terminal']
  on('session.id', () => ({ value: 'session-d' }))
  on('session.surfaces', () => ({ value: surfaces }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('command.register', () => ({ value: { command: 'ot' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const run = (args: string) =>
    $.command.run({
      command: 'ot',
      args,
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 200 },
    })
  const drawn = async (key: string) => {
    const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
    const found = await band.find({ type: 'Button', key })
    await band.unmount()

    return found !== undefined
  }

  // The band shows the list, so the command prints nothing.
  expect((await run('closed parked')).text).toBeUndefined()
  expect(await drawn('band-1')).toBe(false)
  expect(await drawn('band-2')).toBe(true)
  expect(await drawn('band-3')).toBe(true)

  // The sort flag is accepted beside a filter and prints nothing either.
  expect((await run('all --sort=id')).text).toBeUndefined()

  // `reset` goes back to the open threads alone.
  expect((await run('reset')).text).toBeUndefined()
  expect(await drawn('band-1')).toBe(true)
  expect(await drawn('band-2')).toBe(false)

  // Bare, it turns the band off, and on again; a view asked for shows it.
  expect((await run('')).text).toBeUndefined()
  expect(await drawn('band-1')).toBe(false)
  expect((await run('')).text).toBeUndefined()
  expect(await drawn('band-1')).toBe(true)
  await run('')
  expect((await run('open')).text).toBeUndefined()
  expect(await drawn('band-1')).toBe(true)

  // A verb acts on threads by handle, and says what it did.
  expect((await run('park 1 after the launch')).text).toBe(
    'Parked OT1: after the launch',
  )
  expect((await run('park 1')).text).toBe('OT1 is already parked.')
  expect((await run('reopen OT1, 9')).text).toBe(
    'Reopened OT1.\nOT9: no such thread.',
  )
  expect((await run('close')).text).toContain('/ot close needs a thread')

  // One thread is always printed: nothing else shows its context and history.
  expect((await run('OT1')).text).toContain('**`● OT1`** · *open*\n> Still open.')
  expect((await run('1')).text).toContain('**`● OT1`** · *open*\n> Still open.')

  // Several at once, written as they would be mid-sentence.
  const several = (await run('OT1, OT2 and OT9')).text ?? ''
  expect(several).toContain('**`● OT1`** · *open*\n> Still open.')
  expect(several).toContain('**`✓ OT2`** · *closed:* done\n> Done.')
  expect(several).toContain('OT9: no such thread.')
  expect((await run('bogus')).text).toContain('/ot doesn\'t know "bogus"')

  // With nothing drawing a band, the list goes to the transcript instead.
  surfaces = []
  expect((await run('all')).text).toContain('`OT2` — Done.')
  },
)

test('the filter words name statuses, in the register\'s order', () => {
  expect(parseFilter('')).toEqual(['open'])
  expect(parseFilter('parked, open')).toEqual(['open', 'parked'])
  expect(parseFilter('all')).toEqual(['open', 'waiting', 'parked', 'closed'])
  expect(parseFilter('active')).toEqual(['open', 'waiting', 'parked'])
  expect(parseFilter('some')).toEqual(['open', 'waiting', 'parked'])
  expect(parseFilter('everything')).toBeUndefined()
})


test('the last line names only what the rows leave out', () => {
  const registry = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'open', text: 'One.' },
      { action: 'open', text: 'Two.' },
      { action: 'open', text: 'Three.', status: 'parked' },
      { action: 'open', text: 'Four.' },
      { action: 'close', handle: 4, reason: 'done' },
    ],
    1,
  ).registry
  const open = registry.threads.filter(thread => thread.status === 'open')

  // A listed status is never named, even when it is the filter.
  expect(hiddenCounts(registry, open, ['open'])).toBe('+ 1 parked, 1 closed')
  // Rows that didn't fit are counted together.
  expect(hiddenCounts(registry, open.slice(0, 1), ['open'])).toBe(
    '+ 1 more, 1 parked, 1 closed',
  )
  // Everything on show: no line at all.
  expect(
    hiddenCounts(registry, registry.threads, [
      'open',
      'waiting',
      'parked',
      'closed',
    ]),
  ).toBe('')
})

test('--sort is a flag beside the filter words', () => {
  expect(parseSort('all --sort=id')).toEqual({ rest: 'all', sort: 'id' })
  expect(parseSort('--sort id some')).toEqual({ rest: 'some', sort: 'id' })
  expect(parseSort('parked')).toEqual({ rest: 'parked', sort: 'status' })
  expect(parseSort('all --sort=age').sort).toBeUndefined()
})

test('rows are grouped by status, or put in handle order', () => {
  const threads = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'open', text: 'One.' },
      { action: 'open', text: 'Two.' },
      { action: 'open', text: 'Three.' },
      { action: 'open', text: 'Four.' },
      { action: 'close', handle: 1, reason: 'done' },
      { action: 'close', handle: 3, reason: 'done' },
    ],
    1,
  ).registry.threads
  const listed = [
    ...threads.filter(thread => thread.status === 'open'),
    ...threads.filter(thread => thread.status === 'closed'),
  ]

  // Open first, then closed with the newest first.
  expect(ordered(listed, 'status').map(thread => thread.n)).toEqual([2, 4, 3, 1])
  expect(ordered(listed, 'id').map(thread => thread.n)).toEqual([1, 2, 3, 4])
})

test(
  'the configured defaults are what /ot reset goes back to',
  { options: { default_filter: 'some', default_sort: 'id', title_position: 'hidden' } },
  async ($, on) => {
    const stored = applyOps(
      emptyRegistry('session-e', 0),
      [
        { action: 'open', text: 'Open one.' },
        { action: 'open', text: 'Parked one.', status: 'parked' },
        { action: 'open', text: 'Closed one.' },
        { action: 'close', handle: 3, reason: 'done' },
      ],
      1,
    ).registry
    mock.store(on, { 'registry:session-e': stored })
    mock.clock(on, { now: 2_000 })
    on('session.id', () => ({ value: 'session-e' }))
    on('session.surfaces', () => ({ value: ['terminal'] }))
    on('tool.register', () => ({ value: { tool: TOOL } }))
    on('command.register', () => ({ value: { command: 'ot' } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

    const drawn = async (key: string) => {
      const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
      const found = await band.find({ type: 'Button', key })
      await band.unmount()

      return found !== undefined
    }

    // With the title off, no surface draws one.
    for (const surface of ['terminal', 'desktop'] as const) {
      const band = await $.ui.mount({ ...BAND, surface })
      expect(
        await band.find({ type: 'Text', text: /Open Threads/ }),
      ).toBeUndefined()
      await band.unmount()
    }

    // Before any /ot, the band already follows the setting.
    expect(await drawn('band-2')).toBe(true)
    expect(await drawn('band-3')).toBe(false)

    await $.command.run({
      command: 'ot',
      args: 'closed',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 200 },
    })
    expect(await drawn('band-2')).toBe(false)

    await $.command.run({
      command: 'ot',
      args: 'reset',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: true, columns: 200 },
    })
    expect(await drawn('band-2')).toBe(true)
    expect(await drawn('band-3')).toBe(false)
  },
)

test('handles pressed in a row are joined with commas', () => {
  // OT7, OT9, OT13 pressed with nothing typed between.
  let draft = ''
  for (const n of [7, 9, 13]) {
    draft += citation(draft, n)
  }
  expect(draft).toBe('OT7, OT9, OT13')

  // OT7, then " foo " typed, then OT9 and OT13.
  draft = `${citation('', 7)} foo `
  for (const n of [9, 13]) {
    draft += citation(draft, n)
  }
  expect(draft).toBe('OT7 foo OT9, OT13')
})

test('a handle is not repeated within its comma group', () => {
  let draft = ''
  for (const n of [7, 9, 7, 13, 9]) {
    draft += citation(draft, n)
  }
  expect(draft).toBe('OT7, OT9, OT13')

  // A new group may name a handle an earlier one did.
  draft += ' and then '
  for (const n of [7, 7, 9]) {
    draft += citation(draft, n)
  }
  expect(draft).toBe('OT7, OT9, OT13 and then OT7, OT9')
})

test('answer mode starts a line per handle, caret at its end', () => {
  let draft = answerLine('', 7)
  expect(draft).toEqual({ text: 'OT7: ', cursor: 5 })

  draft = answerLine(`${draft.text}yes`, 9)
  expect(draft.text).toBe('OT7: yes\nOT9: ')
  expect(draft.cursor).toBe(draft.text.length)

  // A handle that has a line already gets the caret, not a second line.
  const again = answerLine(`${draft.text}no`, 7)
  expect(again.text).toBe('OT7: yes\nOT9: no')
  expect(again.cursor).toBe('OT7: yes'.length)
})

for (const [style, mark, prefix] of [
  ['glyph', true, false],
  ['prefix', false, true],
] as const) {
  test(
    `status_style ${style} marks a parked thread`,
    { options: { default_filter: 'some', status_style: style } },
    async ($, on) => {
      const stored = applyOps(
        emptyRegistry('session-g', 0),
        [
          { action: 'open', text: 'Open one.' },
          { action: 'open', text: 'Parked one.', status: 'parked' },
        ],
        1,
      ).registry
      mock.store(on, { 'registry:session-g': stored })
      mock.clock(on, { now: 2_000 })
      on('session.id', () => ({ value: 'session-g' }))
      on('session.surfaces', () => ({ value: ['terminal'] }))
      on('tool.register', () => ({ value: { tool: TOOL } }))
      on('command.register', () => ({ value: { command: 'ot' } }))
      on('session.start', (_, e) => ({ cwd: e.cwd }))

      await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

      const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
      expect((await band.find({ type: 'Text', text: /^○$/ })) !== undefined).toBe(mark)
      expect((await band.find({ type: 'Text', text: /^●$/ })) !== undefined).toBe(mark)
      expect(
        (await band.find({ type: 'Markdown', text: /\(parked\) Parked one/ })) !== undefined,
      ).toBe(prefix)
      await band.unmount()
    },
  )
}

test('max_lines budgets wrapped lines, never emptying the band', () => {
  expect(wrappedLines('one two three', 20)).toBe(1)
  expect(wrappedLines('one two three', 7)).toBe(2)
  expect(wrappedLines('one two three', 5)).toBe(3)
  expect(wrappedLines('abcdefghij', 4)).toBe(3)

  const registry = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'open', text: 'One.' },
      { action: 'open', text: 'Two.' },
      { action: 'open', text: 'Three.' },
    ],
    1,
  ).registry
  const two = () => 2

  expect(withinLines(registry.threads, two, 0).length).toBe(3)
  expect(withinLines(registry.threads, two, 4).length).toBe(2)
  expect(withinLines(registry.threads, two, 5).length).toBe(2)
  // A budget smaller than the first thread still shows it.
  expect(withinLines(registry.threads, two, 1).length).toBe(1)
})

test('/ot OT7 prints a record a person can read', () => {
  const registry = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'open', text: 'Pick a database.', context: 'Two candidates.' },
      { action: 'park', handle: 1, reason: 'After the launch.' },
    ],
    1,
  ).registry
  const lines = card(registry.threads[0]!).split('\n')

  expect(lines[0]).toBe('**`○ OT1`** · *parked:* After the launch.')
  expect(lines[1]).toBe('> Pick a database.')
  expect(lines).toContain('> **Context**')
  expect(lines).toContain('> Two candidates.')
  // The opening event doesn't repeat the text, nor the parking its reason.
  expect(lines.at(-2)).toMatch(/^> - \w{3} \d+ \d\d:\d\d  opened$/)
  expect(lines.at(-1)).toMatch(/^> - \w{3} \d+ \d\d:\d\d  parked$/)
})

test(
  'nerd_font swaps the status marks, as an image in an app',
  { options: { nerd_font: true } },
  async ($, on) => {
    const stored = applyOps(
      emptyRegistry('session-n', 0),
      [{ action: 'open', text: 'Open one.' }],
      1,
    ).registry
    mock.store(on, { 'registry:session-n': stored })
    mock.clock(on, { now: 2_000 })
    on('session.id', () => ({ value: 'session-n' }))
    on('session.surfaces', () => ({ value: ['terminal'] }))
    on('tool.register', () => ({ value: { tool: TOOL } }))
    on('command.register', () => ({ value: { command: 'ot' } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

    // A terminal draws the icon as text from its own font.
    const terminal = await $.ui.mount({ ...BAND, surface: 'terminal' })
    expect(await terminal.find({ type: 'Text', text: /^\uf444$/u })).toBeDefined()
    await terminal.unmount()

    // An app has no such font, so it gets the icon's outline as an image.
    const app = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect(await app.find({ type: 'Svg' })).toBeDefined()
    expect(await app.find({ type: 'Text', text: /^[●\uf444]$/u })).toBeUndefined()
    await app.unmount()
  },
)

test('the thread dialog offers the moves a status allows and applies the answer', () => {
  for (const status of ['open', 'waiting', 'parked', 'closed'] as const) {
    expect(movesFor(status)).toEqual(['close', 'park', 'reopen'])
  }

  const start = applyOps(
    emptyRegistry('s', 0),
    [{ action: 'open', text: 'One.', context: 'Why.' }],
    1,
  ).registry
  const open = start.threads[0]!
  const after = (answer: string) => {
    const op = opFor(open, answer)

    return op === undefined
      ? open
      : applyOps(start, [op], 2).registry.threads[0]!
  }

  expect(askOf(open)).toBe(
    'OT1 (open)\n\nOne.\n\nContext: Why.\n\nChoose a move, or type an answer to put in your prompt.',
  )
  expect(after('Park').status).toBe('parked')
  expect(after('Close').reason).toBe('Closed by the user from the thread dialog.')
  expect(after('Leave it').status).toBe('open')
  // Text typed under Other is an answer for the model, not a move.
  expect(after('Use SQLite.').status).toBe('open')
  expect(typedFor(open, ' Use SQLite. ')).toBe('Use SQLite.')
  expect(typedFor(open, 'Park')).toBeUndefined()
  expect(typedFor(open, 'Leave it')).toBeUndefined()
  // It lands on the thread's own line in the draft, after what is there.
  expect(answered('', 1, 'Use SQLite.').text).toBe('OT1: Use SQLite.')
  expect(answered('OT2: yes', 1, 'Use SQLite.').text).toBe(
    'OT2: yes\nOT1: Use SQLite.',
  )
  expect(answered('OT1: maybe', 1, 'or SQLite').text).toBe('OT1: maybe or SQLite')

  const closed = after('Close')

  // The move a thread is already at changes nothing.
  expect(opFor(open, 'Reopen')).toBeUndefined()
  expect(typedFor(open, 'Reopen')).toBeUndefined()
  expect(opFor(closed, 'Close')).toBeUndefined()
  expect(
    applyOps(applyOps(start, [opFor(open, 'Close')!], 2).registry, [opFor(closed, 'Park')!], 3)
      .registry.threads[0]!.status,
  ).toBe('parked')
  expect(opFor(closed, 'Reopen')).toEqual({ action: 'reopen', handle: 1 })
})

test('command mode builds an /ot command from the handles pressed', () => {
  expect(commandDraft('', 7)?.text).toBe('/ot OT7')
  expect(commandDraft('/ot OT7', 9)?.text).toBe('/ot OT7, OT9')
  expect(commandDraft('/ot 7, OT9', 7)?.text).toBe('/ot OT7, OT9')
  expect(commandDraft('/ot', 7)?.text).toBe('/ot OT7')
  // A filter word or the person's own draft is not ours to rewrite.
  expect(commandDraft('/ot all', 7)).toBeUndefined()
  expect(commandDraft('half a thought', 7)).toBeUndefined()
  expect(commandDraft('/other 7', 7)).toBeUndefined()
})

test('a leading verb takes handles, then a reason', () => {
  expect(parseVerb('close 9 fixed in abc')).toEqual({
    verb: 'close',
    handles: [9],
    reason: 'fixed in abc',
  })
  expect(parseVerb('park OT9, 13 and 15')).toEqual({
    verb: 'park',
    handles: [9, 13, 15],
  })
  expect(parseVerb('close 9,13: no longer needed')).toEqual({
    verb: 'close',
    handles: [9, 13],
    reason: 'no longer needed',
  })
  // A colon keeps a reason that starts with a number out of the handles.
  expect(parseVerb('close 9: 3 tries were enough')).toEqual({
    verb: 'close',
    handles: [9],
    reason: '3 tries were enough',
  })
  expect(parseVerb('Reopen 7')).toEqual({ verb: 'reopen', handles: [7] })
  expect(parseVerb('show')).toEqual({ verb: 'show', handles: [] })
  // A status word is a view, not a verb.
  expect(parseVerb('closed')).toBeUndefined()
  expect(parseVerb('parked')).toBeUndefined()
  expect(parseVerb('7')).toBeUndefined()
})

test('a register stored with the old field name reads the same', () => {
  const now = applyOps(
    emptyRegistry('s', 0),
    [{ action: 'open', text: 'One.', status: 'parked' }],
    1,
  ).registry
  const { status, ...rest } = now.threads[0]!
  const old = { ...now, threads: [{ ...rest, state: status }] } as unknown as typeof now
  const read = normalized(old).threads[0]!

  expect(read.status).toBe('parked')
  expect('state' in read).toBe(false)
  // The tool's older field name is still taken.
  expect(
    applyOps(emptyRegistry('s', 0), [{ action: 'open', text: 'Two.', state: 'parked' }], 1)
      .registry.threads[0]!.status,
  ).toBe('parked')
})

test('handles and then words are an answer to those threads', () => {
  expect(parseAnswer('9 go ahead')).toEqual({ handles: [9], message: 'go ahead' })
  expect(parseAnswer('OT9, 13 and 15 sure, do it')).toEqual({
    handles: [9, 13, 15],
    message: 'sure, do it',
  })
  // An "and" that isn't between handles belongs to the answer.
  expect(parseAnswer('9 and then tell me')).toEqual({
    handles: [9],
    message: 'and then tell me',
  })
  expect(parseAnswer('9: 3 is enough')).toEqual({ handles: [9], message: '3 is enough' })
  // Handles alone ask about the threads, and a view is not an answer.
  expect(parseAnswer('9, 13')).toBeUndefined()
  expect(parseAnswer('9 and 13')).toBeUndefined()
  expect(parseAnswer('parked')).toBeUndefined()
  expect(parseAnswer('')).toBeUndefined()
})

test('links in a thread are read out of its text', () => {
  expect(segments('See [EX-1](https://example.com/browse/EX-1) and go.')).toEqual([
    { text: 'See ' },
    { text: 'EX-1', href: 'https://example.com/browse/EX-1' },
    { text: ' and go.' },
  ])
  // A bare address links to itself, less the sentence's own full stop.
  expect(segments('Docs at https://example.com/a.')).toEqual([
    { text: 'Docs at ' },
    { text: 'https://example.com/a', href: 'https://example.com/a' },
    { text: '.' },
  ])
  // What a Link would refuse is left as the text it was.
  expect(segments('[x](http://example.com/)')).toEqual([{ text: '[x](http://example.com/)' }])
  expect(segments('[x](https://me@example.com/)')).toEqual([
    { text: '[x](https://me@example.com/)' },
  ])
  expect(segments('No links here.')).toEqual([{ text: 'No links here.' }])
  expect(shown('See [EX-1](https://example.com/browse/EX-1).')).toBe('See EX-1.')
})

test('inline markdown in a thread is read into how its words are set', () => {
  expect(segments('Run `npm test` on **main** and *wait*.')).toEqual([
    { text: 'Run ' },
    { text: 'npm test', code: true },
    { text: ' on ' },
    { text: 'main', bold: true },
    { text: ' and ' },
    { text: 'wait', italic: true },
    { text: '.' },
  ])
  // Marks nest, and a link's label is read too.
  expect(segments('**See [`EX-1`](https://example.com/x) now**')).toEqual([
    { text: 'See ', bold: true },
    { text: 'EX-1', bold: true, href: 'https://example.com/x', code: true },
    { text: ' now', bold: true },
  ])
  // Underscores and stars inside words, and inside code, are left alone.
  expect(segments('Set default_sort_order to 2*3*4 in `a_b_c`.')).toEqual([
    { text: 'Set default_sort_order to 2*3*4 in ' },
    { text: 'a_b_c', code: true },
    { text: '.' },
  ])
  expect(segments('~~old~~ _new_')).toEqual([
    { text: 'old', strike: true },
    { text: ' ' },
    { text: 'new', italic: true },
  ])
  expect(shown('Run `npm test` on **main**.')).toBe('Run npm test on main.')
})

test('a thread goes to the Markdown element as one line of running text', () => {
  expect(markdownLine('Run `npm test` on **main**.')).toBe('Run `npm test` on **main**.')
  // An opening Markdown would read as a block is escaped.
  expect(markdownLine('# of retries to allow?')).toBe('\\# of retries to allow?')
  expect(markdownLine('> 5 minutes is too slow')).toBe('\\> 5 minutes is too slow')
  expect(markdownLine('- or + for the sign?')).toBe('\\- or + for the sign?')
  expect(markdownLine('1. Pick a database')).toBe('1\\. Pick a database')
  expect(markdownLine('#hashtag and 1.5x are fine')).toBe('#hashtag and 1.5x are fine')
})
