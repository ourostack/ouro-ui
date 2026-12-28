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
const out = [`### ${process.env.PROBE_NAME}`, "", "| Run | Exit | Seconds | Statuses kept | Browsers killed | Last lines |", "| --- | --- | --- | --- | --- | --- |"];
const gate = async (what, killer) => {
  const from = Date.now();
  const child = spawn("node", ["scripts/mutation.mjs", "HEAD^"], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, OURO_MUTATION_RUNNERS: "2" } });
  let log = "";
  let killed = 0;
  const add = (data) => { log += data; process.stdout.write(data); };
  child.stdout.on("data", add);
  child.stderr.on("data", add);
  let dry;
  const timer = killer && setInterval(() => {
    if (!existsSync(".tmp/stryker-dry-run.json")) return;
    dry ??= Date.now();
    if (killed || Date.now() - dry < 12_000) return;
    for (const line of execFileSync("ps", ["-eo", "pid,args"], { encoding: "utf8" }).split("\n")) {
      if (!/headless.shell|chrome/.test(line) || / --type=/.test(line) || /node /.test(line)) continue;
      try { process.kill(Number.parseInt(line, 10), "SIGKILL"); killed++; } catch {}
    }
  }, 500);
  const code = await new Promise((done) => child.on("exit", done));
  clearInterval(timer);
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
await gate("undisturbed");
clear();
await gate("browsers-killed", true);
await gate("again");
writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${out.join("\n")}\n`, { flag: "a" });
