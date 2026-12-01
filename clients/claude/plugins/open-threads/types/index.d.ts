/** Where a thread stands. Only `needs-you` threads are asked of the user. */
export type ThreadState = 'needs-you' | 'waiting' | 'parked' | 'closed'

/** One change to a thread, kept so a closed handle can still be explained. */
export type ThreadEvent = { at: number; action: string; note?: string }

export type Thread = {
  /** The number in the `OT{n}` handle. Assigned once, never reused. */
  n: number
  /** One self-contained line: the item, then the ask or next step. */
  text: string
  /** Background a cold reader needs; shown by `/ot <n>`, not in replies. */
  context?: string
  state: ThreadState
  /** Why it is closed, parked, or what it is waiting on. */
  reason?: string
  openedAt: number
  updatedAt: number
  history: ThreadEvent[]
}

export type Registry = {
  sessionId: string
  /** The next unused handle number: the high-water mark plus one. */
  next: number
  threads: Thread[]
  updatedAt: number
}

declare module 'claude-code' {
  interface PluginState {
    'open-threads': { registry: Shaped<Registry | null> }
  }
}
