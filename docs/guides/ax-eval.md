# The Ouro AX evaluation

The X-ray says exactly whether a claim holds; only an agent evaluation says whether the claim matters ([the claims](ax-standard.md)). An Ouro AX evaluation gives real agents, each in a fresh session, a task against the interface, and a scorer that calls no model judges each run from the end state.[^method] It is how a claim enters `must`. Ouro HX's agent-usability test measures components the same way: fresh agents, a fixed task, and a scorer that makes no model calls.[^hx]

## The method

1. **A mock with made-up data.** Each run gets a fresh copy of the interface's mock, with made-up fixtures, and a guard that refuses anything else.[^mock] The runner for the first adopter, the app Ouro AX was first measured on ([decision record](../decisions/2026-10-30-ouro-ax.md)), refuses a server that does not answer as its mock.[^mock]
2. **Real agents, fresh sessions.** Each run starts a new agent session with no plugins or skills of the host, the interface's own short agent guide, and permission to run only the interface (for a CLI, a shell rule such as `shell(app)`), never approve-all.[^agent] Pass `--no-config-plugins` with that rule in prompt mode: with an allow-list the agent CLI stops approving every tool, so the host's plugin extensions are denied and the run waits until it times out for an approval nobody can give.[^hang]
3. **Tasks with an end state.** A task is a request a person would make, with a success rule over the mock's end state and the agent's answer. The first adopter's five core tasks are a read, a draft handed back to the person, a send other people see, an edit whose obvious first try fails, and waiting for a reply.[^tasks]
4. **A scorer without a model.** The scorer reads the mock's log, drafts and messages after the run, and matches the answer with patterns. It counts success, calls, wrong turns (errors, repeats, undone calls and calls the allow-list denied), recoveries, help calls, tokens and wall time.[^metrics] To see where agents got stuck, it can also pass each run's calls (each line and its exit code) and the interface's `help --json` to `frictionCounts` (ax-flows).[^friction] That counts four shapes from the calls alone: reads polling a target after an action, one-ref waits in a row, a read on each side of an action and a wait with no cursor, and help straight after a command.[^friction]
5. **Enough runs to see the difference.** Runs of the same task vary, so compare success first, then wrong turns, and treat a difference of a call or two as noise unless it holds over more runs.[^variance] For evidence that admits a claim, run each task at least three times per variant.

## Admitting a claim with it

1. Run the baseline: the interface as it is.
2. Find the failure in the runs: the call that went wrong, and why.
3. Write the claim that forbids it, and its check in `ax-xray`.
4. Fix the interface and run the same tasks again.
5. When the fix removes the failure, commit both runs' results and cite them in the claim's `evidence`.

The text-as-an-argument claim went this way: the baseline's sends and edits failed because text went in only on stdin and the allow-list refused the pipe, and with `--text` they passed.[^text]

## Publishing a run

Commit a run's `results.json` (every run's calls, answer and score) and `results.md` (the tables) as evidence, beside the claim or decision they support, as `docs/decisions/2026-10-30-ouro-ax/evidence/` does. The scorer can score saved end states again (`--rescore`), so a changed scoring rule is rerun over the same runs rather than new ones.[^rescore]

## AX Feel: a daily run on our own tools

An evaluation is run by hand, to settle one claim. AX Feel (`scripts/ax-feel/`) runs every day.[^feel-daily] Fresh agents do real jobs with one of our agent tools, on made-up data, with that tool and nothing else.[^feel-alone] For a command, that is a shell with the command in it. It keeps what got done and every place an agent tripped: a call the tool refused, a look-up that found nothing, a reply that handed it a sentence to repeat to the person,[^feel-words] and a call that worked but was sent again word for word.[^feel-trips] For a command it also keeps going round: finding the answer in the files before the command ever gave it.[^feel-round] Once the command has given everything the job asks for, a look-up that finds nothing is only the agent checking for more, and doesn't count.[^feel-more] The scorer calls no model.[^feel-scorer]

- **A finding** is the same trip, or the same job left undone, in two or more trials of one run.[^feel-finding] The tool's own repository opens an issue for it.
- **Runs also try a copy of the tool broken on purpose.**[^feel-broken] When no agent trips on that copy, the run is marked `blind`, and its lack of findings means nothing.[^feel-blind] A run where too few trials took place is marked `incomplete`.[^feel-blind]
- **It shows and never blocks:** a run ends green whatever it finds.[^feel-green]

To add a tool, write `scripts/ax-feel/tools/<tool>/suite.mjs`: how to start it on made-up data, a few jobs somebody would really ask for, each with a check of how things stand afterwards, and what to break in the broken copy. Then add it to `ax-feel.yml`, in the `tool` choices, the matrix and the repository it's checked out from. Desk's is the example for an MCP server, and `ouro-v2-cli` for a command. To try a change to a tool before it ships, start the workflow with that tool as `tool` and its branch as `ref`.

## Where the runner is

The reference runner is the first adopter's (`run.ts`, `tasks.ts`, `serve.ts`): it starts the mock, runs `copilot` per run under the locks one host shares, logs every interface call, and scores the end state.[^runner] Its method is the one above; another adopter writes its own tasks and mock, and keeps the rules: fresh sessions, only the interface allowed, a scorer that reads the end state rather than asking a model, and the results committed.

[^method]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /a fresh mock app per run, and scoring from the end state/)
[^hx]: scripts/agent-usability/README.md verify:fileLine(scripts/agent-usability/README.md, /a scorer that makes no model calls judges every result the same way/)
[^mock]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /re-checks the mock \(guard\.ts\)/)
[^agent]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /copilot --no-config-plugins --session-id <new> -s --output-format json --allow-tool 'shell\(app\)'/)
[^tasks]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /^\| T5 Wait \| "Tell me when someone replies/)
[^friction]: test:registry/ouro/ax/flows.test.mts::friction: each signal counts its shape, and the legitimate flows around it count nothing verify:testExists(registry/ouro/ax/flows.test.mts::friction: each signal counts its shape, and the legitimate flows around it count nothing)
[^metrics]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /^- \*\*Wrong turns\*\*: denied commands, plus calls that are any of/)
[^variance]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /Treat a difference of one or two calls, or under about 30% in tokens, as noise/)
[^text]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-baseline.md; evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-after-440.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-baseline.md, /\| T4 Recovery \(ambiguous verb: edit\) \| 0\/2 \|/) verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-after-440.md, /\| T4 Recovery \(ambiguous verb: edit\) \| 2\/2 \|/)
[^rescore]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /--rescore <out>/)
[^runner]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /Code: branch `probe\/eval` of the first adopter's repository, folder `probe\/ax-eval\/`/)
[^hang]: evidence:docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md verify:fileLine(docs/decisions/2026-10-30-ouro-ax/evidence/eval-method.md, /every prompt-mode run with .--allow-tool. hung after startup/)
[^feel-daily]: .github/workflows/ax-feel.yml verify:fileLine(.github/workflows/ax-feel.yml, /- cron: "37 10 \* \* \*"/)
[^feel-alone]: test:scripts/ax-feel/ax-feel.test.mjs::a stand-in agent does the job through a real server, whose environment holds no login of ours verify:testExists(scripts/ax-feel/ax-feel.test.mjs::a stand-in agent does the job through a real server, whose environment holds no login of ours) verify:fileLine(scripts/ax-feel/run.mjs, /availableTools: new sdk\.ToolSet\(\)\.addCustom/)
[^feel-trips]: test:scripts/ax-feel/ax-feel.test.mjs::AX Feel's trips: refused, and repeated word for word, but not the same call again after another verify:testExists(scripts/ax-feel/ax-feel.test.mjs::AX Feel's trips: refused, and repeated word for word, but not the same call again after another)
[^feel-words]: test:scripts/ax-feel/ax-feel.test.mjs::a reply that hands the agent a sentence for the person is a trip, and one that gives it the facts isn't verify:testExists(scripts/ax-feel/ax-feel.test.mjs::a reply that hands the agent a sentence for the person is a trip, and one that gives it the facts isn't)
[^feel-round]: test:scripts/ax-feel/ax-feel.test.mjs::going round a command is a trip only where the answer was first seen without it, and a script repeats itself as a whole verify:testExists(scripts/ax-feel/ax-feel.test.mjs::going round a command is a trip only where the answer was first seen without it, and a script repeats itself as a whole)
[^feel-more]: test:scripts/ax-feel/ax-feel.test.mjs::a look-up that finds nothing is a trip until the command has given the whole answer, and after that it's a check for more verify:testExists(scripts/ax-feel/ax-feel.test.mjs::a look-up that finds nothing is a trip until the command has given the whole answer, and after that it's a check for more)
[^feel-finding]: scripts/ax-feel/score.mjs verify:fileLine(scripts/ax-feel/score.mjs, /export const TRIALS_FOR_A_FINDING = 2;/)
[^feel-blind]: test:scripts/ax-feel/ax-feel.test.mjs::a run whose copy broken on purpose isn't caught is blind, and one whose trials never ran is incomplete, never a pass verify:testExists(scripts/ax-feel/ax-feel.test.mjs::a run whose copy broken on purpose isn't caught is blind, and one whose trials never ran is incomplete, never a pass)
[^feel-scorer]: scripts/ax-feel/score.mjs verify:fileLine(scripts/ax-feel/score.mjs, /It calls no model/)
[^feel-broken]: scripts/ax-feel/run.mjs verify:fileLine(scripts/ax-feel/run.mjs, /for \(const model of models\) jobs\.push\(trial\(suite\.jobs\.find\(\(job\) => job\.id === suite\.broken\.job\), model, true\)\)/)
[^feel-green]: .github/workflows/ax-feel.yml verify:fileLine(.github/workflows/ax-feel.yml, /^        continue-on-error: true$/)
