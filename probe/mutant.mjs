// Runs real "mutants" of Item through the mutation runner, some with the browser killed, and records each status.
import { fork, execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = "registry/ouro/components/ouro/item/item.tsx";
const folder = "registry/ouro/components/ouro/item";
if (process.argv[2] === "child") {
  const { VitestBrowserRunner } = await import("../scripts/mutation/plugins.mjs");
  const { kind, timeout } = JSON.parse(process.argv[3]);
  const runner = new VitestBrowserRunner({ info() {}, debug() {} });
  let from = Date.now();
  let firstFrom;
  await runner.init();
  process.send({ step: "init", ms: Date.now() - from });
  const run = async (step, id, limit = 170_000) => {
    from = Date.now();
    firstFrom ??= from;
    const result = await runner.mutantRun({ activeMutant: { id, fileName: `${process.cwd()}/${file}` }, timeout: limit });
    process.send({ step, id, status: result.status, ms: Date.now() - from, tests: result.nrOfTests, killedBy: result.killedBy?.length, why: (result.errorMessage ?? result.failureMessage)?.replace(/\s+/g, " ").slice(0, 700) });
  };
  const kill = () => {
    let count = 0;
    for (const line of execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n")) {
      if (!/headless.shell|chrome/.test(line) || / --type=/.test(line) || /node /.test(line)) continue;
      try { process.kill(Number.parseInt(line, 10), "SIGKILL"); count++; } catch {}
    }
    process.send({ step: "killed browsers", ms: 0, tests: count });
  };
  // When the first page asks for the mutant, for a runner that has the call.
  let asked;
  let hook;
  Object.defineProperty(globalThis, "__ouroMutant", { configurable: true, get: () => hook, set: (value) => { hook = typeof value === "function" ? () => { asked ??= Date.now(); return value(); } : value; } });
  const renderers = (signal) => {
    let count = 0;
    for (const line of execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n")) {
      if (!/headless.shell|chrome/.test(line) || !/ --type=renderer/.test(line)) continue;
      try { process.kill(Number.parseInt(line, 10), signal); count++; } catch {}
    }
    return count;
  };
  if (kind === "cold") {
    await run("first", "none", timeout);
    process.send({ step: "first page asked after", ms: asked ? asked - firstFrom : undefined });
    process.exit(0);
  }
  if (kind === "no-page") {
    // Every page's process stops as soon as it starts, so no page can connect.
    const timer = setInterval(() => renderers("SIGSTOP"), 50);
    await run("page stopped", "none", timeout);
    clearInterval(timer);
    process.send({ step: "continued pages", tests: renderers("SIGCONT") });
    await run("after", "none").catch((error) => process.send({ step: "after", status: "rejected", why: error.message }));
    process.exit(0);
  }
  await run("before", "none");
  if (kind === "crash-once") {
    const timer = setTimeout(() => process.send({ step: "killed renderers", tests: renderers("SIGKILL") }), 2500);
    await run("mutant", "slow", timeout);
    clearTimeout(timer);
    await run("after", "none").catch((error) => process.send({ step: "after", status: "rejected", why: error.message }));
    process.exit(0);
  }
  if (kind === "lost-running" || kind === "lost-twice") {
    const timer = setInterval(kill, 2500);
    if (kind === "lost-running") setTimeout(() => clearInterval(timer), 3000);
    await run("mutant", "slow", timeout);
    clearInterval(timer);
  } else if (kind === "lost-idle") {
    kill();
    await new Promise((done) => setTimeout(done, 1000));
    await run("mutant", "none", timeout);
  } else await run("mutant", kind, timeout);
  await run("after", "none").catch((error) => process.send({ step: "after", status: "rejected", why: error.message }));
  await Promise.race([runner.dispose(), new Promise((done) => setTimeout(done, 10_000))]);
  process.exit(0);
}

const source = readFileSync(file, "utf8");
const at = "export function Item(props: ItemProps): JSX.Element {\n";
if (!source.includes(at)) throw new Error("Item moved");
writeFileSync(file, source.replace(at, `const probeMutant = (globalThis as { __stryker__?: { activeMutant?: string } }).__stryker__?.activeMutant;
if (probeMutant === "load-hang") for (;;);
if (probeMutant === "load-throw") throw new Error("the mutant threw while loading");
${at}  if (probeMutant === "hang") for (;;);
  if (probeMutant === "slow") for (const until = performance.now() + 200; performance.now() < until; );
  if (probeMutant === "memory") for (const hog: number[][] = []; ; ) hog.push(new Array<number>(1_000_000).fill(hog.length + 0.5));
  if (probeMutant === "unhandled") setTimeout(() => { throw new Error("the mutant threw later"); });
  if (probeMutant === "render-throw") throw new Error("the mutant threw while rendering");
  if (probeMutant === "navigate") location.href = "about:blank";
  if (probeMutant === "navigate-top") window.top!.location.href = "about:blank";
`));
mkdirSync("probe-out", { recursive: true });
const cases = [
  ["no-page", 20_000], ["hang", 20_000], ["memory", 150_000], ["memory", 150_000], ["memory", 25_000], ["crash-once", 60_000], ["crash-once", 60_000],
  ["lost-running", 60_000], ["lost-running", 60_000], ["lost-running", 17_000], ["lost-twice", 60_000], ["navigate-top", 60_000], ["render-throw", 20_000], ["none", 20_000],
];
const table = [`### ${process.env.PROBE_NAME}`, "", "| Mutant | Limit | Step | Status | ms | Why |", "| --- | --- | --- | --- | --- | --- |"];
const one = async (kind, timeout) => {
  const env = { ...process.env, OURO_MUTATION: "1", OURO_MUTATION_TESTS: JSON.stringify({ [file]: { own: [`${folder}/item.test.tsx`, `${folder}/item.touch.test.tsx`], wider: [] } }) };
  const child = fork(fileURLToPath(import.meta.url), ["child", JSON.stringify({ kind, timeout })], { env, stdio: ["ignore", "ignore", "inherit", "ipc"] });
  const row = (data) => {
    appendFileSync("probe-out/mutants.jsonl", `${JSON.stringify({ kind, timeout, ...data })}\n`);
    const line = `| ${kind} | ${timeout} | ${data.step} | ${data.status ?? ""} | ${data.ms ?? ""} | ${(data.why ?? (data.tests === undefined ? "" : `${data.tests} tests`)).replaceAll("|", "/")} |`;
    table.push(line);
    console.log(line);
  };
  child.on("message", row);
  const timer = setTimeout(() => child.kill("SIGKILL"), 420_000);
  await new Promise((done) => child.on("exit", (code, signal) => { if (code !== 0) row({ step: `runner exited ${code ?? signal}` }); done(); }));
  clearTimeout(timer);
};
if (false) {
  while (cases.length) {
    rmSync("node_modules/.vite", { recursive: true, force: true });
    rmSync("node_modules/.vite-mutation", { recursive: true, force: true });
    await Promise.all(cases.splice(0, 2).map((entry) => one(...entry)));
  }
} else for (const entry of cases) {
  await one(...entry);
  try { execFileSync("pkill", ["-KILL", "-f", "headless.shell"]); } catch {}
}
writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${table.join("\n")}\n`, { flag: "a" });
