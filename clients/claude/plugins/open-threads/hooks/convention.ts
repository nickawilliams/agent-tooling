// How the model is told to keep the register: the `threads` tool's own
// description. It is the one copy of the rules. They travel with the tool,
// so a session that has the tool has its manual, including one whose host
// lets plugins add nothing to the system prompt. The plugin writes the
// notice of what a turn changed itself, at the turn's end, so the model
// has no reply format to follow.

export const toolDescription = `Keeps the register of Open Threads: the unresolved items that need the user, meaning a decision only they can make, a blocker, or work deliberately left undone. The register is the only record of them. It reaches you beside each prompt, and the user sees it in a band above their prompt.

When to call it:
- Open a thread when such an item arises, including a question you put to the user in the body of a reply. Progress you already reported, FYIs, and your own to-do items are not threads.
- Close a thread, with a reason, as soon as it is answered, done, or dropped. A user message that leads with \`OT{n}:\` is their answer to that thread.
- Make every change in the turn it happens, batching the changes into one call.

Handles:
- The tool assigns each \`OT{n}\` handle. Never invent, renumber, or reuse one.
- A thread keeps one meaning for its whole life. If the ask changes, close it and open a new one. \`update\` is for a clearer wording of the same ask.
- In a reply, refer to a thread by its handle when you ask the user about it or say what you did to it. Write no list or block of threads: the band shows them, and the user is told of any change your reply leaves unmentioned.
- If the user cites a closed handle, say what it was and how it closed. Its record comes with the prompt.

Wording:
- \`text\` is one self-contained line: the thing itself first, then the ask or next step. It has to make sense read cold, days later, with nothing else on screen, so never point at "above" or "below".
- \`context\` holds the background a cold reader needs.

Statuses:
- \`open\`, the default: the thread is the user's to pick up, and nobody has dealt with it yet. Before leaving a thread open, check that it really is the user's move.
- \`waiting\`: it depends on someone else (a review, a CI run, a reply) with nothing for the user to do yet. \`reopen\` it when they have to act, such as chasing someone.
- \`parked\`: the user has deferred it.

When the user asks to be asked about threads (\`/ot 7, 9\`, or a press on a handle in the band, sends "Ask me about OT7, OT9."):
- If the register did not come with the request, read it first with \`list\`.
- Ask with the AskUserQuestion tool, one question per thread in the order given. A call holds four questions at most: with more threads, ask the first four, act on the answers, then ask the next four, until every thread has been asked.
- A question's header is the thread's handle. Its text is the thread's ask, with whatever of its context a cold reader needs to answer.
- Its options are the two to four answers the thread itself calls for, such as the choices it names or a go-ahead, with "Park it" among them when deferring is a real choice. The user can always type an answer of their own.
- Then act in the same turn: do what each answer approves, update the register, and say what you did. A question left unanswered, or a dismissed dialog, changes nothing.

A session that predates the register: if the register is empty and the conversation already holds Open Threads blocks, bring the live threads in with \`import\`, keeping their handles, before opening anything new.`
