import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { test } from "node:test";
import { lintMarkdown } from "../../registry/ouro/lib/ouro/claims-check.mjs";
import { describeFailure, lowerBaseline, parseOxlintReport } from "./baseline.mjs";

const VENDORED_BUTTON = "app/components/ouro/button/button.tsx";
const VENDORED_TOOL = "tools/ouro-actions/ouro-actions.mts";
const hitCode = 'import { createElement } from "react";\nconst Item = (props: { children?: string }) => props.children;\nexport const hit = createElement(Item, { children: "x" });\n';

const makeCtx = (repoFiles, extra = {}) => ({
  consumerFile: async (path) => (path in repoFiles ? Buffer.from(repoFiles[path]) : null),
  ...extra,
});

const assertClaimsClean = (notes) => {
  for (const note of notes) {
    assert.deepEqual(lintMarkdown(`- ${note}`, { file: "pull request body" }), [], `note must pass claims lint: ${note}`);
    assert.doesNotMatch(note, /\b\d+\.\d+\.\d+\b/, `note must not emit an uncited bare version number: ${note}`);
    assert.doesNotMatch(note, /Command failed:/, `note must not dump raw execFile Command failed argv: ${note}`);
  }
};

test("parseOxlintReport reads plain JSON and oxlint's all-ignored preamble, and rejects real errors", () => {
  assert.deepEqual(parseOxlintReport('{"diagnostics":[]}\n'), { diagnostics: [] });
  assert.deepEqual(
    parseOxlintReport(
      'No files found to lint. Please check your paths and ignore patterns.\n{ "diagnostics": [], "number_of_files": 0, "number_of_rules": 115 }\n',
    ),
    { diagnostics: [], number_of_files: 0, number_of_rules: 115 },
  );
  assert.deepEqual(parseOxlintReport("No files found to lint. Please check your paths and ignore patterns.\n"), { diagnostics: [] });
  assert.deepEqual(parseOxlintReport("", "No files found to lint. Please check your paths and ignore patterns.\n"), { diagnostics: [] });
  assert.equal(parseOxlintReport("Failed to parse oxlint configuration file.\n\n  x Plugin 'nonexistent' not found\n"), null);
  assert.equal(parseOxlintReport(""), null);
});

test("describeFailure never leaks Command failed argv or oxlint@version, and falls back cleanly", () => {
  const hugeArgv = Object.assign(
    new Error(`Command failed: npm exec --yes --package=oxlint@1.86.0 -- oxlint --format json ${"app/components/ouro/a.tsx ".repeat(300)}`),
    { code: 1, stdout: "", stderr: "" },
  );
  assert.equal(describeFailure(hugeArgv), "exit code 1");

  const stdoutOnly = Object.assign(
    new Error("Command failed: npm exec --yes --package=oxlint@1.86.0 -- oxlint --format json ."),
    { code: 1, stdout: "Failed to parse oxlint configuration file.\n\n  x Plugin 'missing' not found\n", stderr: "" },
  );
  assert.equal(describeFailure(stdoutOnly), "Failed to parse oxlint configuration file.");

  const npmEtarget = Object.assign(
    new Error("Command failed: npm exec --yes --package=oxlint@1.86.0 -- oxlint"),
    { code: 1, stdout: "", stderr: "npm warn exec The following package was not found\nnpm error notarget No matching version found for oxlint@1.86.0.\n" },
  );
  assert.equal(describeFailure(npmEtarget), "npm error notarget No matching version found for oxlint.");

  const scopedEtarget = Object.assign(
    new Error("Command failed: npm exec --yes --package=oxlint@1.86.0 -- oxlint"),
    { code: 1, stdout: "", stderr: "npm error notarget No matching version found for @oxlint/binding-linux-x64-gnu@1.86.0.\n" },
  );
  assert.equal(describeFailure(scopedEtarget), "npm error notarget No matching version found for @oxlint/binding-linux-x64-gnu.");

  const timedOut = Object.assign(new Error("Command failed: npm exec ..."), { killed: true, signal: "SIGTERM", stdout: "", stderr: "" });
  assert.equal(describeFailure(timedOut), "terminated by SIGTERM");

  const badJson = new SyntaxError("Unexpected token '}', \"{\" is not valid JSON");
  assert.equal(describeFailure(badJson), "Unexpected token '}', \"{\" is not valid JSON");
});

test("lowerBaseline treats files ignored by .oxlintrc.json ignorePatterns as zero hits instead of failing (spoonjoy-v2#1074)", async () => {
  const baseRepo = {
    "package.json": JSON.stringify({ devDependencies: { oxlint: "1.86.0" } }),
    ".oxlintrc.json": JSON.stringify({
      plugins: ["react", "typescript"],
      jsPlugins: ["./scripts/lint/comments.mjs"],
      ignorePatterns: ["app/components/ouro/**"],
      rules: { "react/no-children-prop": "error", "comments/no-orphan-doc": "error" },
    }),
    "oxlint.baseline.json": `${JSON.stringify({ "app/root.tsx": { "react(only-export-components)": 1 } }, null, 2)}\n`,
    [VENDORED_BUTTON]: "export const old = 0;\n",
  };
  // All changed vendored files are ignored and none are in oxlint.baseline.json: quiet no-op, no failure note.
  const quiet = await lowerBaseline({ [VENDORED_BUTTON]: hitCode }, makeCtx(baseRepo));
  assert.deepEqual(quiet, { files: {}, notes: [] });

  // Stale baseline entries for now-ignored files are lowered to 0 cleanly with a claims-safe note.
  const withStale = {
    ...baseRepo,
    "oxlint.baseline.json": `${JSON.stringify({
      "app/root.tsx": { "react(only-export-components)": 1 },
      [VENDORED_BUTTON]: { "react(no-children-prop)": 2 },
    }, null, 2)}\n`,
  };
  const lowered = await lowerBaseline({ [VENDORED_BUTTON]: hitCode }, makeCtx(withStale));
  assert.deepEqual(JSON.parse(lowered.files["oxlint.baseline.json"]), { "app/root.tsx": { "react(only-export-components)": 1 } });
  assert.equal(lowered.notes.length, 1);
  assert.match(lowered.notes[0], /with the repository's pinned oxlint/);
  assertClaimsClean(lowered.notes);

  // Mixed update (one ignored file + one non-ignored file): only the non-ignored file is counted.
  const mixedRepo = {
    ...baseRepo,
    [VENDORED_TOOL]: `${hitCode}${hitCode}`,
    "oxlint.baseline.json": `${JSON.stringify({
      "app/root.tsx": { "react(only-export-components)": 1 },
      [VENDORED_TOOL]: { "react(no-children-prop)": 2 },
    }, null, 2)}\n`,
  };
  const mixed = await lowerBaseline({ [VENDORED_BUTTON]: hitCode, [VENDORED_TOOL]: hitCode }, makeCtx(mixedRepo));
  assert.deepEqual(JSON.parse(mixed.files["oxlint.baseline.json"]), {
    "app/root.tsx": { "react(only-export-components)": 1 },
    [VENDORED_TOOL]: { "react(no-children-prop)": 1 },
  });
  assertClaimsClean(mixed.notes);
});

test("lowerBaseline emits a concise, claims-clean PR note with no bare version or argv dump when oxlint fails", async () => {
  const repoFiles = {
    "package.json": JSON.stringify({ devDependencies: { oxlint: "1.86.0" } }),
    ".oxlintrc.json": JSON.stringify({ plugins: ["react"], rules: { "react/no-children-prop": "error" } }),
    "oxlint.baseline.json": `${JSON.stringify({ [VENDORED_TOOL]: { "react(no-children-prop)": 1 } }, null, 2)}\n`,
    [VENDORED_TOOL]: "export const old = 0;\n",
  };
  const failed = await lowerBaseline(
    { [VENDORED_TOOL]: hitCode },
    makeCtx(repoFiles, {
      exec: async () => {
        throw Object.assign(
          new Error(`Command failed: npm exec --yes --package=oxlint@1.86.0 -- oxlint --format json ${"app/components/ouro/a.tsx ".repeat(200)}`),
          { code: 1, stdout: "", stderr: "" },
        );
      },
    }),
  );
  assert.deepEqual(failed.files, {});
  assert.equal(failed.notes.length, 1);
  assert.match(failed.notes[0], /with the repository's pinned oxlint, failed \(`exit code 1`\)\./);
  assertClaimsClean(failed.notes);

  // Real oxlint config failure (bad plugin written to stdout with empty stderr) is also concise and claims-clean.
  const badConfig = await lowerBaseline(
    { [VENDORED_TOOL]: hitCode },
    makeCtx({ ...repoFiles, ".oxlintrc.json": JSON.stringify({ plugins: ["not-a-real-plugin"] }) }),
  );
  assert.deepEqual(badConfig.files, {});
  assert.equal(badConfig.notes.length, 1);
  assert.match(badConfig.notes[0], /with the repository's pinned oxlint, failed \(`[^`]+`\)\./);
  assertClaimsClean(badConfig.notes);
});
