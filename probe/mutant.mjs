// Runs real "mutants" of Item through the mutation runner, some with the browser killed, and records each status.
import { fork, execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const file = "registry/ouro/components/ouro/item/item.tsx";
const folder = "registry/ouro/components/ouro/item";
if (process.argv[2] === "child") {
  const { VitestBrowserRunner } = await import("../scripts/mutation/plugins.mjs");
  const { kind, timeout } = JSON.parse(process.argv[3]);
  const runner = new VitestBrowserRunner({ info() {}, debug() {} });
  let from = Date.now();
  await runner.init();
  process.send({ step: "init", ms: Date.now() - from });
  const run = async (step, id, limit = 170_000) => {
    from = Date.now();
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
  await run("before", "none");
  if (kind === "lost-running") {
    const timer = setTimeout(kill, 1500);
    await run("mutant", "slow", timeout);
    clearTimeout(timer);
  } else if (kind === "lost-idle") {
    kill();
    await new Promise((done) => setTimeout(done, 1000));
    await run("mutant", "none", timeout);
  } else await run("mutant", kind, timeout);
  await run("after", "none");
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
  if (probeMutant === "unhandled") setTimeout(() => { throw new Error("the mutant threw later"); });
  if (probeMutant === "render-throw") throw new Error("the mutant threw while rendering");
  if (probeMutant === "navigate") location.href = "about:blank";
  if (probeMutant === "navigate-top") window.top!.location.href = "about:blank";
`));
mkdirSync("probe-out", { recursive: true });
const cases = [
  ["none", 20_000], ["render-throw", 20_000], ["load-throw", 20_000], ["unhandled", 20_000], ["hang", 20_000], ["hang", 170_000], ["load-hang", 20_000], ["load-hang", 170_000],
  ["navigate", 60_000], ["navigate-top", 60_000], ["lost-running", 170_000], ["lost-running", 170_000], ["lost-running", 170_000], ["lost-idle", 170_000],
];
const table = [`### ${process.env.PROBE_NAME}`, "", "| Mutant | Limit | Step | Status | ms | Why |", "| --- | --- | --- | --- | --- | --- |"];
for (const [kind, timeout] of cases) {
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
  try { execFileSync("pkill", ["-KILL", "-f", "headless.shell"]); } catch {}
}
writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${table.join("\n")}\n`, { flag: "a" });
