import { expect, mock, test } from 'claude-code/testing'

import {
  applyOps,
  block,
  citedHandles,
  emptyRegistry,
  fitted,
  normalized,
  parseFilter,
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
  expect(again.registry.threads.map(thread => thread.state)).toEqual([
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
  expect(refused.registry.threads[0]?.state).toBe('open')

  const closed = applyOps(
    opened.registry,
    [{ action: 'close', handle: 1, reason: 'rotated by hand' }],
    3,
  )

  expect(closed.registry.threads[0]?.history.map(event => event.action)).toEqual([
    'open',
    'close',
  ])
  expect(block(closed.registry, [1])).toContain(
    '- `OT1` — Closed: rotated by hand',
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

  expect(moved.registry.threads.map(thread => thread.state)).toEqual([
    'waiting',
    'parked',
  ])
})

test('an import keeps the handle and lifts the high-water mark', () => {
  const imported = applyOps(
    emptyRegistry('s', 0),
    [
      { action: 'import', handle: 46, text: 'Close the PR after the retest.' },
      { action: 'import', handle: 84, text: 'Old item.', state: 'closed' },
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
  const logged: string[] = []
  on('ui.log', (_, e) => {
    logged.push(e.text)

    return { value: undefined }
  })
  const stored = applyOps(
    emptyRegistry('session-c', 0),
    [
      { action: 'open', text: 'Merge now or wait?' },
      { action: 'open', text: 'Reviewer approval.', state: 'waiting' },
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

    expect((await band.find({ type: 'Text', text: /Open Threads/ }))?.text).toBe(
      'Open Threads: 1 open · 1 waiting · /ot',
    )
    expect(await band.find({ type: 'Button', key: 'band-1' })).toBeDefined()
    expect((await band.find({ type: 'Text', text: /Merge now/ }))?.text).toBe(
      ' — Merge now or wait?',
    )
    // Only open threads are listed until `/ot` asks for more.
    expect(await band.find({ type: 'Button', key: 'band-2' })).toBeUndefined()

    // A press prints the thread's record as a transcript line.
    if (surface === 'terminal') {
      logged.length = 0
      await band.press({ key: 'band-1' })
      expect(logged.join('\n')).toContain('`OT1` — Merge now or wait?')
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

test('a register stored under the old state name reads as open', () => {
  // `needs-you` was renamed `open` on 2026-12-01.
  const stored = {
    ...emptyRegistry('s', 0),
    next: 2,
    threads: [
      {
        n: 1,
        text: 'From before the rename.',
        state: 'needs-you',
        openedAt: 0,
        updatedAt: 0,
        history: [],
      },
    ],
  } as unknown as Parameters<typeof normalized>[0]

  expect(normalized(stored).threads[0]?.state).toBe('open')

  const reopened = applyOps(
    applyOps(normalized(stored), [{ action: 'park', handle: 1 }], 1).registry,
    [{ action: 'reopen', handle: 1 }],
    2,
  )

  expect(reopened.lines).toEqual(['Reopened OT1.'])
  expect(reopened.registry.threads[0]?.state).toBe('open')
})

test('a band row is cut to the width it has', () => {
  expect(fitted('OT7 short', 20)).toBe('OT7 short')
  expect(fitted('OT7 a long thread text', 10)).toBe('OT7 a lon…')
})

test('/ot sets what the band lists and stays out of the transcript', async ($, on) => {
  const stored = applyOps(
    emptyRegistry('session-d', 0),
    [
      { action: 'open', text: 'Still open.' },
      { action: 'open', text: 'Done.' },
      { action: 'close', handle: 2, reason: 'done' },
      { action: 'open', text: 'Deferred.', state: 'parked' },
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

  // Bare, it goes back to the open threads alone.
  expect((await run('')).text).toBeUndefined()
  expect(await drawn('band-1')).toBe(true)
  expect(await drawn('band-2')).toBe(false)

  // One thread is always printed: nothing else shows its context and history.
  expect((await run('OT1')).text).toContain('`OT1` — Still open.')
  expect((await run('1')).text).toContain('`OT1` — Still open.')

  // Several at once, written as they would be mid-sentence.
  const several = (await run('OT1, OT2 and OT9')).text ?? ''
  expect(several).toContain('`OT1` — Still open.')
  expect(several).toContain('`OT2` — Done.')
  expect(several).toContain('OT9: no such thread.')
  expect((await run('bogus')).text).toContain('Not "bogus"')

  // With nothing drawing a band, the list goes to the transcript instead.
  surfaces = []
  expect((await run('all')).text).toContain('`OT2` — Done.')
})

test('the filter words name states, in the register\'s order', () => {
  expect(parseFilter('')).toEqual(['open'])
  expect(parseFilter('parked, open')).toEqual(['open', 'parked'])
  expect(parseFilter('all')).toEqual(['open', 'waiting', 'parked', 'closed'])
  expect(parseFilter('everything')).toBeUndefined()
})

