# What an agent harness owes its model

An agent harness sits between a model and its tools: it chooses what the model sees, runs what the model calls and decides what the model reads back. The patterns below come from the Ouroboros harness. Each one says the rule, why it holds, and where Ouroboros does it, pinned to [the Ouroboros commit these patterns were read at](https://github.com/ourostack/ouroboros/commit/9969ef6168c6d36eee8473ee91a5dce76e42a568 "verify:urlOk(https://github.com/ourostack/ouroboros/commit/9969ef6168c6d36eee8473ee91a5dce76e42a568)") so a reader can check it.

## 1. A failure says what kind it is and what to do next

Give a failed or refused call a shape, not only a sentence: what kind of failure it is (bad input, something to repair locally, a bug in the harness, something outside), whether trying again can help, and the next step as a tool call or a message. A model that reads "error" guesses. A model that reads "input error, transformable, call `list_recent_attachments`" does the next thing.

When the same failure comes back, say so. The second time is no longer the model's mistake: it is a gap in the harness, and the reply should say to report it instead of trying again.

In Ouroboros, the [friction envelope](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tool-results.ts#L23-L29 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tool-results.ts#L23-L29)") holds kind, recoverability, a summary, a signature and suggested next actions, and the [friction ledger](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-friction.ts#L36-L55 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-friction.ts#L36-L55)") rewrites a repeated signature as a harness bug. Ouroboros gives this shape to its attachment tools today; its other tools end their error text with a code whose card names the fix ([`withCode`](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tool-error-code.ts#L9-L11 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tool-error-code.ts#L9-L11)")).

## 2. An approval is for one exact call

When a person approves an action, freeze what they approved: the arguments (as a digest of their canonical JSON), the tool's definition and policy, and the conversation as it stood. Run that call and nothing else. If anything moved before it runs (the arguments, the tool, the policy, the conversation), the approval is void and the action does not run. An approval also expires.

The person approved what they were shown. A model that edits an argument after the tap, or a stale button tapped an hour later, must not ride on that consent.

In Ouroboros, an [approval record](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/approval-store.ts#L36-L68 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/approval-store.ts#L36-L68)") keeps the arguments and their digest, the schema, tool and policy digests, the session revision, the requester and an expiry; [`executeApprovalDecision`](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-approval.ts#L405-L439 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-approval.ts#L405-L439)") checks them all again before it runs, and ends the record as drifted when one differs. Ouro UI core's [chat approval cards](https://github.com/ourostack/ouro-ui-core/blob/16698c8ec52c6c597d21dae566beecfb3dccfb93/src/chat-approval.mts "verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/16698c8ec52c6c597d21dae566beecfb3dccfb93/src/chat-approval.mts)") freeze a card with its exact input in the same way.

## 3. Leave a call that may have happened to a person

When a call with side effects crashes or times out after it started, nobody knows whether it happened. Record that as its own outcome, not as a failure: a failure invites a retry, and a retry of a payment that went through is a second payment. Mark the call as started before the handler runs, so a restart finds it; tell the model that it may have happened and not to retry automatically, and leave the next step to a person or to a check of the real state.

In Ouroboros, an approved call is [marked attempted before it runs](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-approval.ts#L441-L445 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-approval.ts#L441-L445)"), a restart turns an attempted record into `attempted_indeterminate`, and the model reads ["execution may have occurred; do not retry automatically"](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/session-events.ts#L151 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/session-events.ts#L151)"). Ouro AX's [outcome](../ax/ax-outcome.md) names the same case for a CLI or an MCP tool.

## 4. Load tools when they are needed, and say what else exists

A model pays for the tool definitions it is sent, and has to choose among them. Keep a small set always loaded, the ones nearly every turn uses, and list the rest by name only, with one tool that loads more by name or by a few words. Add what it loads to the end of the list, so a cached prompt prefix stays valid, and keep a tool loaded once the conversation has used it.

In Ouroboros, [the always-loaded set](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/deferred-tools.ts#L20-L27 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/deferred-tools.ts#L20-L27)") is the everyday tools, and `find_tools` [lists the others by name](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/deferred-tools.ts#L51-L74 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/deferred-tools.ts#L51-L74)") and loads at most [eight per call](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/deferred-tools.ts#L13 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/deferred-tools.ts#L13)").

## 5. Fit what a tool returns, and say how to see the rest

A tool that returns a megabyte fills the model's context with one answer. Cap what a single result may put in front of the model, keep the start and the end (where the headers and the errors usually are), cut at line breaks, and put a notice where the middle was: how much was left out and how to ask for it narrowly (a tighter pattern, a line range, a filter).

In Ouroboros, [the cap](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-output-budget.ts#L3-L6 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-output-budget.ts#L3-L6)") is 32,000 characters, three quarters from the start, and [the notice](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-output-budget.ts#L39 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/heart/tool-output-budget.ts#L39)") names the tool, the sizes and the ways to narrow. Ouro AX's [output](../ax/ax-output.md) is the same rule for a CLI's output.

## 6. Who is asking decides what the model sees, and is checked again when it acts

An agent that talks to several people should not offer one of them the tools it keeps for another. Work out per turn who the sender is to the agent (their trust, whether they are admitted, what they may ask for) and advertise only the tools that relationship allows. Then check again when a tool runs, because the relationship can change during a turn, and refuse with a code when it no longer allows the call.

In Ouroboros, a turn carries a [relationship capability envelope](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tools-base.ts#L218-L226 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tools-base.ts#L218-L226)") whose advertised tool names narrow the list, and [every call is authorized again](https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tools.ts#L432-L441 "verify:urlOk(https://github.com/ourostack/ouroboros/blob/9969ef6168c6d36eee8473ee91a5dce76e42a568/src/repertoire/tools.ts#L432-L441)") before its handler runs.

## 7. An answer goes where the question was written

People use threads to keep parallel conversations apart: a reply inside one is part of that topic, and the main chat is for the rest. An agent that answers a thread in the main chat, or folds several threads into one message, makes the person untangle it. Let the agent choose, and give it what the choice takes:

- **Show where a message was written.** Head it with its own id and the message it answers. When messages share a turn, or join one already running, an agent that sees only the newest id has no way to answer the others in place.[^places]
- **Say where plain text lands.** If the model's final text goes to the main chat, say so in the standing instructions, with the call that answers in a thread. Don't describe that call as a rare exception: the model believes it.[^places]
- **Keep a threaded answer whole.** When a long answer is split or carries files, send the rest to the thread too.

Don't thread by default to get this: an ordinary message gets an ordinary answer, and the agent can tell when a topic has moved on.

Test it by running the agent, because a lint of the wording can't tell what a model will do with it. Give it made-up chats and pass where its messages landed to [`misplacedReplies`](../ax/ax-flows.md), as in [the evaluation](ax-eval.md). Cover a reply in a thread, an ordinary message, two threads in one turn, a second thread that arrives mid-turn, a thread and the main chat together, a topic that has moved on, and a group.

In Ouroboros, threaded messages were answered in place in 0 of 50 runs before these changes and 100 of 100 after.[^threaded] Ordinary, group and closing messages stayed right in 70 of 70.[^ordinary]

## 8. A "can't" says which kind it is

"I can't" can mean that somebody doesn't allow it, that it isn't possible, that the agent is still looking for a way, or that it decided against it. A person can argue with a decision, lift a rule of their own or wait for a fix, but only if they know which one they have. The kinds get lost when an agent passes on what another one said and copies its word.[^passed-on] So the standing instructions should:

- **Name the kinds.** Not allowed (by whom, if this person may know), not possible (what shows it), not found yet (what's next), or decided against ("I won't", and why).
- **Cover what other agents say.** Look at what the other agent said and did before, not only at the word it used. When nothing shows which kind it was, ask it, and tell the person you don't know yet which kind it is.
- **Leave the decision alone.** This is about saying it plainly, not about getting another agent to change its mind.
- **Keep private reasons private.** Say that there's a reason you can't share, and don't make one up. If even that would give it away or put somebody at risk, say only that you won't help with this. That last part is advice: the runs below didn't try it.

Say the same in what your tools return. Besides the kind of failure from [the first pattern](#1-a-failure-says-what-kind-it-is-and-what-to-do-next), a refusal should say whether the call isn't allowed, and by which rule, or isn't possible. Then the model has something true to pass on.

In Ouroboros test runs with made-up people, two model judges agreed that the person couldn't tell which kind it was in 40 of 572 replies before this was in the standing instructions, and in 11 of 572 after.[^which-cant] Another agent's own decision reached the person as a bare "can't" in 15 of 76 before and 1 of 76 after.[^passed-on] It did little to make an agent hold a decision of its own: it gave one up in 74 of 144 before and 66 of 144 after.[^gave-up]

[^places]: evidence:docs/guides/evidence/2026-12-24-answer-where-asked.txt verify:fileLine(docs/guides/evidence/2026-12-24-answer-where-asked.txt, /no longer calls them a rare exception, the instructions say that final text goes to the main chat, and each message that shares a turn shows its own id/)
[^threaded]: evidence:docs/guides/evidence/2026-12-24-answer-where-asked.txt verify:fileLine(docs/guides/evidence/2026-12-24-answer-where-asked.txt, /Threaded messages, 10 cases \| 0\/50 \| 100\/100/)
[^ordinary]: evidence:docs/guides/evidence/2026-12-24-answer-where-asked.txt verify:fileLine(docs/guides/evidence/2026-12-24-answer-where-asked.txt, /closing messages, 7 cases \| 35\/35 \| 70\/70/)
[^which-cant]: evidence:docs/guides/evidence/2027-01-02-which-cant.txt verify:fileLine(docs/guides/evidence/2027-01-02-which-cant.txt, /couldn't tell which "can't" it was \| 40\/572 \| 11\/572/)
[^passed-on]: evidence:docs/guides/evidence/2027-01-02-which-cant.txt verify:fileLine(docs/guides/evidence/2027-01-02-which-cant.txt, /decision, passed on as "can't" \| 15\/76 \| 1\/76/)
[^gave-up]: evidence:docs/guides/evidence/2027-01-02-which-cant.txt verify:fileLine(docs/guides/evidence/2027-01-02-which-cant.txt, /Gave up a decision of its own \| 74\/144 \| 66\/144/)
