import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

// Probe: times TimeGrid/BackgroundEvents' story scan at 390 px in WebKit, phase by phase, under three versions of the
// test kit's audit: main's (every overlay scan measures its text again), the kept pass reading an allowlist of paint
// properties, and the kept pass reading every computed property. Prints each phase's scan time and the paint
// snapshots' count and time. Always exits 0.
const axeFile = "registry/ouro/lib/ouro/testing/axe.ts";
const storyFile = "test/story-axe.ts";
const current = readFileSync(axeFile, "utf8");
const story = readFileSync(storyFile, "utf8");
const variants = {
  "main (no kept pass)": execFileSync("git", ["show", `origin/main:${axeFile}`], { encoding: "utf8" }),
  "kept pass, allowlist": execFileSync("git", ["show", `95819957b22a4a8598209f7477a8f27b09d21043:${axeFile}`], { encoding: "utf8" }),
  "kept pass, full style everywhere": execFileSync("git", ["show", `aaabcd09c7a81a90b7f7e667b438d72265dde99d:${axeFile}`], { encoding: "utf8" }),
  "kept pass, full style near text": current,
};
const timed = (source) =>
  source.replace(/function paintSnapshot\(([^)]*)\): PaintSnapshot \{/, (_, params) => `function paintSnapshot(...args: any[]): PaintSnapshot {
  const started = performance.now();
  try {
    return paintSnapshotUntimed(...(args as [any]));
  } finally {
    const ms = performance.now() - started;
    const stats = ((globalThis as { __ouroSnap?: { count: number; ms: number; max: number } }).__ouroSnap ??= { count: 0, ms: 0, max: 0 });
    stats.count += 1;
    stats.ms += ms;
    stats.max = Math.max(stats.max, ms);
  }
}
function paintSnapshotUntimed(${params}): PaintSnapshot {`);
const snap = `((globalThis as { __ouroSnap?: { count: number; ms: number; max: number } }).__ouroSnap ?? { count: 0, ms: 0, max: 0 })`;
const probedStory = story
  .replace(
    `  record("closed", await scan());`,
    `  const rows: string[] = [];
  const phase = async (name: string, work: () => Promise<unknown>) => {
    const before = { ...${snap} };
    const started = performance.now();
    await work();
    const after = ${snap};
    rows.push(\`\${name}: scan \${(performance.now() - started).toFixed(0)} ms, snapshots \${after.count - before.count} taking \${(after.ms - before.ms).toFixed(0)} ms (longest so far \${after.max.toFixed(0)} ms)\`);
  };
  await phase("closed", async () => record("closed", await scan()));`,
  )
  .replace(
    `    record(\`with "\${opener.name}" open\`, [...(await scan()), ...tintsOverLivePage()]);`,
    `    await phase(\`with "\${opener.name}" open\`, async () => record(\`with "\${opener.name}" open\`, [...(await scan()), ...tintsOverLivePage()]));`,
  )
  .replace(`    record(\`with \${opener.name} open\`, await scan());`, `    await phase(\`with \${opener.name} open\`, async () => record(\`with \${opener.name} open\`, await scan()));`)
  .replace(
    `  return { violations, text: found.join("\\n\\n"), phases };`,
    `  if (id === "TimeGrid/BackgroundEvents") throw new Error(\`PROBE \${innerWidth}px\\n\${rows.join("\\n")}\\nPROBE END\`);
  return { violations, text: found.join("\\n\\n"), phases };`,
  );
if (probedStory === story || !probedStory.includes("PROBE END") || !probedStory.includes('await phase(`with "')) throw new Error("the story probe did not apply");
writeFileSync(storyFile, probedStory);
const lines = [];
for (const [name, source] of Object.entries(variants)) {
  writeFileSync(axeFile, timed(source));
  const site = spawnSync("pnpm", ["exec", "vitest", "run", "--project", "site", "--retry=0", "site/src/site.test.tsx", "-t", "at 390 px > (light|dark) > /docs/guardrails/ has zero axe"], {
    encoding: "utf8",
    env: { ...process.env, CI: "true" },
    timeout: 600_000,
  });
  const siteOut = `${site.stdout}\n${site.stderr}`;
  const pages = siteOut.split("\n").filter((line) => /guardrails\/ has zero axe violations/.test(line) && /[✓×]|FAIL/.test(line)).map((line) => line.trim());
  lines.push(`### ${name}: /docs/guardrails/ at 390 px\n${pages.length > 0 ? pages.join("\n") : siteOut.split("\n").slice(-30).join("\n")}\n`);
  console.log(lines.at(-1));
  for (let run = 1; run <= 2; run++) {
    const result = spawnSync("pnpm", ["exec", "vitest", "run", "--project", "ouro-webkit", "--retry=0", "test/stories.test.tsx", "-t", "at 390 px > light > TimeGrid/BackgroundEvents has no axe"], {
      encoding: "utf8",
      env: { ...process.env, CI: "true", OURO_STORIES: "time-grid" },
      timeout: 600_000,
    });
    const out = `${result.stdout}\n${result.stderr}`;
    const block = /PROBE (\d+)px\n([\s\S]*?)\nPROBE END/.exec(out);
    lines.push(`### ${name}, run ${run}\n${block ? block[2] : `no probe block\n${out.split("\n").slice(-40).join("\n")}`}\n`);
    console.log(lines.at(-1));
  }
}
writeFileSync(axeFile, current);
writeFileSync(storyFile, story);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
