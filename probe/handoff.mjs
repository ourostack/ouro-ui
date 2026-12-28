// Runs hundreds of tiny test files in WebKit and Chromium side by side, over and over, and counts the runs that stop between two files.
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

const until = Date.now() + Number(process.argv[2]) * 60_000;
const files = 300;
const folder = "registry/ouro/components/ouro/button";
const names = Array.from({ length: files }, (_, index) => `${folder}/zz-handoff-${index}.test.tsx`);
names.forEach((name, index) =>
  writeFileSync(name, `import { createRoot } from "react-dom/client";\nimport { expect, test } from "vitest";\nimport { page } from "vitest/browser";\nimport { act } from "@/registry/ouro/lib/ouro/testing/act";\nimport { Button } from "@/registry/ouro/components/ouro/button/button";\ntest("handoff ${index}", async () => {\n  const host = document.body.appendChild(document.createElement("div"));\n  const root = createRoot(host);\n  await act(async () => root.render(<Button>Save</Button>));\n  await expect.element(page.getByRole("button")).toBeVisible();\n  await act(async () => root.unmount());\n  host.remove();\n});\n`),
);
mkdirSync("probe-out", { recursive: true });
let rounds = 0;
let started = 0;
const bad = [];
while (Date.now() < until) {
  rounds++;
  const child = spawn("node_modules/.bin/vitest", ["run", "--project", "ouro-webkit", "--project", "ouro-chromium", "--maxWorkers", "4", "zz-handoff-"], { detached: true, env: { ...process.env, NO_COLOR: "1" } });
  let output = "";
  let last = Date.now();
  const take = (data) => ((output += data), (last = Date.now()));
  child.stdout.on("data", take);
  child.stderr.on("data", take);
  let stalled = false;
  const timer = setInterval(() => {
    if (Date.now() - last > 120_000 && !stalled) {
      stalled = true;
      process.kill(-child.pid, "SIGKILL");
    }
  }, 1000);
  const code = await new Promise((resolve) => child.on("close", resolve));
  clearInterval(timer);
  const done = (output.match(/zz-handoff-\d+\.test\.tsx \(1 test/g) ?? []).length;
  started += done;
  if (rounds === 1 && !stalled && done === 0) {
    console.log(output.slice(0, 4000));
    process.exit(1);
  }
  if (stalled || code !== 0) {
    bad.push({ round: rounds, stalled, code, done });
    writeFileSync(`probe-out/round-${rounds}.log`, output);
  }
  console.log(rounds, { stalled, code, done });
  if (rounds === 1) writeFileSync("probe-out/round-1.log", output);
  appendFileSync("probe-out/handoff.jsonl", `${JSON.stringify({ round: rounds, stalled, code, done })}\n`);
}
for (const name of names) rmSync(name);
const text = `**${process.env.PROBE_NAME}**: ${rounds} runs, ${started} files finished, ${bad.filter((row) => row.stalled).length} runs with no output for 120 s, ${bad.filter((row) => !row.stalled).length} failed another way.\n\n${bad.map((row) => `- ${JSON.stringify(row)}`).join("\n")}\n`;
writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: "a" });
console.log(text);
