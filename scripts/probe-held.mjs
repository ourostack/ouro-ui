// Probe (never merged): repeats one held flake's test, quiet or under CPU load, and reports counts.
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { maxLoadWorkers, withLoad } from "./load.mjs";

const vitest = (project, file, name) => ["pnpm", "exec", "vitest", "run", "--project", project, "--retry=0", file, "-t", name];
const hx = "registry/ouro/components/ouro/";
const targets = {
  6996: vitest("site", "site/src/docs/calendar-demo.test.tsx", "when the footer grows after the first scroll"),
  2730: vitest("ouro-webkit", "test/patterns.test.tsx", "deletes the account only once the person confirms"),
  2183: vitest("ouro-webkit", `${hx}message/message-list.windowing.test.tsx`, "for a message deleted above them in the frame"),
  2003: vitest("ouro-chromium", `${hx}composer/composer.test.tsx`, "grows as the person writes, up to maxRows"),
  1830: vitest("ouro-webkit", `${hx}combobox/combobox.test.tsx`, "draws its list above the dialog it sits in"),
  1708: vitest("ouro-webkit", `${hx}conversation-list/conversation-list.test.tsx`, "opens a row's menu beside it from the row's own"),
  1475: vitest("ouro-webkit", `${hx}message/message-list.windowing.test.tsx`, "walks up past the messages first drawn with the Up arrow"),
  904: vitest("ouro-webkit", `${hx}emoji-picker/emoji-picker.test.tsx`, "shows the name of the emoji in focus"),
  1464: ["pnpm", "exec", "playwright", "test", "--project", "chromium", "--project", "webkit", "--retries=0", "--workers=1", "--repeat-each=25", "registry/ouro/e2e/ouro/message-list.spec.ts", "-g", "Older history drawn"],
};
const [target, mode, minutesArgument = "35"] = process.argv.slice(2);
const command = targets[target];
if (!command) throw new Error(`no target ${target}`);
const perRun = target === "1464" ? 2400 : 300;
const until = Date.now() + Number(minutesArgument) * 60_000;
mkdirSync("probe-out", { recursive: true });

const runOnce = () =>
  new Promise((resolve) => {
    const started = Date.now();
    const child = spawn("timeout", ["-k", "10", String(perRun), ...command], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "true" } });
    let out = "";
    child.stdout.on("data", (chunk) => void (out += chunk));
    child.stderr.on("data", (chunk) => void (out += chunk));
    child.on("exit", (code) => resolve({ code, seconds: (Date.now() - started) / 1000, out }));
  });

async function loop() {
  let runs = 0, bad = 0, passed = 0, failed = 0;
  do {
    const { code, seconds, out } = await runOnce();
    runs += 1;
    const plain = out.replace(/\u001b\[[0-9;]*m/g, "");
    const tests = plain.split("\n").filter((line) => /^\s*Tests\s/.test(line) || /^\s*\d+ (passed|failed)/.test(line)).join(" | ").trim();
    passed += Number(/(\d+) passed/.exec(tests)?.[1] ?? 0);
    failed += Number(/(\d+) failed/.exec(tests)?.[1] ?? 0);
    console.log(`#${target} ${mode} ${runs}: exit ${code} in ${seconds.toFixed(1)} s; ${tests}`);
    if (code !== 0) {
      bad += 1;
      writeFileSync(`probe-out/${target}-${mode}-${runs}.log`, plain);
      if (bad < 4) console.log(plain.split("\n").slice(-80).join("\n"));
      if (bad === 8) break;
    }
  } while (Date.now() < until);
  const summary = `#${target} ${mode}: ${runs} invocations on ${cpus().length} cpus, ${bad} not clean; tests passed ${passed}, failed ${failed}`;
  console.log(`SUMMARY ${summary}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}
if (mode === "loaded") await withLoad(loop, { workers: maxLoadWorkers(), seconds: Number(minutesArgument) * 60 + perRun + 60 });
else await loop();
