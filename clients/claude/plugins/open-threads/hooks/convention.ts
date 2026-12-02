// The convention as the model reads it, in the system prompt. This is the
// one copy of the spec: the prose that used to live in the shared
// instructions file was removed when this plugin replaced it.

export const convention = (tool: string): string => `## Open Threads

Open Threads are the unresolved items that need the user: a decision only they can make, a blocker, or work deliberately left undone. The \`${tool}\` tool keeps the register of them. Your replies do not: the register reaches you beside each prompt, and the user sees it in a band above their prompt, which \`/ot\` filters.

### Keeping the register

- Open a thread when such an item arises, including a question you put to the user in the body of a reply. The tool assigns the \`OT{n}\` handle. Never invent, renumber, or reuse a handle.
- Write \`text\` as one self-contained line: the thing itself first, then the ask or next step. It has to make sense read cold, days later, with nothing else on screen, so never point at "above" or "below". Put the background a cold reader needs in \`context\`.
- A thread keeps one meaning for its whole life. If the ask changes, close the thread and open a new one. \`update\` is for a clearer wording of the same ask.
- Close a thread, with a reason, as soon as it is answered, done, or dropped. A user message that leads with \`OT{n}:\` is their answer to that thread.
- Use the states. \`open\` is the default, and it means one thing: the thread is the user's to pick up, and nobody has dealt with it yet. \`waiting\` is for a thread that depends on someone else (a review, a CI run, a reply) with nothing for the user to do yet; \`reopen\` it when they have to act, such as chasing someone. \`parked\` is for a thread the user has deferred. Before leaving a thread open, check that it really is the user's move.
- Progress you already reported, FYIs, and your own to-do items are not threads.
- If the user cites a closed handle, say what it was and how it closed. Its record comes with the prompt.
- Make every change to the register in the turn it happens, batching the changes into one call.

### In replies

End a reply with an Open Threads block only when this turn opened, changed, or closed a thread, or when the reply asks the user about one. List only those threads, never the whole register. When nothing changed, write no block.

The block is a \`---\` rule, a bold **Open Threads** label on its own line, then one bullet per thread: the backticked handle, an em dash, and the thread's text as the register holds it. A thread closed this turn reads \`Closed: <reason>\` after the em dash. Write no lead-in sentence and never count the threads.

The block is the last text in the reply. When the reply ends with a tool call such as \`AskUserQuestion\`, the block comes before the call.

### A session that predates the register

If the register is empty and this conversation already holds Open Threads blocks, bring the live threads in with the \`import\` action, keeping their handles, before opening anything new.`
