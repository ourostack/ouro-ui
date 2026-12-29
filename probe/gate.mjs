// The whole mutation gate over a small change to Item: once as it is, once with every browser killed in the middle, then again from the kept results.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const file = "registry/ouro/components/ouro/item/item.tsx";
let text = readFileSync(file, "utf8");
for (const [from, to] of [
  ["const pressable = !linked && onSelect !== undefined;", "const pressable = onSelect !== undefined && !linked;"],
  ["const interactive = linked || pressable;", "const interactive = pressable || linked;"],
  ["const choosable = pressable || (linked && selected !== undefined);", "const choosable = (linked && selected !== undefined) || pressable;"],
  ["const showChevron = linked && chevron === true;", "const showChevron = chevron === true && linked;"],
  ["const hasTrailing = Boolean(actions) || showChevron;", "const hasTrailing = showChevron || Boolean(actions);"],
]) {
  if (!text.includes(from)) throw new Error(from);
  text = text.replace(from, to);
}
writeFileSync(file, text);
const git = (...args) => execFileSync("git", ["-c", "user.name=probe", "-c", "user.email=probe@example.com", ...args], { stdio: "inherit" });
git("add", file);
git("commit", "-qm", "probe change", "--no-verify");
mkdirSync("probe-out", { recursive: true });
mkdirSync(".tmp", { recursive: true });
const out = [`### ${process.env.PROBE_NAME}`, "", "| Run | Exit | Seconds | Statuses kept | Pages stopped or browsers killed | Last lines |", "| --- | --- | --- | --- | --- | --- |"];
const gate = async (what, killer, browsers) => {
  const from = Date.now();
  const child = spawn("node", ["scripts/mutation.mjs", "HEAD^"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, OURO_MUTATION_RUNNERS: "2" } });
  let log = "";
  let killed = 0;
  const add = (data) => { log += data; process.stdout.write(data); };
  child.stdout.on("data", add);
  child.stderr.on("data", add);
  let dry;
  const pages = (signal) => {
    for (const line of execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n")) {
      if (!/headless.shell|chrome/.test(line) || !/ --type=renderer/.test(line)) continue;
      const pid = Number.parseInt(line, 10);
      if (signal === "SIGSTOP" && (seen.has(pid) || stopped.has(pid))) continue;
      if (signal === "SIGCONT" && !stopped.has(pid)) continue;
      try { process.kill(pid, signal); if (signal === "SIGSTOP") { stopped.add(pid); killed++; } } catch {}
    }
  };
  const seen = new Set();
  const stopped = new Set();
  // From the end of the first run, each new page's process stops as it starts, for 40 s: those pages never connect in time.
  const timer = killer && setInterval(() => {
    if (!existsSync(".tmp/stryker-dry-run.json")) return;
    if (!dry) {
      dry = Date.now();
      for (const line of execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n")) if (/ --type=renderer/.test(line)) seen.add(Number.parseInt(line, 10));
    }
    if (Date.now() - dry < 40_000) pages("SIGSTOP");
    else pages("SIGCONT");
  }, 50);
  let kills = 0;
  // Twice after the first run, 10 s apart, every browser is killed.
  const killTimer = browsers && setInterval(() => {
    if (!existsSync(".tmp/stryker-dry-run.json")) return;
    dry ??= Date.now();
    if (kills > 1 || Date.now() - dry < 5_000 + kills * 10_000) return;
    kills++;
    for (const line of execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n")) {
      if (!/headless.shell|chrome/.test(line) || / --type=/.test(line) || /node /.test(line)) continue;
      try { process.kill(Number.parseInt(line, 10), "SIGKILL"); killed++; } catch {}
    }
  }, 100);
  const code = await new Promise((done) => child.on("exit", done));
  clearInterval(timer);
  clearInterval(killTimer);
  writeFileSync(`probe-out/gate-${what}.log`, log);
  const counts = {};
  if (existsSync(".tmp/stryker-incremental.json")) {
    const report = JSON.parse(readFileSync(".tmp/stryker-incremental.json", "utf8"));
    writeFileSync(`probe-out/gate-${what}.json`, JSON.stringify(report));
    for (const { mutants } of Object.values(report.files)) for (const mutant of mutants) counts[mutant.status] = (counts[mutant.status] ?? 0) + 1;
  }
  out.push(`| ${what} | ${code} | ${Math.round((Date.now() - from) / 1000)} | ${JSON.stringify(counts)} | ${killed} | ${log.trim().split("\n").slice(-12).join("<br>").replaceAll("|", "/").slice(0, 2500)} |`);
};
const clear = () => { for (const name of ["stryker-incremental.json", "stryker-dry-run.json"]) rmSync(`.tmp/${name}`, { force: true }); };
clear();
await gate("pages-stopped", true);
await gate("again");
clear();
await gate("browsers-killed", false, true);
await gate("again-killed");
// A line with a mutant that fills the page's memory: `true` for the loop's condition.
writeFileSync(file, readFileSync(file, "utf8").replace("export function Item(props: ItemProps): JSX.Element {\n", (line) => `${line}  for (const hog: number[][] = []; hog.length < 1; ) hog.push(new Array<number>(1_000_000).fill(hog.length + 0.5));\n`));
git("commit", "-qam", "probe memory", "--no-verify");
clear();
await gate("memory");
const report = JSON.parse(readFileSync("probe-out/gate-memory.json", "utf8"));
for (const { mutants } of Object.values(report.files)) for (const mutant of mutants) out.push(`- memory run: ${mutant.mutatorName} \`${mutant.replacement}\`: ${mutant.status} ${(mutant.statusReason ?? "").replace(/\s+/g, " ").slice(0, 300)}`);
writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${out.join("\n")}\n`, { flag: "a" });
