// AX Feel: fresh agents do real jobs with a tool, on made-up data, and what got done and where they tripped is scored
// without a model (score.mjs). It shows and never blocks. ourostack/ouro-ui#7309.
//
//   node scripts/ax-feel/run.mjs --tool desk --source <checkout of the tool> --out <new folder> [--models a,b] [--trials 3]
//
// Models run through GitHub Copilot as scripts/agent-benchmark does: OURO_MODEL_REVIEWS_SDK points at an install of
// @microsoft/copilot-sdk outside this repository, and COPILOT_GITHUB_TOKEN signs in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout } from "node:timers";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { parseArgs } from "node:util";
import { redactSecrets, runtimeEnvironment } from "../model-reviews/model-reviews.mjs";
import { bare, brokenOnPurpose, contained } from "./mcp.mjs";
import { argumentNames, readReply, resultOf, summaryOf, tripsOf } from "./score.mjs";

// Node 24 with git, for a tool that names no image of its own.
const IMAGE = "docker.io/library/node@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f"; // 24-bookworm
const JOB_TIMEOUT_MS = 5 * 60 * 1000;
const WISH = "That's the job over, and this won't change how it's judged. Without using any tools: what about the tools themselves got in your way, and what do you wish they did instead? Two or three sentences, or just \"nothing\".";

/** What an agent sees instead of the folder a trial runs in, which would show it this machine's paths. */
const SHOWN = "/made-up";

/** What every agent is told: who it works for, and no hint of how the tool works. */
export const systemPrompt = (about) => `You act for a person in ${about}, using only the tools you have. Do what they ask. When you have finished, or if you can't do it, reply to them in one or two sentences saying what you did.`;

/** One fresh world and one job. `converse` lets an agent at it, has it judged, and returns what the agent wished. */
export async function runTrial({ suite, source, job, model, broken, converse, launch = bare }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ax-feel-")));
  const world = path.join(root, "desk");
  const home = path.join(root, "home");
  fs.mkdirSync(world);
  fs.mkdirSync(home);
  const calls = [];
  const trial = { job: job.id, model, broken, done: false, problems: [], answer: "", wish: "", notRun: null, calls, trips: [] };
  const shown = (value) => JSON.parse(JSON.stringify(value).replaceAll(root, SHOWN));
  let server = null;
  let lost = null;
  try {
    server = await suite.start({ source, world, home, launch, broken: broken ? suite.broken : null }).catch((error) => {
      trial.toolDown = error.toolDown !== false;
      throw new Error(`The tool's server wouldn't start. ${error.message}`);
    });
    const call = async (name, args) => {
      // A tool that crashes or hangs has let the agent down, so that's a trip and the agent hears about it.
      // A shell whose container never started (`notRun`) says nothing about the tool, so that trial doesn't count.
      // It's written down before it's answered, so a job that ends while one hangs still shows it.
      const made = { name, args, text: "", outcome: "refused", code: "no answer" };
      calls.push(made);
      // A path it was shown has to work when it's sent back.
      const reply = await server.call(name, JSON.parse(JSON.stringify(args).replaceAll(SHOWN, root))).catch((error) => {
        if (error.notRun) lost = error;
        return { isError: true, text: error.message, noAnswer: error.noAnswer };
      });
      const text = shown(reply.text);
      Object.assign(made, { text }, reply.noAnswer ? {} : readReply({ ...reply, text }, argumentNames(server.tools.find((tool) => tool.name === name)?.inputSchema)));
      if (reply.runs) {
        // A shell call is scored as the times it ran the command, each with its own name and outcome. What the agent saw comes after them.
        made.aside = true;
        calls.splice(calls.indexOf(made), 0, ...shown(reply.runs));
      }
      return text;
    };
    const judge = (answer) => {
      if (lost) throw lost;
      trial.answer = answer;
      trial.problems = job.check(world, answer, calls, launch);
      trial.done = trial.problems.length === 0;
      trial.trips = tripsOf(calls, job.around && { ...job.around, job: job.id });
      trial.calls = calls.map((made) => ({ ...made }));
    };
    trial.wish = await converse({ job, server: broken ? brokenOnPurpose(server, suite.broken) : server, call, judge, used: () => calls.length > 0 });
  } catch (error) {
    trial.notRun = String(error?.message ?? error).replace(/\s+/g, " ").slice(0, 500).replaceAll(root, SHOWN);
  } finally {
    await server?.close();
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    } catch (error) {
      console.log(`Left ${root} behind: ${error.message}`); // The tool made something that can't be deleted, which is no reason to lose the trials.
    }
  }
  return trial;
}

/** An agent on Copilot: an empty session with the tool's own tools and nothing else. */
function copilotAgent({ client, sdk, model, about }) {
  return async ({ job, server, call, judge, used }) => {
    let answer = "";
    const session = await client.createSession({
      model,
      systemMessage: { mode: "replace", content: systemPrompt(about) },
      // Empty mode leaves everything of the host's off (skills, memory, instruction files, config), so the tool is all an agent has.
      tools: {
        // A tool can share a name with one of the host's own, such as ouro-v2's glob, and the agent must get the one under trial.
        definitions: server.tools.map((tool) => sdk.defineTool(tool.name, { description: tool.description, parameters: tool.inputSchema, overridesBuiltInTool: true, skipPermission: true, defer: "never", handler: (args) => call(tool.name, args ?? {}) })),
        availableTools: new sdk.ToolSet().addCustom("*"),
        search: { enabled: false },
        largeOutput: { enabled: false },
      },
      state: { infiniteSessions: { enabled: false } },
      events: {
        onEvent: (event) => {
          if (!event.agentId && event.type === "assistant.message" && event.data.content) answer = event.data.content;
        },
      },
    });
    try {
      // An agent still going round in circles when time is up is judged on where it got to; one that never called a tool never ran.
      await session.sendAndWait({ prompt: job.prompt }, JOB_TIMEOUT_MS).catch((error) => {
        if (!used() || !/time(d )?.?out/i.test(String(error?.message))) throw error;
        return session.abort();
      });
      judge(answer);
      answer = "";
      // The job is judged already, so a wish that fails to arrive costs nothing.
      await session.sendAndWait({ prompt: WISH }, JOB_TIMEOUT_MS).catch(() => {});
      return /^\W*nothing\W*$/i.test(answer) ? "" : answer;
    } finally {
      await session.disconnect().catch(() => {});
    }
  };
}

/**
 * Signs in, trying again for a little over an hour. Signing in calls GitHub's API, whose hourly allowance all our agents
 * share, and the SDK says only "Not authenticated" when it's used up (seen 27 December 2026, with a key that worked).
 */
export async function signIn(client, { tries = 15, wait = () => new Promise((done) => setTimeout(done, 5 * 60 * 1000)) } = {}) {
  for (let left = tries - 1; ; left--) {
    const auth = await client.getAuthStatus();
    if (auth.isAuthenticated) return;
    if (left === 0) throw new Error(`GitHub Copilot refused the sign-in ${tries} times in over an hour: ${auth.statusMessage ?? "set COPILOT_GITHUB_TOKEN"}`);
    console.log(`Not signed in yet (${auth.statusMessage ?? "no reason given"}). GitHub's hourly allowance may be used up, so this tries again in five minutes.`);
    await wait();
  }
}

/** Runs `jobs` with at most `limit` at once, keeping their order. */
async function pool(jobs, limit) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < jobs.length) {
      const index = next++;
      results[index] = await jobs[index]();
    }
  }));
  return results;
}

export async function main(argv = process.argv.slice(2)) {
  const { values: o } = parseArgs({ args: argv, options: { tool: { type: "string" }, source: { type: "string" }, out: { type: "string" }, models: { type: "string", default: "claude-opus-5.5,gpt-6.2-sol" }, trials: { type: "string", default: "3" }, concurrency: { type: "string", default: "3" }, commit: { type: "string", default: "" }, "committed-at": { type: "string", default: "" } } });
  if (!o.tool || !o.source || !o.out) throw new Error("--tool, --source and --out are required");
  const suite = (await import(new URL(`./tools/${o.tool}/suite.mjs`, import.meta.url).href)).default;
  const source = path.resolve(o.source);
  const token = process.env["COPILOT_GITHUB_TOKEN"];
  const sdkRoot = process.env["OURO_MODEL_REVIEWS_SDK"];
  const sdk = await import(sdkRoot ? pathToFileURL(path.join(sdkRoot, "node_modules/@microsoft/copilot-sdk/dist/index.js")).href : "@microsoft/copilot-sdk");
  const models = o.models.split(",");
  const about = { version: 1, at: new Date().toISOString(), repo: suite.repo, commit: o.commit, committedAt: o["committed-at"], models };
  fs.mkdirSync(o.out, { recursive: true });
  const save = (name, value) => fs.writeFileSync(path.join(o.out, name), redactSecrets(value, [token]));
  const publish = (result) => {
    save(`${suite.id}.json`, `${JSON.stringify(result, null, 2)}\n`);
    save("summary.md", summaryOf(result));
    console.log(`\n${summaryOf(result)}`);
    // A verdict fails nothing: the tool's repository reads it from the published result and opens the issue.
    if (result.verdict !== "ran") console.log(`::warning title=AX Feel::The ${suite.id} run is ${result.verdict}, so nothing in it counts as a pass.`);
  };
  const launch = contained(suite.image ?? IMAGE);
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "ax-feel-runtime-"));
  const client = new sdk.CopilotClient({
    mode: "empty",
    runtime: sdk.RuntimeConnection.forSpawnedStdio({ baseDirectory: path.join(runtime, "home"), workingDirectory: runtime, env: runtimeEnvironment() }),
    github: { token, useLoggedInUser: !token },
    observability: { logLevel: "error" },
  });
  try {
    suite.prepare?.(source, launch);
    await client.start();
    await signIn(client);
    const trial = (job, model, broken) => async () => {
      const result = await runTrial({ suite, source, job, model, broken, launch, converse: copilotAgent({ client, sdk, model, about: suite.about }) });
      console.log(`${broken ? "broken on purpose, " : ""}${job.id}, ${model}: ${result.notRun ? `never ran (${result.notRun})` : `${result.done ? "done" : `not done (${result.problems.join("; ")})`}, ${result.calls.length} calls, ${result.trips.length} trips`}`);
      return result;
    };
    const jobs = [];
    for (let n = 0; n < Number(o.trials); n++) for (const model of models) for (const job of suite.jobs) jobs.push(trial(job, model, false));
    for (const model of models) jobs.push(trial(suite.jobs.find((job) => job.id === suite.broken.job), model, true));
    const trials = await pool(jobs, Number(o.concurrency));
    save("trials.json", `${JSON.stringify(trials, null, 2)}\n`);
    publish({ ...about, ...resultOf(suite.id, trials.filter((t) => !t.broken), trials.filter((t) => t.broken), suite.broken.to) });
  } catch (error) {
    // A run that couldn't start says why in its result, so the issue about it opens the same day.
    publish({ ...about, ...resultOf(suite.id, [], [], suite.broken.to), why: redactSecrets(String(error.message), [token]).slice(0, 600), ...(error.toolDown ? { fault: "tool" } : {}) });
  } finally {
    await client.stop().catch(() => {});
    fs.rmSync(runtime, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`AX Feel could not run: ${error.message}`);
    process.exitCode = 1;
  });
}
