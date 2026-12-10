import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { cpus } from "node:os";
import { maxLoadWorkers, withLoad, loadWorkersRemain } from "./load.mjs";

const [target, mode, repeatsArgument = "20", perRunArgument = "300"] = process.argv.slice(2);
const repeats = Number(repeatsArgument);
const perRunSeconds = Number(perRunArgument);

// Each target is one command per run; a run counts as a pass only on exit 0.
const targets = {
  "findopen-chromium": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-chromium", "--retry=0", "registry/ouro/components/ouro/message/message-list.find-open.test.tsx"] },
  "storyopen-chromium": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-chromium", "--retry=0", "test/find-open-anchor.test.tsx", "test/find-open-find-only.test.tsx"] },
  "findheld-chromium": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-chromium", "--retry=0", "registry/ouro/components/ouro/message/message-list.find-held.test.tsx"] },
  "findpre-chromium": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-chromium", "--retry=0", "registry/ouro/components/ouro/message/message-list.find-preloaded.test.tsx"] },
  "storyanchor-chromium": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-chromium", "--retry=0", "test/find-open-anchor.test.tsx"] },
  "storyfindonly-chromium": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-chromium", "--retry=0", "test/find-open-find-only.test.tsx"] },
  "firstframe-chromium": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-chromium", "--retry=0", "test/first-frame.test.tsx", "-t", "ConversationFind/|MessageList/OpenedAtMessage"] },
  "findopen-webkit": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "registry/ouro/components/ouro/message/message-list.find-open.test.tsx"] },
  "storyopen-webkit": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "test/find-open-anchor.test.tsx", "test/find-open-find-only.test.tsx"] },
  "findheld-webkit": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "registry/ouro/components/ouro/message/message-list.find-held.test.tsx"] },
  "findpre-webkit": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "registry/ouro/components/ouro/message/message-list.find-preloaded.test.tsx"] },
  "storyanchor-webkit": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "test/find-open-anchor.test.tsx"] },
  "storyfindonly-webkit": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "test/find-open-find-only.test.tsx"] },
  "firstframe-webkit": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "test/first-frame.test.tsx", "-t", "ConversationFind/|MessageList/OpenedAtMessage"] },
  // #4477: the Menu story's Actions opener opens no overlay in WebKit.
  "4477": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "test/theme-tokens.test.tsx", "-t", "Menu/Playground"] },
  // #4641: a demo's data-site-demo-ready never arrives in WebKit on the local Pages server. One invocation repeats the
  // whole spec, so the site is built once; traces of a failure (console, requests) stay under test-results/.
  "4641": { runs: 1, command: ["pnpm", "exec", "playwright", "test", "--project", "site-webkit", "--retries=0", `--repeat-each=${repeats}`, "--trace=retain-on-failure", "site/e2e/demos.spec.ts"] },
  // #5543: the Toaster's stack never moves to the top in WebKit after two Tab presses under a held clock.
  "5543": { runs: repeats, command: ["pnpm", "exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "registry/ouro/components/ouro/toast/toaster.test.tsx", "-t", "falls to nothing after it has rested"] },
};
const spec = targets[target];
if (!spec || !["unloaded", "loaded"].includes(mode)) {
  console.error("usage: node scripts/probe-flake.mjs <4477|4641|5543> <unloaded|loaded> [repeats] [seconds per run]");
  process.exit(2);
}

function runOnce() {
  const started = Date.now();
  return new Promise((resolve) => {
    const [program, ...rest] = spec.command;
    const child = spawn("timeout", ["-k", "10", String(perRunSeconds), program, ...rest], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "true" } });
    let out = "";
    child.stdout.on("data", (chunk) => void (out += chunk));
    child.stderr.on("data", (chunk) => void (out += chunk));
    child.on("exit", (code) => resolve({ code, seconds: (Date.now() - started) / 1000, out }));
  });
}

async function loop() {
  const results = [];
  for (let n = 1; n <= spec.runs; n += 1) {
    const result = await runOnce();
    const hung = result.code === 124 || result.code === 137;
    const status = result.code === 0 ? "pass" : hung ? "HANG" : "fail";
    console.log(`${target} ${mode} run ${n}/${spec.runs}: ${status} in ${result.seconds.toFixed(1)} s (exit ${result.code})`);
    const lines = result.out.split("\n");
    if (result.code !== 0) console.log(`--- last 60 lines (run ${n}) ---\n${lines.slice(-60).join("\n")}\n---`);
    else console.log(lines.filter((line) => /\b\d+ (passed|failed|flaky)\b/.test(line)).join("\n"));
    results.push({ status, out: result.out });
  }
  const count = (status) => results.filter((result) => result.status === status).length;
  const total = (word) => results.reduce((sum, result) => sum + Number(new RegExp(`(\\d+) ${word}\\b`).exec(result.out)?.[1] ?? 0), 0);
  const summary = `#${target} ${mode}: ${spec.runs} invocation(s) on ${cpus().length} cpus; pass ${count("pass")}, fail ${count("fail")}, hang ${count("HANG")}; tests passed ${total("passed")}, failed ${total("failed")}`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
}

if (mode === "loaded") {
  const workers = maxLoadWorkers();
  console.log(`load: ${workers} busy workers on ${cpus().length} cpus`);
  await withLoad(loop, { workers, seconds: spec.runs * perRunSeconds + 60 });
  console.log(`load workers remain after the run: ${await loadWorkersRemain()}`);
} else {
  await loop();
}
