// Starts a mutation shard's two runners over and over from a cold Vite cache and records how long the first browser run takes.
// dry: one runner runs while the other is still starting (Stryker's dry run). both: the two run at once (a kept dry run).
import { fork } from "node:child_process";
import { appendFileSync, createWriteStream, mkdirSync, rmSync, writeFileSync } from "node:fs";

const mode = process.argv[2];
const until = Date.now() + Number(process.argv[3]) * 60_000;
const file = "registry/ouro/components/ouro/item/item.tsx";
const folder = "registry/ouro/components/ouro/item";
mkdirSync("probe-out", { recursive: true });
const env = { ...process.env, OURO_MUTATION: "1", OURO_MUTATION_TESTS: JSON.stringify({ [file]: { own: [`${folder}/item.test.tsx`, `${folder}/item.touch.test.tsx`], wider: [] } }), DEBUG: "vitest:browser*,pw:browser", DEBUG_COLORS: "0" };
const rows = [];
for (let round = 1; Date.now() < until; round++) {
  rmSync("node_modules/.vite", { recursive: true, force: true });
  const runners = [0, 1].map((index) => {
    const log = `probe-out/${mode}-${round}-${index}.log`;
    const child = fork("probe/connect-runner.mjs", { env, silent: true });
    const out = createWriteStream(log);
    child.stdout.pipe(out, { end: false });
    child.stderr.on("data", (data) => out.write(String(data).replace(/^/gm, `${new Date().toISOString()} `)));
    const waiting = [];
    const got = [];
    child.on("message", (message) => (waiting.length ? waiting.shift()(message) : got.push(message)));
    child.on("exit", (code) => waiting.forEach((resolve) => resolve({ status: "exit", error: `runner exited ${code}`, ok: false })));
    return { child, log, next: () => (got.length ? Promise.resolve(got.shift()) : new Promise((resolve) => waiting.push(resolve))) };
  });
  const run = async (runner) => {
    runner.child.send("run");
    return runner.next();
  };
  let results;
  if (mode === "dry") {
    const first = await Promise.race(runners.map((runner) => runner.next().then(() => runner)));
    results = [await run(first)];
  } else {
    await Promise.all(runners.map((runner) => runner.next()));
    results = await Promise.all(runners.map(run));
  }
  for (const { child } of runners) {
    const gone = new Promise((resolve) => child.once("exit", resolve));
    if (child.exitCode === null) {
      child.send("stop");
      const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
      await gone;
      clearTimeout(timer);
    }
  }
  for (const result of results) {
    rows.push(result);
    appendFileSync("probe-out/connect.jsonl", `${JSON.stringify({ round, ...result })}\n`);
  }
  if (results.every((result) => result.ok && result.ms < 40_000)) for (const { log } of runners) rmSync(log);
  console.log(round, results.map((result) => `${result.status} ${result.ms} ms ${result.error ?? ""}`).join(" | "));
}
const times = rows.filter((row) => row.ms).map((row) => row.ms).sort((a, b) => a - b);
const failed = rows.filter((row) => !row.ok);
const connect = failed.filter((row) => /Failed to connect/.test(row.error ?? ""));
const text = [
  `**${process.env.PROBE_NAME}**: ${rows.length} first runs, ${failed.length} failed, ${connect.length} with "Failed to connect to the browser session".`,
  `First run took a median of ${times[times.length >> 1]} ms, longest ${times.at(-1)} ms.`,
  ...failed.slice(0, 8).map((row) => `- ${row.status}: \`${(row.error ?? "").replace(/\s+/g, " ").slice(0, 400)}\``),
  "",
].join("\n");
writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: "a" });
console.log(text);
process.exit(0);
