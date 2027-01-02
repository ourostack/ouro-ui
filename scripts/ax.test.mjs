import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scratchDir } from "./scratch.mjs";

// Ouro AX (registry/ouro/ax/) runs in Node, not in a browser, so its tests (*.test.mts, node:test) run under
// node --test with Node's own coverage, held to 100% like the components. The fixtures are the X-ray's test inputs.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = "registry/ouro/ax";
const EMPTY_COVERAGE = pathToFileURL(join(root, "scripts/empty-coverage.mjs")).href;

test("the Ouro AX tests pass and cover every line, branch and function of Ouro AX", () => {
  const files = readdirSync(join(root, dir))
    .filter((name) => name.endsWith(".test.mts"))
    .map((name) => `${dir}/${name}`);
  assert.ok(files.length >= 12, files.join(", "));
  const lcov = join(scratchDir("ax-cov-"), "lcov.info");
  const result = spawnSync(
    process.execPath,
    [
      // V8 drops a function's bytecode, and its block counts with it, once it has been idle through enough garbage collections; a loaded run then reads branches it ran as never run.
      "--no-flush-bytecode",
      "--import",
      EMPTY_COVERAGE,
      "--test",
      // One report format on every Node version (Node 24 defaults to spec even when piped).
      "--test-reporter=tap",
      "--test-reporter-destination=stdout",
      "--test-reporter=lcov",
      `--test-reporter-destination=${lcov}`,
      "--experimental-test-coverage",
      `--test-coverage-include=${dir}/*.ts`,
      "--test-coverage-lines=100",
      "--test-coverage-branches=100",
      "--test-coverage-functions=100",
      ...files,
    ],
    // NODE_TEST_CONTEXT would make the child report to this runner instead of printing its report.
    { cwd: root, encoding: "utf8", env: Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "NODE_TEST_CONTEXT")) },
  );
  // A coverage shortfall names the lines and branches missed, so a run that misses one under load says which.
  const missed = () => {
    try {
      let file = "";
      return readFileSync(lcov, "utf8").split("\n").flatMap((l) => {
        if (l.startsWith("SF:")) file = l.slice(3);
        const [kind, rest = ""] = l.split(":");
        const f = rest.split(",");
        return (kind === "DA" && f[1] === "0") || (kind === "BRDA" && (f[3] === "0" || f[3] === "-")) ? [`${file} ${l}`] : [];
      }).join("\n");
    } catch {
      return "";
    }
  };
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}\nnot covered:\n${missed()}`);
  assert.match(result.stdout, /^# all files\s+\|\s+100\.00 \|\s+100\.00 \|\s+100\.00 \|/m, `${result.stdout}\nnot covered:\n${missed()}`);
});

test("a process stopped while it writes its coverage doesn't cost the others theirs", () => {
  const folder = scratchDir("ax-empty-cov-");
  writeFileSync(join(folder, "covered.mjs"), "export const covered = 1;\n");
  const file = join(folder, "stopped.test.mjs");
  writeFileSync(file, `import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import ${JSON.stringify(pathToFileURL(join(folder, "covered.mjs")).href)};
test("stopped", () => {
  const { pid } = spawnSync(process.execPath, ["-e", ""], { env: {} });
  writeFileSync(join(process.env.NODE_V8_COVERAGE, \`coverage-\${pid}-\${Date.now()}-0.json\`), "");
});
`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "NODE_TEST_CONTEXT"));
  const result = spawnSync(process.execPath, ["--import", EMPTY_COVERAGE, "--test", "--test-reporter=tap", "--experimental-test-coverage", file], { cwd: folder, encoding: "utf8", env });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /covered\.mjs\s+\|\s+100\.00/, result.stdout);
});

test("the precise-copy list keeps the source rules kit's phrases", async () => {
  const kit = await import("../registry/ouro/source-rules/source-rules.mjs");
  const copy = await import("../registry/ouro/ax/precise-copy.ts");
  const shown = (list) => list.map(([name, pattern]) => `${name} ${String(pattern)}`);
  assert.deepEqual(shown(copy.VAGUE_FAILURE_PHRASES), shown(kit.VAGUE_FAILURE_PHRASES));
  assert.equal(String(copy.BARE_FAILURE), String(kit.BARE_FAILURE));
  assert.equal(String(copy.CAUSE_MARKER), String(kit.CAUSE_MARKER));
  assert.equal(String(copy.LEAD_FAILURE), String(kit.LEAD_FAILURE));
  assert.equal(String(copy.VAGUE_CAUSE), String(kit.VAGUE_CAUSE));
  assert.deepEqual([...copy.NOT_A_CAUSE], kit.NOT_A_CAUSE);
  assert.deepEqual([...copy.NOT_BARE_LEADS], kit.NOT_BARE_LEADS);
  // The two agree on every case, precise or vague.
  const samples = ["Couldn't send: you're offline. Try again when you're back online.", "Couldn't send: try again.", "Something went wrong. Error code: E42", "Error: error", "Error: the photo service says this picture was deleted", "Unable to save - try again", "No errors", "Retry failed", "Upload failed"];
  for (const text of samples) assert.equal(copy.vagueFailureIn(text), kit.vagueFailurePhrase(text) ?? null, text);
  for (const rest of [" send: you're offline.", " send: try again.", " send because the server refused it", " send: it broke.", " send: it failed because the disk is full."]) assert.equal(copy.statesCause(rest), kit.statesCause(rest), rest);
});

test("the guide shows the tasks tool as it is, and the answers it gives", () => {
  const guide = readFileSync(join(root, "docs/guides/ax.md"), "utf8");
  const tool = readFileSync(join(root, dir, "fixtures/tasks.mts"), "utf8");
  assert.ok(guide.includes(`\`\`\`ts\n${tool}\`\`\``), "docs/guides/ax.md shows registry/ouro/ax/fixtures/tasks.mts, with the app's import paths");
  const shown = guide.split("```text\n")[1].split("```")[0];
  const answers = shown.split(/^\$ tasks /m).filter(Boolean).map((block) => {
    const [line, ...out] = block.split("\n");
    const argv = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
    return { argv, out: out.join("\n") };
  });
  assert.equal(answers.length, 4);
  for (const { argv, out } of answers) {
    const r = spawnSync(process.execPath, [join(root, dir, "fixtures/tasks.mts"), ...argv], { encoding: "utf8" });
    assert.equal(r.stdout + r.stderr, out, argv.join(" "));
  }
});

test("the guide shows the calling components' declarations as they are", () => {
  const guide = readFileSync(join(root, "docs/guides/ax.md"), "utf8");
  const declarations = readFileSync(join(root, dir, "fixtures/call-components.mts"), "utf8");
  assert.ok(guide.includes(`\`\`\`ts\n${declarations}\`\`\``), "docs/guides/ax.md shows registry/ouro/ax/fixtures/call-components.mts, with the app's import paths");
});
