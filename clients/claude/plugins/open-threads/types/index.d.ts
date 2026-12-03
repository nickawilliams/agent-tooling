/**
 * Where a thread stands. `open` is the default: nobody has dealt with it yet,
 * and it is the user's to pick up. `waiting` and `parked` sit between open
 * and closed.
 */
export type ThreadStatus = 'open' | 'waiting' | 'parked' | 'closed'

/** One change to a thread, kept so a closed handle can still be explained. */
export type ThreadEvent = { at: number; action: string; note?: string }

export type Thread = {
  /** The number in the `OT{n}` handle. Assigned once, never reused. */
  n: number
  /** One self-contained line: the item, then the ask or next step. */
  text: string
  /** Background a cold reader needs; shown by `/ot <n>`, not in replies. */
  context?: string
  status: ThreadStatus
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
    'open-threads': {
      registry: Shaped<Registry | null>
      /** The statuses the band lists; `/ot` sets it. */
      filter: readonly ThreadStatus[]
      /** How the band orders its rows; `/ot --sort=` sets it. */
      sort: 'status' | 'id'
      /** Whether the person turned the band off; bare `/ot` flips it. */
      hidden: boolean
    }
  }
}
