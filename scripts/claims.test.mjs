import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";
import {
  DEFAULT_CONFIG,
  applyAllowed,
  baseRatchets,
  branchFragments,
  checkClaims,
  classify,
  hooks,
  lintRegistry,
  loadConfig,
  orderUrlCache,
  policyProblems,
  urlCacheReview,
  withBranchFragments,
  isInstruction,
  lintMarkdown,
  lintPlain,
  lintTypeScript,
  readMarkdown,
  surfaces,
  fetchStatus,
  testNames,
  triggers,
  verify,
} from "./claims.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(repo, "scripts/claims.mjs");

/** registry.json and site/public/llms.txt are generated and not committed on main, so a fresh checkout has none: say how to make it instead of failing on a read. */
const REGISTRY_MISSING = "registry.json missing: run pnpm registry";
const requireRegistry = (root = repo) => {
  for (const file of ["registry.json", "site/public/llms.txt"]) if (!existsSync(join(root, file))) throw new Error(REGISTRY_MISSING);
};

/** A throwaway repository holding `files`, removed after this file's tests. */
function fixture(files) {
  const dir = scratchDir("ouro-claims-");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const kinds = (sentence) => triggers(sentence).map((found) => found.kind);

test("triggers: numbers, versions, dates and the words that make a sentence a factual claim", () => {
  assert.deepEqual(kinds("Ships 73 components."), ["number"]);
  assert.deepEqual(kinds("Needs Node 22.18 or later."), ["version"]);
  assert.deepEqual(kinds("Released on 2026-10-15."), ["date"]);
  assert.deepEqual(kinds("Released in October 2026."), ["date"]);
  assert.deepEqual(kinds("Each tap is tested in real browsers."), ["tested", "each"]);
  assert.deepEqual(kinds("The dialog is fully accessible."), ["accessible", "fully"]);
  assert.deepEqual(kinds("Every story passes."), ["every"]);
  assert.deepEqual(kinds("It covers everything."), ["every"]);
  assert.deepEqual(kinds("They all pass."), ["all"]);
  assert.deepEqual(kinds("Works with Next.js."), ["works with"]);
  assert.deepEqual(kinds("It supports right-to-left text."), ["supports"]);
  assert.deepEqual(kinds("The fastest sheet."), ["superlative"]);
  assert.deepEqual(kinds("Most apps need one."), ["superlative"]);
});

test("triggers: spelled-out numbers, each, no and zero, always and never, and fully", () => {
  assert.deepEqual(kinds("Three themes ship with it."), ["number"]);
  assert.deepEqual(kinds("A dozen helpers come along."), ["number"]);
  assert.deepEqual(kinds("Each component has a test."), ["each"]);
  assert.deepEqual(kinds("No component imports it."), ["no"]);
  assert.deepEqual(kinds("Zero warnings remain."), ["no"]);
  assert.deepEqual(kinds("It always restores focus."), ["always"]);
  assert.deepEqual(kinds("It never loses focus."), ["always"]);
  assert.deepEqual(kinds("Fully keyboard operable."), ["fully"]);
  // A word that only looks like one of them is not.
  assert.deepEqual(kinds("Someone noted the notice."), []);
  // A digit inside a name (e2e, h1) is not a number, but v2, x4 and 44px are.
  assert.deepEqual(kinds("The specs in e2e/ouro open the stories in an h1."), []);
  assert.deepEqual(kinds("Release v2 is x4 faster."), ["number"]);
  assert.deepEqual(kinds("Rows are 44px tall."), ["number"]);
});

test("triggers: issue and pull request references are not numbers, and other numbers beside them still are", () => {
  assert.deepEqual(kinds("Fixes #1074."), []);
  assert.deepEqual(kinds("Stacked on #1100, so it merges once that lands."), []);
  assert.deepEqual(kinds("Closes ourostack/ouro-ui#1162."), []);
  assert.deepEqual(kinds("Closes https://github.com/ourostack/ouro-ui/issues/1162."), []);
  assert.deepEqual(kinds("The issues (#1011 to #1026) are tracked."), []);
  assert.deepEqual(lintMarkdown("Stacked on #1100, so it merges once that lands.\n", { file: "a.md" }), []);
  assert.deepEqual(kinds("Fixes #1074 and adds 3 tests."), ["number"]);
  assert.deepEqual(triggers("Fixes #1074 and adds 3 tests.")[0].words, ["3"]);
});

test("triggers: a run or job ID, a run's URL and a commit SHA are not numbers, and other counts beside them still are", () => {
  assert.deepEqual(kinds("Evidence: run 43625890667 was green."), []);
  assert.deepEqual(kinds("Refreshed from the main run 43581029577, which passed."), []);
  assert.deepEqual(kinds("See https://github.com/ourostack/ouro-ui/actions/runs/43581029577/job/12345678901 for it."), []);
  assert.deepEqual(kinds("See https://github.com/ourostack/ouro-ui/actions/runs/43581029577/attempts/2 for it."), []);
  assert.deepEqual(kinds("Fixed in commit d8ac2bea9."), []);
  assert.deepEqual(kinds("Deadbeef and facade are helper names."), []);
  // A brand sync's title names its source commit, and a short SHA can be digits only (#2286).
  assert.deepEqual(kinds("Sync the storybook art with ourostack/.github@9836987"), []);
  assert.deepEqual(kinds("Session: 9071ebe0-e36b-4819-a697-2fd33e5bacaa"), []);
  assert.deepEqual(triggers("Session 9071ebe0-e36b-4819-a697-2fd33e5bacaa synced 12 files.")[0].words, ["12"]);
  assert.deepEqual(triggers("Synced 12 files from ourostack/.github@9836987.")[0].words, ["12"]);
  assert.deepEqual(lintMarkdown("Evidence: run 43625890667 was green.\n", { file: "a.md" }), []);
  assert.deepEqual(triggers("Each ran 11 to 12 minutes in run 43558819164.").map((found) => found.words), [["11", "12"], ["Each"]]);
  assert.deepEqual(triggers("Rebased onto 80b0b861 and cut 3 files.")[0].words, ["3"]);
  assert.deepEqual(triggers("Built from 40 files at d8ac2bea9.")[0].words, ["40"]);
  // A plain long number, not named as a run or job, is still a count.
  assert.deepEqual(kinds("Uses 1234567 bytes."), ["number"]);
  // A short number after "run" or "job" is a count, as "run 3 shards" is.
  assert.deepEqual(triggers("Job 12 is fine.")[0].words, ["12"]);
});

test("triggers: a digit inside a word is not a number, and a number after that word still is", () => {
  assert.deepEqual(kinds("Main p95 is under budget."), []);
  assert.deepEqual(kinds("The p99 and h100 timings hold."), []);
  assert.deepEqual(triggers("p95 of 40 ms.")[0].words, ["40"]);
  assert.deepEqual(kinds("Key-to-paint p95 in the consuming app."), []);
});

test("triggers: no longer and hyphenated no-compounds are not universal negatives, but other no and none are", () => {
  assert.deepEqual(kinds("The test no longer depends on real time."), []);
  assert.deepEqual(kinds("A no-break space is a noun."), []);
  assert.deepEqual(kinds("It no longer runs, and no test covers it."), ["no"]);
  assert.deepEqual(kinds("Porthole: no forced layout in the first commit."), ["no"]);
  assert.deepEqual(kinds("Mount reads no layout."), ["no"]);
  assert.deepEqual(kinds("None of the tests fail."), ["no"]);
});

test("triggers: all-day and other hyphenated all-compounds are not universal claims, but all is", () => {
  assert.deepEqual(kinds("An all-day event is tall enough to press."), []);
  assert.deepEqual(kinds("All tests pass."), ["all"]);
});

test("the lint command takes a pull request's title and body as options, and reads the body from a file", () => {
  const root = fixture({ "body.md": "Moves focus back to the trigger.\n", "claim.md": "Every test passes now.\n" });
  const lint = (args) => spawnSync(process.execPath, [join(repo, "registry/ouro/lib/ouro/claims-check.mjs"), "lint", "--pr", "--root", root, ...args], { encoding: "utf8", cwd: root });
  assert.equal(lint(["--title", "Fix the dialog's focus", "--body-file", "body.md"]).status, 0);
  const body = lint(["--title", "Fix the dialog's focus", "--body-file", "claim.md"]);
  assert.equal(body.status, 1);
  assert.match(body.stderr, /^pull request body:1: "Every test passes now\." makes a universal claim/m);
  const title = lint(["--title", "Every test passes now.", "--body-file", "body.md"]);
  assert.equal(title.status, 1);
  assert.match(title.stderr, /^pull request title:1: "Every test passes now\." makes a universal claim/m);
  writeFileSync(join(root, "assessed.md"), "<!-- copilot-assessment:v1 -->\n| Change confidence | 8/10 | Every test passes. |\n<!-- /copilot-assessment -->\n\nMoves focus back to the trigger.\n");
  assert.equal(lint(["--title", "Fix the dialog's focus", "--body-file", "assessed.md"]).status, 0);
  writeFileSync(join(root, "outside.md"), "<!-- copilot-assessment:v1 -->\nx\n<!-- /copilot-assessment -->\n\nEvery test passes now.\n");
  assert.equal(lint(["--title", "Fix the dialog's focus", "--body-file", "outside.md"]).status, 1);
  const missing = lint(["--title", "Fix the dialog's focus", "--body-file", "gone.md"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--body-file: .*gone\.md/);
});

test("branchFragments: the change fragments a branch adds or changes, against origin/main or else main", () => {
  const root = fixture({});
  const git = (...args) => execFileSync("git", ["-c", "user.name=claims", "-c", "user.email=claims@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const write = (file, text = "- Change\n") => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  git("init", "-q");
  write("changes/kept.md");
  write("changes/old.md");
  git("add", "-A");
  git("commit", "-qm", "main");
  git("branch", "-M", "main");
  git("checkout", "-qb", "feature");
  write("changes/new.md");
  write("changes/kept.md", "- Changed\n");
  write("docs/notes.md");
  git("rm", "-q", "changes/old.md");
  git("add", "-A");
  git("commit", "-qm", "feature");
  assert.deepEqual(branchFragments(root), { base: "main", files: ["changes/kept.md", "changes/new.md"] });
  git("update-ref", "refs/remotes/origin/main", "main");
  assert.deepEqual(branchFragments(root), { base: "origin/main", files: ["changes/kept.md", "changes/new.md"] });
  assert.deepEqual(withBranchFragments(["lint", "--pr"], root), ["lint", "--pr", "changes/kept.md", "changes/new.md"]);
  assert.deepEqual(withBranchFragments(["lint", "--pr", "changes/new.md"], root), ["lint", "--pr", "changes/new.md", "changes/kept.md"]);
  assert.deepEqual(withBranchFragments(["lint", "docs/notes.md"], root), ["lint", "docs/notes.md"]);
  git("checkout", "-q", "--orphan", "work");
  git("update-ref", "-d", "refs/remotes/origin/main");
  git("branch", "-D", "main");
  assert.deepEqual(branchFragments(root), { base: undefined, files: [] });
});

test("lint --pr also runs the exemption and real-clock ratchets against the branch's merge base, with the body it lints", () => {
  const root = fixture({});
  const git = (...args) => execFileSync("git", ["-c", "user.name=claims", "-c", "user.email=claims@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q");
  writeFileSync(join(root, "a.md"), "a\n");
  git("add", "-A");
  git("commit", "-qm", "main");
  git("branch", "-M", "main");
  const forked = git("rev-parse", "HEAD");
  git("checkout", "-qb", "feature");
  writeFileSync(join(root, "b.md"), "b\n");
  git("add", "-A");
  git("commit", "-qm", "feature");
  git("checkout", "-q", "main");
  writeFileSync(join(root, "c.md"), "c\n");
  git("add", "-A");
  git("commit", "-qm", "main moved on");
  git("checkout", "-q", "feature");
  writeFileSync(join(root, "body.md"), "Adds an exemption for docs/x.md.");
  const calls = [];
  const run = (code) => (where, args, env) => {
    calls.push({ where, args, body: env.PR_BODY, ref: env.CLAIMS_BASE_REF ?? env.REAL_CLOCK_BASE_REF });
    return code(args);
  };
  assert.equal(baseRatchets(["lint", "--pr", "--title", "T", "--body-file", join(root, "body.md")], root, {}, run(() => 0)), 0);
  assert.deepEqual(calls, [
    { where: root, args: ["scripts/claims.mjs", "ratchet"], body: "Adds an exemption for docs/x.md.", ref: forked },
    { where: root, args: ["scripts/real-clock-ratchet.mjs"], body: "Adds an exemption for docs/x.md.", ref: forked },
  ]);
  calls.length = 0;
  assert.equal(baseRatchets(["lint", "--pr"], root, { PR_BODY: "From the environment." }, run((args) => (args[0] === "scripts/real-clock-ratchet.mjs" ? 1 : 0))), 1);
  assert.deepEqual(calls.map((call) => call.body), ["From the environment.", "From the environment."]);
  calls.length = 0;
  assert.equal(baseRatchets(["lint", "--pr", "--no-description"], root, {}, run(() => 0)), 0);
  assert.deepEqual(calls.map((call) => call.args), [["scripts/claims.mjs", "ratchet", "--no-description"], ["scripts/real-clock-ratchet.mjs", "--no-description"]]);
  calls.length = 0;
  assert.equal(baseRatchets(["lint", "docs/notes.md"], root, {}, run(() => 1)), 0);
  // The lint itself reports a --body-file it cannot read.
  assert.equal(baseRatchets(["lint", "--pr", "--body-file", join(root, "gone.md")], root, {}, run(() => 1)), 0);
  git("checkout", "-q", "--orphan", "work");
  git("branch", "-D", "main");
  assert.equal(baseRatchets(["lint", "--pr"], root, {}, run(() => 1)), 0);
  assert.deepEqual(calls, []);
});

test("bypasses: noun-verbs, quotations, headings and spelled-out claims are caught", () => {
  const sentences = [
    "Test coverage is 100% on every component.",
    "Release 2.0 shipped with every fix.",
    "Build time is 3 minutes on CI.",
    "Record: all 73 components pass axe.",
    "Note that everything is tested in WebKit.",
    'The README says "All 73 components pass axe in every browser".',
    "## 73 components, all tested and accessible",
    "Three themes ship with it.",
    "Each component passes axe.",
    "No story fails axe.",
    "Focus always returns to the trigger.",
  ];
  for (const sentence of sentences) assert.equal(lintMarkdown(`${sentence}\n`, { file: "a.md" }).length, 1, sentence);
  // What stays allowed: real instructions, label quotations and plain headings.
  assert.ok(isInstruction("Test the dialog in WebKit."));
  assert.ok(isInstruction("Release the lock before every push."));
  assert.ok(isInstruction("Note the version you installed."));
  assert.deepEqual(lintMarkdown('The button reads "3 days ago".\n\n## Use instead when\n', { file: "a.md" }), []);
});

test("triggers: code, links, accessible names and plain descriptions are not claims", () => {
  assert.deepEqual(kinds("Pass `size=\"lg\"` to the button."), []);
  assert.deepEqual(kinds("Set the accessible name with a label."), []);
  assert.deepEqual(kinds("Shows at most this many avatars."), []);
  assert.deepEqual(kinds("The close button sits in the corner."), []);
  assert.deepEqual(kinds("Read [the guide](docs/guides/testing.md)."), []);
  assert.deepEqual(kinds("Read https://example.com/v2/page."), []);
  // A quotation mentions text (a label, an example of output); it asserts nothing.
  assert.deepEqual(kinds('Shows "3 days ago" or "in 5 minutes".'), []);
  assert.deepEqual(kinds('Shows "3 days ago" for every date.'), ["every"]);
  // A quotation that is itself a claim is read.
  assert.deepEqual(kinds('It says "every story passes".'), ["every"]);
});

test("instructions are allowed: imperatives, conditional imperatives and questions", () => {
  assert.ok(isInstruction("Run pnpm test before every push."));
  assert.ok(isInstruction("Don't add every class."));
  assert.ok(isInstruction("If a check fails, run it again with --network."));
  assert.ok(isInstruction("To refresh all baselines, run the workflow."));
  assert.ok(isInstruction("For each arm, each screen and each run, make a workspace."));
  assert.ok(isInstruction("Why not plain never?"));
  assert.ok(!isInstruction("Every check runs in CI."));
  assert.ok(!isInstruction("If a check fails, the job fails."));
  assert.ok(!isInstruction("Test coverage is 100% on every component."));
  assert.ok(!isInstruction("Release 2.0 shipped with every fix."));
  assert.ok(!isInstruction("Build time is 3 minutes on CI."));
  assert.ok(!isInstruction("Record: all 73 components pass axe."));
  assert.ok(!isInstruction("Note that everything is tested in WebKit."));
});

const messages = (findings) => findings.map((finding) => `${finding.line}: ${finding.message}`);

test("Markdown: an unsourced factual sentence fails with its line and the source it needs", () => {
  const findings = lintMarkdown("# Title\n\nOuro HX ships 73 components. Install it with the CLI.\n\n- Every story passes axe.\n", { file: "README.md" });
  assert.equal(findings.length, 2);
  assert.match(findings[0].message, /^README\.md:3: "Ouro HX ships 73 components\." states a number/);
  assert.match(findings[0].message, /count\(registry:ui\)=<n>|fileLine|equals/);
  assert.match(findings[1].message, /^README\.md:5: "Every story passes axe\." makes a universal claim/);
  assert.match(findings[1].message, /testExists/);
});

test("Markdown: a source link titled with its check makes its sentence a claim", () => {
  const text = 'Ouro HX ships [73 components](registry.json "verify:count(registry:ui)=73"). Every check runs in CI.\n';
  const findings = lintMarkdown(text, { file: "README.md" });
  assert.deepEqual(findings.map((finding) => finding.sentence), ["Every check runs in CI."]);
  const { claims } = readMarkdown(text, { file: "README.md" });
  assert.deepEqual(claims, [{ file: "README.md", line: 1, text: "Ouro HX ships [73 components](registry.json \"verify:count(registry:ui)=73\").", sources: [{ file: "registry.json" }], checks: [{ count: "registry:ui", is: 73 }] }]);
});

test("Markdown: a footnote with checks covers each sentence that cites it", () => {
  const text = [
    "Every story passes axe.[^axe] It runs in Chromium and WebKit.[^axe]",
    "",
    "[^axe]: test/stories.test.tsx; https://github.com/ourostack/ouro-ui/actions/runs/1 verify:ciJob(ci) verify:fileLine(test/stories.test.tsx, /axe/)",
    "",
  ].join("\n");
  assert.deepEqual(lintMarkdown(text, { file: "AGENTS.md" }), []);
  const { claims } = readMarkdown(text, { file: "AGENTS.md" });
  assert.equal(claims.length, 2);
  assert.deepEqual(claims[0].sources, [{ file: "test/stories.test.tsx" }, { ciRun: "https://github.com/ourostack/ouro-ui/actions/runs/1" }]);
  assert.deepEqual(claims[0].checks, [{ ciJob: "ci" }, { fileLine: "test/stories.test.tsx", pattern: "axe" }]);
});

test("Markdown: a malformed or unverified claim marker is an error, not a pass", () => {
  const missing = lintMarkdown("Every story passes.[^gone]\n", { file: "a.md" });
  assert.match(messages(missing)[0], /\[\^gone\] has no definition/);
  const noCheck = lintMarkdown("Every story passes.[^a]\n\n[^a]: test/stories.test.tsx\n", { file: "a.md" });
  assert.match(messages(noCheck)[0], /\[\^a\] has no verify: check/);
  const badCheck = lintMarkdown('Ships [73 components](registry.json "verify:trust(me)").\n', { file: "a.md" });
  assert.match(messages(badCheck)[0], /"trust\(me\)" is not a check/);
});

test("Markdown: code is not read; generated regions, headings and tables are", () => {
  const text = [
    "```sh",
    "pnpm add every 73 things",
    "```",
    "<!-- catalog:start -->",
    "Every component is listed here.",
    "<!-- catalog:end -->",
    "## Every run",
    "",
    "| Arm | Score |",
    "| --- | ---: |",
    "| shadcn/ui | 100/100 |",
    "",
    "| Prop | Default | Description |",
    "| --- | --- | --- |",
    "| `max` | none | Shows every avatar. |",
    "| `size` | every one | Tested in every browser |",
    "",
  ].join("\n");
  const findings = lintMarkdown(text, { file: "README.md" });
  // A table cell of a word or two is a value ("none"); a longer one, or one with a number, is read.
  assert.deepEqual(findings.map((finding) => [finding.line, finding.sentence]), [
    [5, "Every component is listed here."],
    [7, "Every run"],
    [11, "100/100"],
    [15, "Shows every avatar."],
    [16, "Tested in every browser"],
  ]);
});

test("a list item labelled with a name in code may be an instruction, and carry-over ignores a link's padding", () => {
  assert.deepEqual(lintMarkdown("- `pageCount`: Leave it out when the list has no count.\n", { file: "a.md" }), []);
  assert.equal(lintMarkdown("- `pageCount`: Every page has a count.\n", { file: "a.md" }).length, 1);
});

test("plain text (a pull request title) is linted as one paragraph", () => {
  assert.equal(lintPlain("Fix the dialog's focus", { file: "pull request title" }).length, 0);
  assert.match(lintPlain("All 73 components pass axe", { file: "pull request title" })[0].message, /^pull request title:1: "All 73 components pass axe"/);
});

test("JSDoc: a default's prose is a sentence the docs table shows, and its value is code", () => {
  const source = [
    "export { A };",
    "interface P {",
    '  /** The role in a form. @default "button" (never submits a form by accident) */',
    "  type?: string;",
    "  /** Days to wait. @default 14 */",
    "  days?: number;",
    "  /** The open item. @default none */",
    "  open?: string;",
    '  /** What it says. @default (count) => `${count} more, each one tested` */',
    "  say?: (count: number) => string;",
    "  /**",
    "   * The size.",
    "   * @default derived from `level` (1 is `2xl`, 2 is `xl`)",
    '   * @claim "1 is `2xl`" registry/a.tsx verify:fileLine(registry/a.tsx, /level/)',
    "   */",
    "  size?: string;",
    "}",
    "function A(props: P) { return null; }",
  ].join("\n");
  const { findings, claims } = lintTypeScript(source, { file: "registry/a.tsx", jsdoc: true });
  assert.deepEqual(findings.map((finding) => [finding.line, finding.sentence]), [[3, "(never submits a form by accident)"]]);
  assert.equal(claims.length, 1);
  assert.match(claims[0].text, /^derived from `level` \(1 is `2xl`/);
});

test("JSDoc: an @claim tag covers the sentence it quotes, not the whole comment", () => {
  const source = [
    "export { A, B, C };",
    "/**",
    " * Every row is 44px tall on a coarse pointer. All rows are tested in WebKit.",
    " *",
    ' * @claim "44px tall on a coarse pointer" registry/a.tsx verify:fileLine(registry/a.tsx, /min-h-11/)',
    " * @example",
    " * <A rows={3} />",
    " */",
    "function A() { return null; }",
    "/** Every row is 44px tall on a coarse pointer. @default 3 */",
    "function B() { return null; }",
    "/**",
    " * Every row is 44px tall.",
    " *",
    " * @claim registry/a.tsx verify:fileLine(registry/a.tsx, /min-h-11/)",
    ' * @claim "not in the comment" registry/a.tsx verify:fileLine(registry/a.tsx, /min-h-11/)',
    " */",
    "function C() { return null; }",
  ].join("\n");
  const { findings, claims } = lintTypeScript(source, { file: "registry/a.tsx", jsdoc: true });
  assert.deepEqual(findings.map((finding) => [finding.line, finding.sentence]), [
    [3, "All rows are tested in WebKit."],
    [10, "Every row is 44px tall on a coarse pointer."],
    [15, "@claim"],
    [16, "@claim"],
    [13, "Every row is 44px tall."],
  ]);
  assert.match(findings[2].message, /quote the words of the sentence it backs/);
  assert.match(findings[3].message, /"not in the comment" is in no sentence of this comment/);
  assert.equal(claims.length, 1);
  assert.equal(claims[0].text, "Every row is 44px tall on a coarse pointer.");
  assert.equal(claims[0].line, 3);
  assert.deepEqual(claims[0].checks, [{ fileLine: "registry/a.tsx", pattern: "min-h-11" }]);
});

test("TypeScript copy: claim() calls are claims, unsourced prose literals and JSX text fail", () => {
  const source = [
    'import { claim } from "@/registry/ouro/lib/ouro/claims";',
    'export const LINE = claim("Every tap is tested in real browsers.", { source: { file: "test/stories.test.tsx" }, verify: [{ ciJob: "ci" }] });',
    'export const BADGE = "Works with shadcn/ui";',
    'export const LABEL = "Copy the install command";',
    'export const CLASS = "rounded-lg px-4 py-2";',
    "export function Hero() {",
    '  return <p className="text-lg">Ships 73 components.</p>;',
    "}",
    'export const BAD = claim("Every row.", { source: { file: SOURCE }, verify: [] });',
  ].join("\n");
  const { findings, claims } = lintTypeScript(source, { file: "site/src/copy.tsx", copy: true });
  assert.deepEqual(findings.map((finding) => [finding.line, finding.sentence]), [
    [3, "Works with shadcn/ui"],
    [7, "Ships 73 components."],
    [9, "Every row."],
  ]);
  assert.match(findings[2].message, /claim\(\)'s arguments must be literals/);
  assert.equal(claims.length, 1);
  assert.deepEqual(claims[0].checks, [{ ciJob: "ci" }]);
});

test("TypeScript copy: Markdown templates, lowercase and unpunctuated strings and comma templates are read", () => {
  const source = [
    "const n = 73;",
    "export const COEXIST = `",
    "## Both live in one app",
    "",
    'Ouro HX adds \\`--ouro-layer\\` in \\`ouro-base.css\\`: the z-index of its overlays, 50, as in shadcn\'s.',
    "`;",
    'export const ITEM = { label: "tested in every browser" };',
    'export const NOTE = "accessible in every theme";',
    "export const LINE = `Ships ${n} components, all tested.`;",
    'export const MODE = "all";',
    'if (MODE === "every") console.log("x");',
  ].join("\n");
  const { findings } = lintTypeScript(source, { file: "site/src/pages/docs.tsx", copy: true });
  assert.deepEqual(findings.map((finding) => [finding.line, finding.sentence]), [
    [5, 'Ouro HX adds `--ouro-layer` in `ouro-base.css`: the z-index of its overlays, 50, as in shadcn\'s.'],
    [7, "tested in every browser"],
    [8, "accessible in every theme"],
    [9, "Ships ${n} components, all tested."],
  ]);
});

test("TypeScript copy: a footnote in a Markdown template is a claim, and a false check in it fails", async () => {
  const source = [
    "export const BOTH = `",
    "## Both",
    "",
    "Ouro HX has 999 components.[^n]",
    "",
    "[^n]: registry.json verify:count(registry:ui)=999 verify:testExists(nope.test.ts::does not exist)",
    "`;",
  ].join("\n");
  const { findings, claims } = lintTypeScript(source, { file: "site/src/pages/docs.tsx", copy: true });
  assert.deepEqual(findings, []);
  assert.deepEqual(claims.map((claim) => [claim.line, claim.text]), [[4, "Ouro HX has 999 components.[^n]"]]);
  const failures = (await verify(claims[0].checks, { root: verifyFixture(), urlCache: "claims-urls.json", network: false })).map((failure) => failure.message);
  assert.equal(failures.length, 2);
  assert.match(failures[0], /counts 2, not 999/);
  assert.match(failures[1], /nope\.test\.ts/);
});

test("TypeScript copy: a string of only a number and a noun is read", () => {
  const source = ['export const COUNT = "73 components";', 'export const STAT = { heading: "100% coverage" };', 'export const SIZE = "16px";'].join("\n");
  const { findings } = lintTypeScript(source, { file: "site/src/copy.ts", copy: true });
  assert.deepEqual(findings.map((finding) => [finding.line, finding.sentence]), [
    [1, "73 components"],
    [2, "100% coverage"],
  ]);
});

test("JSDoc: an @claim quote is at least three words, matched as words, in one sentence only", () => {
  const source = [
    "export { A, B, C };",
    "/**",
    " * Every row is tested.",
    " *",
    ' * @claim "row is" registry/a.tsx verify:fileLine(registry/a.tsx, /min-h-11/)',
    " */",
    "function A() { return null; }",
    "/**",
    " * Every rowboat is tested in WebKit.",
    " *",
    ' * @claim "row is tested" registry/a.tsx verify:fileLine(registry/a.tsx, /min-h-11/)',
    " */",
    "function B() { return null; }",
    "/**",
    " * Every row is tested in WebKit. Every row is tested in Chromium.",
    " *",
    ' * @claim "Every row is tested" registry/a.tsx verify:fileLine(registry/a.tsx, /min-h-11/)',
    " */",
    "function C() { return null; }",
  ].join("\n");
  const { findings, claims } = lintTypeScript(source, { file: "registry/a.tsx", jsdoc: true });
  assert.equal(claims.length, 0);
  const messages = findings.filter((finding) => finding.sentence === "@claim").map((finding) => [finding.line, finding.message.replace(/^[^:]+:\d+: /, "")]);
  assert.deepEqual(messages, [
    [5, 'This @claim quotes "row is": quote at least three words of the sentence it backs.'],
    [11, '"row is tested" is in no sentence of this comment, so this @claim backs nothing. Quote words of the sentence it backs.'],
    [17, '"Every row is tested" is in more than one sentence of this comment. Quote words only one of them has.'],
  ]);
});

test("testNames: full test names, nested with ' > ', and whether each is skipped", () => {
  const names = testNames([
    'describe("Button", () => {',
    '  it("shows a spinner", () => {});',
    '  it.skip("is skipped", () => {});',
    '  describe.todo("later");',
    '  test(`plain template`, () => {});',
    '  test(`computed ${x}`, () => {});',
    "});",
    'test("top", () => {});',
    // A table of cases is one test named as written, %s and all, as Vitest's filter matches it.
    'describe.each([["a"]])("%s parts", () => {',
    '  it.each([["b"]])("throws for %s outside its root", () => {});',
    '  it.skip.each([["c"]])("skips %s", () => {});',
    "});",
  ].join("\n"), "a.test.tsx");
  assert.deepEqual(names, new Map([
    ["Button", { skipped: false }],
    ["Button > shows a spinner", { skipped: false }],
    ["Button > is skipped", { skipped: true }],
    ["Button > later", { skipped: true }],
    ["Button > plain template", { skipped: false }],
    ["top", { skipped: false }],
    ["%s parts", { skipped: false }],
    ["%s parts > throws for %s outside its root", { skipped: false }],
    ["%s parts > skips %s", { skipped: true }],
  ]));
});

function verifyFixture() {
  return fixture({
    "package.json": JSON.stringify({ repository: "github:ourostack/ouro-ui", ouro: { latestRelease: "v1.1.0" }, scripts: { "test:scripts": "node --test scripts/a.test.mjs" } }),
    "registry.json": JSON.stringify({ items: [{ type: "registry:ui" }, { type: "registry:ui" }, { type: "registry:lib" }] }),
    ".github/workflows/ci.yml": "name: CI\non: push\njobs:\n  ci:\n    runs-on: ubuntu-latest\n  e2e:\n    name: end to end\n    runs-on: ubuntu-latest\n  lane:\n    runs-on: ubuntu-latest\n",
    "registry/ouro/components/ouro/a/a.test.tsx": 'describe("A", () => { it("works", () => {}); it.skip("later", () => {}); });\n',
    "registry/ouro/e2e/screen-reader/a.sr.spec.ts": 'test("speaks", async () => {});\n',
    "scripts/a.test.mjs": 'test("script works", () => {});\n',
    "scripts/b.test.mjs": 'test("not listed", () => {});\n',
    "screens/one/task.md": "",
    "screens/two/task.md": "",
    "app.css": "@import \"ouro-base.css\";\n.a { color: red; }\n",
    "claims.config.json": JSON.stringify({
      urlCache: "claims-urls.json",
      requiredTests: [
        { match: "^(registry|test|site)/.*\\.test\\.tsx?$", job: "ci" },
        { match: "\\.test\\.m[jt]s$", job: "ci", listedIn: "package.json#scripts.test:scripts" },
      ],
    }),
    ".github/required-checks.json": JSON.stringify(["ci", "end to end"]),
    "claims-urls.json": JSON.stringify({ "https://example.com/ok": { status: 200, checked: "2026-10-20" }, "https://example.com/gone": { status: 404, checked: "2026-10-20" } }),
  });
}

test("verify: each check passes on what holds and explains what does not", async () => {
  const root = verifyFixture();
  const context = { root, urlCache: "claims-urls.json", network: false };
  const failures = async (check) => (await verify([check], context)).map((failure) => failure.message);
  assert.deepEqual(await failures({ count: "registry:ui", is: 2 }), []);
  assert.match((await failures({ count: "registry:ui", is: 73 }))[0], /counts 2, not 73/);
  assert.deepEqual(await failures({ count: "registry.json#items", is: 3 }), []);
  assert.deepEqual(await failures({ count: "dir:screens", is: 2 }), []);
  assert.match((await failures({ count: "nothing", is: 1 }))[0], /registry:<type>, dir:<path> or <file>#<field path>/);
  assert.deepEqual(await failures({ equals: "package.json#ouro.latestRelease", is: "v1.1.0" }), []);
  assert.match((await failures({ equals: "package.json#ouro.latestRelease", is: "v2.0.0" }))[0], /is "v1\.1\.0", not "v2\.0\.0"/);
  assert.match((await failures({ equals: "package.json#ouro.missing", is: "x" }))[0], /has no ouro\.missing/);
  assert.deepEqual(await failures({ fileLine: "app.css", pattern: "ouro-base" }), []);
  assert.deepEqual(await failures({ fileLine: "app.css", line: 2, pattern: "color" }), []);
  assert.match((await failures({ fileLine: "app.css", line: 1, pattern: "color" }))[0], /app\.css:1 does not match \/color\//);
  assert.match((await failures({ fileLine: "gone.css", pattern: "x" }))[0], /gone\.css does not exist/);
  assert.deepEqual(await failures({ ciJob: "ci" }), []);
  assert.deepEqual(await failures({ ciJob: "end to end", workflow: "ci.yml" }), []);
  assert.match((await failures({ ciJob: "deploy" }))[0], /No workflow defines a job "deploy"; jobs: ci, e2e, lane/);
  // A job that is defined but not required proves nothing on a green main.
  assert.match((await failures({ ciJob: "lane" }))[0], /"lane" is not a required check \(\.github\/required-checks\.json: ci, end to end\)/);
  assert.deepEqual(await failures({ testExists: "registry/ouro/components/ouro/a/a.test.tsx::A > works" }), []);
  assert.deepEqual(await failures({ testExists: "scripts/a.test.mjs::script works" }), []);
  assert.match((await failures({ testExists: "registry/ouro/components/ouro/a/a.test.tsx::A > later" }))[0], /is skipped/);
  assert.match((await failures({ testExists: "registry/ouro/components/ouro/a/a.test.tsx::A > wroks" }))[0], /has no test "A > wroks"; it has: A, A > works/);
  assert.match((await failures({ testExists: "scripts/b.test.mjs::not listed" }))[0], /no required CI job runs scripts\/b\.test\.mjs/);
  assert.match((await failures({ testExists: "registry/ouro/e2e/screen-reader/a.sr.spec.ts::speaks" }))[0], /no required CI job runs/);
  assert.deepEqual(await failures({ urlOk: "https://example.com/ok" }), []);
  assert.match((await failures({ urlOk: "https://example.com/gone" }))[0], /answered 404/);
  assert.match((await failures({ urlOk: "https://example.com/new" }))[0], /has not been checked\. Run the check with --network/);
});

test("verify: urlOk refuses a GitHub file or folder link that follows a branch, and passes a commit permalink", async () => {
  const pinned = "https://github.com/shadcn-ui/ui/blob/3502dbcde11d1eaf967a47ac375744dc336641f3/apps/v4/registry/bases/base/ui/dialog.tsx#L33";
  const branch = "https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/bases/base/ui/dialog.tsx";
  const folder = "https://github.com/shadcn-ui/ui/tree/main/packages/registry/src/utils/updaters";
  const tag = "https://github.com/vitejs/vite-plugin-react/blob/plugin-react@6.1.1/packages/common/warning.ts";
  const short = "https://github.com/shadcn-ui/ui/blob/3502dbc/apps/v4/registry/bases/base/ui/dialog.tsx";
  const root = fixture({
    "claims-urls.json": JSON.stringify(Object.fromEntries([pinned, branch, folder, tag, short, "https://github.com/vitejs/vite/issues/15012"].map((url) => [url, { status: 200, checked: "2026-10-20" }]))),
  });
  const context = { root, urlCache: "claims-urls.json", network: false };
  const failures = async (check) => (await verify([check], context)).map((failure) => failure.message);
  assert.deepEqual(await failures({ urlOk: pinned }), []);
  assert.deepEqual(await failures({ urlOk: "https://github.com/vitejs/vite/issues/15012" }), []);
  for (const url of [branch, folder, tag, short]) {
    const messages = await failures({ urlOk: url });
    assert.equal(messages.length, 1, url);
    assert.match(messages[0], /follows a branch or tag, so it answers after the file changes and backs nothing in it\. Pin it to a commit: https:\/\/github\.com\/<owner>\/<repo>\/blob\/<40-character commit hash>\/<path>#L<line>\./);
  }
});

test("verify: sources must exist where they can be checked offline", async () => {
  const root = verifyFixture();
  const context = { root, urlCache: "claims-urls.json", network: false };
  const failures = async (sources) => (await verify([], context, sources)).map((failure) => failure.message);
  assert.deepEqual(await failures([{ file: "app.css", line: 2 }, { evidence: "screens/one/task.md" }, { spec: "https://www.w3.org/TR/WCAG22/" }]), []);
  assert.match((await failures([{ file: "app.css", line: 9 }]))[0], /app\.css has 2 lines, not 9/);
  assert.match((await failures([{ evidence: "gone.json" }]))[0], /gone\.json does not exist/);
  assert.match((await failures([{ test: "scripts/a.test.mjs::nope" }]))[0], /has no test "nope"/);
  assert.match((await failures([{ spec: "https://github.com/ourostack/ouro-ui/blob/main/gone.md" }]))[0], /gone\.md does not exist/);
  assert.deepEqual(await failures([{ spec: "https://github.com/ourostack/ouro-ui/blob/main/app.css#L2" }]), []);
});

test("verify: package.json's repository field names the repository's GitHub addresses, in any form npm accepts", async () => {
  const forms = ["github:acme/app", "git+https://github.com/acme/app.git", "https://github.com/acme/app", { url: "git@github.com:acme/app.git" }];
  for (const repository of forms) {
    const root = fixture({ "package.json": JSON.stringify({ name: "app", repository }), "app.css": "a {}\n" });
    const failures = (await verify([], { root, urlCache: "claims-urls.json", network: false }, [{ spec: "https://github.com/acme/app/blob/main/gone.md" }, { spec: "https://github.com/acme/app/blob/main/app.css" }])).map((failure) => failure.message);
    assert.deepEqual(failures, ["gone.md does not exist."], JSON.stringify(repository));
  }
});

test("verify: with no repository field, the origin remote names the repository's GitHub addresses", async () => {
  const root = fixture({ "package.json": JSON.stringify({ name: "app" }), "app.css": "a {}\n" });
  assert.equal(spawnSync("git", ["init", "--quiet"], { cwd: root }).status, 0);
  assert.equal(spawnSync("git", ["remote", "add", "origin", "git@github.com:acme/app.git"], { cwd: root }).status, 0);
  const failures = (await verify([], { root, urlCache: "claims-urls.json", network: false }, [{ spec: "https://github.com/acme/app/blob/main/gone.md" }, { spec: "https://github.com/acme/app/blob/main/app.css" }])).map((failure) => failure.message);
  assert.deepEqual(failures, ["gone.md does not exist."]);
});

test("verify: with no repository field and no GitHub origin, a GitHub address fails and names the field to add, never Ouro UI's repository", async () => {
  const root = fixture({ "package.json": JSON.stringify({ name: "app" }), "app.css": "a {}\n" });
  const failures = async (sources) => (await verify([], { root, urlCache: "claims-urls.json", network: false }, sources)).map((failure) => failure.message);
  assert.deepEqual(await failures([{ spec: "https://www.w3.org/TR/WCAG22/" }]), []);
  const messages = await failures([{ spec: "https://github.com/ourostack/ouro-ui/blob/main/gone.md" }]);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Add "repository": "github:<owner>\/<repo>" to package\.json\./);
});

test("surfaces: every tracked prose file is linted or declared generated, evidence or input with a reason", () => {
  requireRegistry();
  const listed = surfaces(repo);
  for (const entry of listed) assert.ok(entry.mode === "lint" || entry.reason, `${entry.file} is ${entry.mode} with no reason`);
  const mode = (file) => listed.find((entry) => entry.file === file)?.mode;
  assert.equal(mode("README.md"), "lint");
  assert.equal(mode("AGENTS.md"), "lint");
  assert.equal(mode("site/public/llms.txt"), "lint");
  assert.equal(mode("docs/Button.md"), "lint");
  assert.equal(mode("registry.json"), "lint");
  assert.equal(mode("docs/guides/why-no-skill.md"), "generated");
  assert.equal(mode("registry/ouro/lib/ouro/claims.ts"), "lint");
  assert.equal(mode("site/src/copy.ts"), "lint");
});

test("the allow-list drops exact story sentences, and an entry that matches nothing fails", () => {
  const allowed = [{ file: "a.ts", sentence: "All stop.", reason: "story" }, { file: "a.ts", sentence: "Gone.", reason: "story" }];
  const findings = [{ file: "a.ts", sentence: "All stop.", kinds: ["all"], message: "m" }, { file: "a.ts", sentence: "All go.", kinds: ["all"], message: "n" }];
  const result = applyAllowed(findings, allowed);
  assert.deepEqual(result.findings.map((finding) => finding.sentence), ["All go."]);
  assert.match(result.unused[0].message, /"Gone\." \(a\.ts\) matches no finding any more/);
  // A malformed claim is never allowed, only an unsourced sentence.
  assert.equal(applyAllowed([{ file: "a.ts", sentence: "All stop.", message: "bad claim" }], allowed).findings.length, 1);
});

test("checkClaims over a fixture: the CLI fails on an unsourced claim, then passes once it is sourced", () => {
  const root = fixture({
    "package.json": "{}",
    "registry.json": JSON.stringify({ items: [{ type: "registry:ui" }] }),
    "README.md": "# Fixture\n\nShips 1 component.\n",
  });
  const run = () => spawnSync(process.execPath, [script, "check", "--root", root], { encoding: "utf8" });
  const failed = run();
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /README\.md:3: "Ships 1 component\." states a number/);
  writeFileSync(join(root, "README.md"), '# Fixture\n\nShips [1 component](registry.json "verify:count(registry:ui)=1").\n');
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /1 claim verified/);
  writeFileSync(join(root, "README.md"), '# Fixture\n\nShips [2 components](registry.json "verify:count(registry:ui)=2").\n');
  const stale = run();
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /README\.md:3: .*counts 1, not 2/);
});

test("the lint command reads a pull request's title and body from the environment", () => {
  const run = (title, body) => spawnSync(process.execPath, [script, "lint", "--pr"], { encoding: "utf8", cwd: repo, env: { ...process.env, PR_TITLE: title, PR_BODY: body } });
  assert.equal(run("Fix the dialog's focus", "Moves focus back to the trigger.").status, 0);
  const failed = run("Fix the dialog's focus", "Every test passes now.");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /pull request body:1: "Every test passes now\." makes a universal claim/);
});

test("PR claims lint skips complete copied prompt blocks, but checks the surrounding body and incomplete blocks", () => {
  const start = "<!-- START COPILOT ORIGINAL PROMPT -->";
  const end = "<!-- END COPILOT ORIGINAL PROMPT -->";
  const claim = "Every test passes now.";
  const run = (body, args = []) => spawnSync(process.execPath, [script, "lint", "--pr", ...args], {
    encoding: "utf8", cwd: repo, env: { ...process.env, PR_AUTHOR: "", PR_TITLE: "Fix the dialog", PR_BODY: body },
  });
  const block = `${start}\n<details>\n<summary>Original prompt</summary>\n\n${claim}\n\n</details>\n${end}`;
  assert.equal(run(`${block}\n${block}`).status, 0);
  const outside = run(`${claim}\n${block}\n${claim}`);
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /pull request body:1: "Every test passes now\."/);
  assert.match(outside.stderr, /pull request body:10: "Every test passes now\."/);
  assert.doesNotMatch(outside.stderr, /pull request body:6:/);
  // What GitHub writes since it dropped the end marker: the prompt quoted in a section of its own.
  const quoted = `${start}\n\n\n<details>\n\n<summary>Original prompt</summary>\n\n> ${claim}\n> \n> </details>\n> ${claim}\n\n\n</details>`;
  assert.equal(run(quoted).status, 0);
  assert.equal(run(quoted.replaceAll("\n", "\r\n")).status, 0);
  const after = run(`${claim}\n${quoted}\n\n${claim}`);
  assert.equal(after.status, 1);
  assert.equal(after.stderr.match(/pull request body:\d+:/g).join(), "pull request body:1:,pull request body:17:");
  assert.equal(run(quoted.replace(`> ${claim}\n> \n`, `${claim}\n> \n`)).status, 1);
  const unfinished = run(`${start}\n${claim}`);
  assert.equal(unfinished.status, 1);
  assert.match(unfinished.stderr, /pull request body:2: "Every test passes now\."/);
  const laterUnfinished = run(`${block}\n${start}\n${claim}`);
  assert.equal(laterUnfinished.status, 1);
  assert.match(laterUnfinished.stderr, /pull request body:10: "Every test passes now\."/);
  assert.equal(run(block, ["--title", claim]).status, 1);
  const root = fixture({ "body.md": block });
  assert.equal(run(claim, ["--body-file", join(root, "body.md")]).status, 0);
  const draft = spawnSync(process.execPath, [script, "lint", "--stdin"], { encoding: "utf8", cwd: repo, input: block });
  assert.equal(draft.status, 1);
});

test("the lint command lints only the title of a Dependabot pull request, whose body quotes its upstream's release notes", () => {
  const run = (author, title, body) => spawnSync(process.execPath, [script, "lint", "--pr"], { encoding: "utf8", cwd: repo, env: { ...process.env, PR_AUTHOR: author, PR_TITLE: title, PR_BODY: body } });
  const quoted = "Release notes: every test passes now.";
  const bump = "chore(deps): bump pnpm/action-setup from 6.1.0 to 6.1.1";
  assert.equal(run("dependabot[bot]", bump, quoted).status, 0);
  // The title is still ours to check, and nobody else's body is skipped.
  assert.equal(run("dependabot[bot]", "Build(deps): bump ourostack/flow-review from 0.3.0 to 0.5.3", quoted).status, 0);
  assert.equal(run("dependabot[bot]", "Bump actions/checkout from 5.1.0 to 7.0.1", quoted).status, 0);
  for (const grouped of ["Bump parse5 from 7.3.0 to 8.1.1 in /deploy/eval/u/tools in the security group across 1 directory", "Bump the security group across 2 directories with 3 updates", "Bump the minor-and-patch group with 9 updates", "Bump the security group in /api with 2 updates", "Bump vitest and @vitest/coverage-v8", "chore(deps): bump @babel/core, storybook and vite8 in /site"]) assert.equal(run("dependabot[bot]", grouped, quoted).status, 0, grouped);
  assert.equal(run("dependabot[bot]", "Bump actions/checkout from 5.1.0 to 7.0.1 and make every test pass", quoted).status, 1);
  assert.equal(run("dependabot[bot]", "Bump the security group with 3 updates and make every test pass", quoted).status, 1);
  const passed = spawnSync(process.execPath, [script, "lint", "--pr", "--title", bump], { encoding: "utf8", cwd: repo, env: { ...process.env, PR_AUTHOR: "dependabot[bot]", PR_BODY: "" } });
  assert.equal(passed.status, 1, "a title passed as an option is linted, whoever PR_AUTHOR names");
  const title = run("dependabot[bot]", "Every test passes now.", quoted);
  assert.equal(title.status, 1);
  assert.match(title.stderr, /pull request title:1: "Every test passes now\." makes a universal claim/);
  assert.equal(run("arimendelow", bump, quoted).status, 1);
  assert.equal(run("dependabot-lookalike", bump, quoted).status, 1);
  assert.equal(run("", bump, quoted).status, 1);
});

test("the lint command fetches a link that only a pull request's text cites, and leaves the URL cache alone", async () => {
  // The full check fails a cache entry no file cites, so a link cited only in the title, the
  // body or a draft is fetched when it is linted, and never written to the cache.
  const server = createServer((request, response) => {
    response.statusCode = request.url === "/ok" ? 200 : 404;
    response.end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const at = (path) => `http://127.0.0.1:${server.address().port}${path}`;
  const root = fixture({ "claims-urls.json": "{}\n" });
  const run = (args, env = {}, input = "") =>
    new Promise((done) => {
      const child = spawn(process.execPath, [script, "lint", ...args, "--root", root], { env: { ...process.env, ...env } });
      let stderr = "";
      child.stderr.on("data", (chunk) => (stderr += chunk));
      child.on("close", (status) => done({ status, stderr }));
      child.stdin.end(input);
    });
  const cited = (path) => `Base UI [hides the button](${at(path)} "verify:urlOk(${at(path)})").`;
  try {
    const passed = await run(["--pr"], { PR_TITLE: "Fix the toast", PR_BODY: cited("/ok") });
    assert.equal(passed.status, 0, passed.stderr);
    const gone = await run(["--pr"], { PR_TITLE: "Fix the toast", PR_BODY: cited("/gone") });
    assert.equal(gone.status, 1);
    assert.match(gone.stderr, /answered 404/);
    assert.doesNotMatch(gone.stderr, /commit/);
    const draft = await run(["--stdin", "--name", "pull request body"], {}, cited("/ok"));
    assert.equal(draft.status, 0, draft.stderr);
    assert.equal(readFileSync(join(root, "claims-urls.json"), "utf8"), "{}\n");
  } finally {
    server.close();
  }
});

test("the lint command reads a draft from stdin under the name it is given", () => {
  const run = (input) => spawnSync(process.execPath, [script, "lint", "--stdin", "--name", "pull request body"], { encoding: "utf8", cwd: repo, input });
  assert.equal(run("Moves focus back to the trigger.").status, 0);
  const failed = run("Every test passes now.");
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /^pull request body:1: "Every test passes now\." makes a universal claim/);
});

test("checkClaims over the repository: every surface passes", async () => {
  requireRegistry();
  const result = await checkClaims({ root: repo, network: false });
  assert.deepEqual(result.failures.map((failure) => failure.message).slice(0, 20), []);
});

test("ciJob reads the required checks at the base ref, so a pull request cannot add its own", async () => {
  const root = verifyFixture();
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.email=a@b.c", "-c", "user.name=a", "add", ".");
  git("-c", "user.email=a@b.c", "-c", "user.name=a", "commit", "-qm", "base");
  writeFileSync(join(root, ".github/required-checks.json"), JSON.stringify(["ci", "end to end", "lane"]));
  const failures = async (context) => (await verify([{ ciJob: "lane" }], { root, urlCache: "claims-urls.json", ...context })).map((failure) => failure.message);
  assert.match((await failures({ baseRef: "HEAD" }))[0], /"lane" is not a required check/);
  assert.deepEqual(await failures({}), []);
});

test("ciJob reads the pull request's list of required checks only when the base has none, and the ratchet makes it name each check it adds", async () => {
  const root = verifyFixture();
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("rm", "-q", "--cached", ".github/required-checks.json");
  git("-c", "user.email=a@b.c", "-c", "user.name=a", "add", "--", ".", ":!.github/required-checks.json");
  git("-c", "user.email=a@b.c", "-c", "user.name=a", "commit", "-qm", "base without the list");
  writeFileSync(join(root, ".github/required-checks.json"), JSON.stringify(["ci", "lane"]));
  const failures = async (ciJob) => (await verify([{ ciJob }], { root, urlCache: "claims-urls.json", baseRef: "HEAD" })).map((failure) => failure.message);
  assert.deepEqual(await failures("lane"), []);
  const problems = (body) => policyProblems({ base: {}, head: {}, body, baseChecks: [], headChecks: ["ci", "lane"] }).map((problem) => problem.message);
  assert.deepEqual(problems("Required: `ci`."), [
    '.github/required-checks.json adds "lane"; name it in the pull request\'s description, so a reviewer checks it against the branch\'s rules.',
  ]);
  assert.deepEqual(problems("Required: `ci` and `lane`."), []);
  assert.deepEqual(policyProblems({ base: {}, head: {}, body: "", baseChecks: ["ci", "lane"], headChecks: ["ci", "lane"] }), []);
});

test("ciJob expands a matrix job's name from its matrix, so a name made only of expressions matches no required check", async () => {
  const root = verifyFixture();
  writeFileSync(
    join(root, ".github/workflows/lanes.yml"),
    [
      "name: Lanes",
      "on: push",
      "jobs:",
      "  reader:",
      "    name: ${{ matrix.project }} (${{ matrix.os }})",
      "    strategy:",
      "      matrix:",
      "        include:",
      "          - os: macos-15",
      "            project: voiceover",
      "    runs-on: ${{ matrix.os }}",
      "  install:",
      "    strategy:",
      "      matrix:",
      "        variant: [plain, themed]",
      "        preset: [nova]",
      "        include:",
      "          - variant: plain",
      "            preset: vega",
      "    name: install (${{ matrix.variant }}, ${{ matrix.preset }})",
      "    runs-on: ubuntu-latest",
      "",
    ].join("\n"),
  );
  writeFileSync(join(root, ".github/required-checks.json"), JSON.stringify(["ci", "install (plain, vega)"]));
  const failures = async (ciJob) => (await verify([{ ciJob, workflow: "lanes.yml" }], { root, urlCache: "claims-urls.json" })).map((failure) => failure.message);
  assert.match((await failures("reader"))[0], /"reader" is not a required check/);
  assert.deepEqual(await failures("install"), []);
});

test("generated surfaces are linted: registry.json, README regions and llms.txt items, with claims carried from their sources", async () => {
  const root = fixture({
    "package.json": "{}",
    "claims.config.json": JSON.stringify({
      surfaces: [{ match: "\\.(md|txt)$", mode: "markdown" }, { match: "^registry\\.json$", mode: "registry" }, { match: "^registry/.*\\.tsx?$", mode: "jsdoc" }],
      generated: ["^registry\\.json$", "^README\\.md$", "^llms\\.txt$"],
      generators: ["scripts/gen.mts"],
    }),
    "vitest.config.ts": "export default { thresholds: { lines: 100 } };\n",
    "lib/claims.ts": readFileSync(join(repo, "registry/ouro/lib/ouro/claims.ts"), "utf8"),
    "registry/a.tsx": '/**\n * Every row is 44px tall.\n *\n * @claim "Every row is 44px tall" registry/a.tsx verify:fileLine(registry/a.tsx, /44px/)\n */\nexport function A() {}\n',
    // A part's JSDoc says "Part: …"; the parts page drops the label and capitalizes the rest.
    "registry/b.tsx": '/**\n * Part: the panel, 18rem wide.\n *\n * @claim "the panel, 18rem wide" registry/b.tsx verify:fileLine(registry/b.tsx, /18rem/)\n */\nexport function B() {}\n',
    "scripts/gen.mts": 'import { claim } from "../lib/claims.ts";\nexport const docs = `Its tests make ${claim("the installed files reach 100% coverage", { source: { file: "vitest.config.ts" }, verify: { fileLine: "vitest.config.ts", pattern: "lines: 100" } })}.`;\n',
    "registry.json": JSON.stringify({
      items: [
        { name: "a", type: "registry:ui", description: "Every row is 44px tall.", docs: "Its tests make the installed files reach 100% coverage." },
        { name: "b", type: "registry:lib", description: "Its tests make the installed files reach 99% coverage.", docs: "--- vite.config.ts\nexport default { server: { port: 5173 } };\n\nEvery helper ships." },
      ],
    }),
    "README.md": "# R\n\n<!-- items:start -->\nEvery row is 44px tall.\n\nAll items are tested.\n<!-- items:end -->\n",
    "llms.txt": "# R\n\n## Items\n\n- a: Every row is 44px tall.\n- b: It supports every theme.\n- c: The panel, 18rem wide.\n",
  });
  const { failures } = await checkClaims({ root });
  const found = failures.map((failure) => failure.message.split(" (It reads")[0].replace(/ (states|makes|says|claims)[^"]*$/, ""));
  assert.deepEqual(found.sort(), [
    'README.md:6: "All items are tested."',
    'llms.txt:6: "b: It supports every theme."',
    'registry.json:items[1].description:1: "Its tests make the installed files reach 99% coverage."',
    'registry.json:items[1].docs:4: "Every helper ships."',
  ]);
});

test("a generated surface git ignores is still linted", async () => {
  const root = fixture({
    "package.json": "{}",
    "claims.config.json": JSON.stringify({ surfaces: [{ match: "\\.(md|txt)$", mode: "markdown" }, { match: "^registry\\.json$", mode: "registry" }], generated: ["^registry\\.json$", "^site/public/llms\\.txt$"] }),
    ".gitignore": "/registry.json\n/site/public/llms.txt\n/notes.md\n",
    "README.md": "# R\n",
    "registry.json": JSON.stringify({ items: [{ name: "a", type: "registry:ui", description: "It supports every theme." }] }),
    "site/public/llms.txt": "# R\n\n- b: It works in every browser.\n",
    // Ignored and not generated: not a surface.
    "notes.md": "# N\n\nAll of it ships.\n",
  });
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  assert.deepEqual(surfaces(root).map((entry) => entry.file).sort(), ["README.md", "registry.json", "site/public/llms.txt"]);
  const { failures } = await checkClaims({ root });
  assert.deepEqual(failures.map((failure) => failure.message.split(":")[0]).sort(), ["registry.json", "site/public/llms.txt"]);
});

test("exemptions ratchet against the base ref: a new one must carry a reason and be named in the pull request", () => {
  const base = { allowed: [{ file: "a.ts", sentence: "All stop.", reason: "story" }], notLinted: [{ match: "^docs/", mode: "generated", reason: "gen-docs" }], instructionVerbs: ["run", "add"] };
  const head = {
    allowed: [...base.allowed, { file: "a.ts", sentence: "All good.", reason: "story" }],
    notLinted: [...base.notLinted, { match: "^site/", mode: "input", reason: "" }],
    instructionVerbs: [...base.instructionVerbs, "record"],
  };
  const problems = policyProblems({ base, head, body: 'Allows "All good." in the story.' }).map((problem) => problem.message);
  assert.deepEqual(problems, [
    'claims.config.json: notLinted adds "^site/" with no reason. Give it one.',
    'claims.config.json: notLinted adds "^site/"; name it in the pull request\'s description, so a reviewer sees the exemption.',
    'claims.config.json: instructionVerbs adds "record"; name it in the pull request\'s description, so a reviewer sees the exemption.',
  ]);
  assert.deepEqual(policyProblems({ base, head: base, body: "" }), []);
  // What drops findings or widens what counts as required is an exemption too.
  const wider = {
    ...base,
    generated: ["^README\\.md$", "^docs/"],
    requiredTests: [{ match: "\\.test\\.tsx?$", job: "ci" }, { match: "^scripts/kits/", job: "ci" }],
    surfaces: [{ match: "\\.md$", mode: "markdown", exclude: "^docs/" }],
  };
  const widerBase = { ...base, generated: ["^README\\.md$"], requiredTests: [{ match: "\\.test\\.tsx?$", job: "ci" }], surfaces: [{ match: "\\.md$", mode: "markdown" }] };
  // Narrowing what is read is an exemption too: removing or changing a surface, a generator or a generated file.
  const read = { ...base, surfaces: [{ match: "\\.md$", mode: "markdown" }, { match: "^src/", mode: "copy" }], generators: ["scripts/gen.mts"], generated: ["^docs/"], urlMaxAgeDays: 30 };
  const narrower = { ...read, surfaces: [{ match: "\\.md$", mode: "jsdoc" }], generators: [], generated: [], urlMaxAgeDays: 100000 };
  assert.deepEqual(policyProblems({ base: read, head: narrower, body: "" }).map((problem) => problem.message), [
    'claims.config.json: generated removes "^docs/"; name it in the pull request\'s description, so a reviewer sees the exemption.',
    'claims.config.json: surfaces changes "\\.md$"; name it in the pull request\'s description, so a reviewer sees the exemption.',
    'claims.config.json: surfaces removes "^src/"; name it in the pull request\'s description, so a reviewer sees the exemption.',
    'claims.config.json: generators removes "scripts/gen.mts"; name it in the pull request\'s description, so a reviewer sees the exemption.',
    "claims.config.json: urlMaxAgeDays rises from 30 to 100000; name urlMaxAgeDays in the pull request's description, so a reviewer sees the exemption.",
  ]);
  assert.deepEqual(policyProblems({ base: read, head: narrower, body: 'Changes "\\.md$", removes "^src/", "scripts/gen.mts" and "^docs/", and raises urlMaxAgeDays.' }), []);
  // A base without urlMaxAgeDays has the default's 30 days.
  assert.equal(policyProblems({ base, head: { ...base, urlMaxAgeDays: 31 }, body: "" }).length, 1);
  assert.deepEqual(policyProblems({ base: read, head: { ...read, urlMaxAgeDays: 7 }, body: "" }), []);
  assert.deepEqual(policyProblems({ base: widerBase, head: wider, body: "" }).map((problem) => problem.message), [
    'claims.config.json: generated adds "^docs/"; name it in the pull request\'s description, so a reviewer sees the exemption.',
    'claims.config.json: requiredTests adds "^scripts/kits/ in ci" with no reason. Give it one.',
    'claims.config.json: requiredTests adds "^scripts/kits/ in ci"; name it in the pull request\'s description, so a reviewer sees the exemption.',
    'claims.config.json: surfaces changes "\\.md$"; name it in the pull request\'s description, so a reviewer sees the exemption.',
  ]);
});

test("the URL cache: new or changed entries are fetched again, and an entry no claim cites fails", () => {
  const base = { "https://a.example/": { status: 200, checked: "2026-10-01" }, "https://b.example/": { status: 200, checked: "2026-10-01" } };
  const head = { ...base, "https://b.example/": { status: 200, checked: "2026-10-02" }, "https://c.example/": { status: 200, checked: "2026-10-02" }, "https://old.example/": { status: 200, checked: "2026-10-01" } };
  const review = urlCacheReview(base, head, new Set(["https://a.example/", "https://b.example/", "https://c.example/"]));
  assert.deepEqual(review.refresh, ["https://b.example/", "https://c.example/", "https://old.example/"]);
  assert.deepEqual(review.uncited, ["https://old.example/"]);
});

test("input evidence URLs are checked and count as citations in the URL cache", async () => {
  const cited = "https://github.com/acme/app/actions/runs/123";
  const invalid = "https://github.com/acme/app/actions/runs/456";
  const uncited = "https://github.com/acme/app/actions/runs/789";
  const root = fixture({
    "claims.config.json": JSON.stringify({
      surfaces: [{ match: "\\.md$", mode: "markdown" }],
      notLinted: [{ match: "^input/", mode: "input", reason: "machine-readable evidence" }],
      urlCache: "scripts/claims-urls.json",
    }),
    "README.md": "# Claims test\n",
    "input/raise.md": `ceiling-raise: sample +1 bytes.\n\n[^run]: ${cited} verify:urlOk(${cited})\n[^bad]: ${invalid} verify:urlOk(${invalid})\n[^bad-again]: ${invalid} verify:urlOk(${invalid})\n\n${uncited}\n`,
    "scripts/claims-urls.json": JSON.stringify({
      [cited]: { status: 200, checked: "2026-10-01" },
      [invalid]: { status: 404, checked: "2026-10-01" },
      [uncited]: { status: 200, checked: "2026-10-01" },
    }),
  });

  const { failures } = await checkClaims({ root });
  assert.equal(failures.length, 2);
  assert.match(failures[0].message, new RegExp(`${invalid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} answered 404`));
  assert.equal(failures[1].message, `scripts/claims-urls.json: ${uncited} is cited by no claim or input evidence. Remove it.`);
});

test("orderUrlCache keeps existing entries in place, places new entries by URL hash, and lets git merge-file merge two concurrent CI job URLs without conflict", async () => {
  // Existing entries keep their exact order even when not alphabetically sorted, updates stay in place, and removals drop cleanly.
  const customOrder = {
    "https://z.example/": { status: 200, checked: "2026-12-10" },
    "https://a.example/": { status: 200, checked: "2026-12-10" },
    "https://m.example/": { status: 200, checked: "2026-12-10" },
  };
  const updated = orderUrlCache(customOrder, {
    "https://m.example/": { status: 200, checked: "2026-12-14" },
    "https://z.example/": { status: 200, checked: "2026-12-14" },
  });
  assert.deepEqual(Object.keys(updated), ["https://z.example/", "https://m.example/"]);
  // Inserting into an empty cache is deterministic regardless of input key order.
  const emptyA = orderUrlCache({}, { "https://b.example/": { status: 200 }, "https://a.example/": { status: 200 } });
  const emptyB = orderUrlCache({}, { "https://a.example/": { status: 200 }, "https://b.example/": { status: 200 } });
  assert.deepEqual(Object.keys(emptyA), Object.keys(emptyB));

  // Deterministic merge test against fixed sequential GitHub CI job URLs on top of the real cache.
  const realBase = JSON.parse(readFileSync(join(repo, "scripts/claims-urls.json"), "utf8"));
  const realBaseText = `${JSON.stringify(realBase, null, 2)}\n`;
  const ghJobA = "https://github.com/ourostack/ouro-ui/actions/runs/49500000001/job/152500000001";
  const ghJobB = "https://github.com/ourostack/ouro-ui/actions/runs/49500000002/job/152500000002";
  const ghA = `${JSON.stringify(orderUrlCache(realBase, { ...realBase, [ghJobA]: { status: 200, checked: "2026-12-14" } }), null, 2)}\n`;
  const ghB = `${JSON.stringify(orderUrlCache(realBase, { ...realBase, [ghJobB]: { status: 200, checked: "2026-12-14" } }), null, 2)}\n`;
  const scratchGh = scratchDir("claims-urls-gh-merge-");
  writeFileSync(join(scratchGh, "base.json"), realBaseText);
  writeFileSync(join(scratchGh, "a.json"), ghA);
  writeFileSync(join(scratchGh, "b.json"), ghB);
  const mergedGh = spawnSync("git", ["merge-file", "-p", join(scratchGh, "a.json"), join(scratchGh, "base.json"), join(scratchGh, "b.json")], { encoding: "utf8" });
  assert.equal(mergedGh.status, 0, `expected clean git merge-file:\n${mergedGh.stdout}\n${mergedGh.stderr}`);
  const parsedGh = JSON.parse(mergedGh.stdout);
  assert.equal(parsedGh[ghJobA]?.status, 200);
  assert.equal(parsedGh[ghJobB]?.status, 200);
  assert.equal(Object.keys(parsedGh).length, Object.keys(realBase).length + 2);

  // End-to-end checkClaims --network test: two branches each save a new CI job URL through
  // saveUrlCache on top of the same base cache and merge cleanly with git merge-file.
  const server = createServer((request, response) => {
    response.statusCode = 200;
    response.end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const baseEntries = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [
        `${origin}/ourostack/ouro-ui/actions/runs/${48_000_000_000 + i}/job/${148_000_000_000 + i}`,
        { status: 200, checked: "2026-12-14" },
      ]),
    );
    const baseText = `${JSON.stringify(baseEntries, null, 2)}\n`;
    const jobA = `${origin}/ourostack/ouro-ui/actions/runs/49500000001/job/152500000001`;
    const slotOf = (url) => Object.keys(orderUrlCache(baseEntries, { ...baseEntries, [url]: { status: 200, checked: "2026-12-14" } })).indexOf(url);
    const slotA = slotOf(jobA);
    let jobB = `${origin}/ourostack/ouro-ui/actions/runs/49500000002/job/152500000002`;
    for (let step = 2; slotOf(jobB) === slotA; step++) jobB = `${origin}/ourostack/ouro-ui/actions/runs/${49_500_000_000 + step}/job/${152_500_000_000 + step}`;
    const makeBranch = (jobUrl) =>
      fixture({
        "claims.config.json": JSON.stringify({ urlCache: "claims-urls.json", surfaces: [{ match: "^note\\.md$", mode: "markdown" }] }),
        "claims-urls.json": baseText,
        "note.md": `CI measured [10 bytes](${jobUrl} "verify:urlOk(${jobUrl})").\n`,
      });
    const branchA = makeBranch(jobA);
    const branchB = makeBranch(jobB);
    const resA = await checkClaims({ root: branchA, network: true, files: ["note.md"] });
    const resB = await checkClaims({ root: branchB, network: true, files: ["note.md"] });
    assert.deepEqual(resA.failures, []);
    assert.deepEqual(resB.failures, []);

    // Neither branch touches the final entry's closing brace (new keys always insert before an existing key).
    const keysBase = Object.keys(baseEntries);
    const textA = readFileSync(join(branchA, "claims-urls.json"), "utf8");
    const textB = readFileSync(join(branchB, "claims-urls.json"), "utf8");
    assert.equal(Object.keys(JSON.parse(textA)).at(-1), keysBase.at(-1));
    assert.equal(Object.keys(JSON.parse(textB)).at(-1), keysBase.at(-1));
    assert.notEqual(Object.keys(JSON.parse(textA)).indexOf(jobA), Object.keys(JSON.parse(textB)).indexOf(jobB));

    const scratch = scratchDir("claims-urls-merge-");
    writeFileSync(join(scratch, "base.json"), baseText);
    writeFileSync(join(scratch, "a.json"), textA);
    writeFileSync(join(scratch, "b.json"), textB);
    const merged = spawnSync("git", ["merge-file", "-p", join(scratch, "a.json"), join(scratch, "base.json"), join(scratch, "b.json")], { encoding: "utf8" });
    assert.equal(merged.status, 0, `expected clean git merge-file:\n${merged.stdout}\n${merged.stderr}`);
    const parsed = JSON.parse(merged.stdout);
    assert.equal(parsed[jobA]?.status, 200);
    assert.equal(parsed[jobB]?.status, 200);
    assert.equal(Object.keys(parsed).length, keysBase.length + 2);
  } finally {
    server.close();
  }
});

test("verify --network fails when an address no longer answers as the cache says", async () => {
  const server = createServer((request, response) => {
    response.statusCode = 404;
    response.end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}/spec`;
  const root = fixture({ "claims-urls.json": JSON.stringify({ [url]: { status: 200, checked: "2026-10-01" } }) });
  try {
    const failures = (await verify([{ urlOk: url }], { root, urlCache: "claims-urls.json", network: true })).map((failure) => failure.message);
    assert.match(failures[0], /answered 404, where the cache had 200/);
  } finally {
    server.close();
  }
});

test("verify --network keeps the cached good answer when the host is briefly down, and still fails a gone address", async () => {
  let statusCode = 503;
  const server = createServer((request, response) => {
    response.statusCode = statusCode;
    response.end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}/spec`;
  const root = fixture({ "claims-urls.json": JSON.stringify({ [url]: { status: 200, checked: "2026-10-01" } }) });
  try {
    const down = await verify([{ urlOk: url }], { root, urlCache: "claims-urls.json", network: true });
    assert.deepEqual(down.map((failure) => failure.message), []);
    statusCode = 404;
    const gone = (await verify([{ urlOk: url }], { root, urlCache: "claims-urls.json", network: true })).map((failure) => failure.message);
    assert.match(gone[0], /answered 404, where the cache had 200/);
  } finally {
    server.close();
  }
}, { timeout: 60000 });

test("verify --network fails on a committed answer older than the cache's age limit, so the weekly run asks for a refresh", async () => {
  const server = createServer((request, response) => {
    response.statusCode = 200;
    response.end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}/spec`;
  const run = async (checked) => {
    const root = fixture({ "claims-urls.json": JSON.stringify({ [url]: { status: 200, checked } }) });
    const context = { root, urlCache: "claims-urls.json", network: true, config: { urlMaxAgeDays: 30 }, today: "2026-11-30" };
    return (await verify([{ urlOk: url }], context)).map((failure) => failure.message);
  };
  try {
    assert.deepEqual(await run("2026-11-01"), []);
    const stale = await run("2026-10-30");
    assert.match(stale[0], /checked 2026-10-30, more than 30 days before 2026-11-30/);
    assert.match(stale[0], /commit the refreshed/);
  } finally {
    server.close();
  }
});

test("the repository's exemptions are narrow: a fixtures folder in shipped code is linted, the install fixtures are not", () => {
  const config = loadConfig(repo);
  assert.equal(classify("registry/ouro/components/ouro/fixtures/a.tsx", config).mode, "lint");
  assert.equal(classify("site/src/fixture/copy.ts", config).mode, "lint");
  assert.equal(classify("test/install-fixture/README.md", config).mode, "input");
  assert.equal(classify("registry.json", config).mode, "lint");
});

test("the usage pages an install brings are not linted, here or in an app with its own config, and the app's own Markdown is", () => {
  const app = { ...DEFAULT_CONFIG, notLinted: [] };
  for (const file of ["src/components/ouro/README.md", "app/components/ouro/dialog/confirm-dialog.usage.md", "src/lib/ouro/toast.usage.md"]) assert.equal(classify(file, app).mode, "generated", file);
  for (const file of ["registry/ouro/components/ouro/README.md", "registry/ouro/components/ouro/button/button.usage.md"]) assert.equal(classify(file, loadConfig(repo)).mode, "generated", file);
  for (const file of ["README.md", "src/components/README.md", "docs/api.usage.md", "src/components/ouro/button/NOTES.md"]) assert.equal(classify(file, app).mode, "lint", file);
});

test("the claims checker ships in lib-claims and runs in an app", () => {
  requireRegistry();
  const registry = JSON.parse(readFileSync(join(repo, "registry.json"), "utf8"));
  const item = registry.items.find((entry) => entry.name === "lib-claims");
  assert.deepEqual(item.files.map((file) => file.target).sort(), ["@lib/ouro/claims-check.mjs", "@lib/ouro/claims.ts", "@lib/ouro/claims.usage.md"]);
  const app = fixture({
    "package.json": JSON.stringify({ name: "app", type: "module" }),
    "README.md": "# App\n\nOur checkout passes axe in every theme.\n",
    "src/checkout.test.tsx": 'import { test } from "vitest";\ntest("checkout passes axe", () => {});\n',
    "src/copy.ts": 'import { claim } from "./lib/ouro/claims";\nexport const LINE = claim("Checkout passes axe in every theme.", { source: { test: "src/checkout.test.tsx::checkout passes axe" }, verify: { testExists: "src/checkout.test.tsx::checkout passes axe" } });\nexport const NOTE = "Every page loads fast.";\n',
  });
  // The app's own TypeScript, as installed beside the checker.
  symlinkSync(join(repo, "node_modules"), join(app, "node_modules"), "dir");
  mkdirSync(join(app, "src/lib/ouro"), { recursive: true });
  copyFileSync(join(repo, "registry/ouro/lib/ouro/claims.ts"), join(app, "src/lib/ouro/claims.ts"));
  copyFileSync(join(repo, "registry/ouro/lib/ouro/claims-check.mjs"), join(app, "src/lib/ouro/claims-check.mjs"));
  const run = () => spawnSync(process.execPath, ["src/lib/ouro/claims-check.mjs", "check"], { cwd: app, encoding: "utf8" });
  const failed = run();
  assert.equal(failed.status, 1, failed.stderr);
  assert.match(failed.stderr, /README\.md:3: "Our checkout passes axe in every theme\." makes a universal claim/);
  assert.match(failed.stderr, /src\/copy\.ts:3: "Every page loads fast\."/);
  writeFileSync(join(app, "README.md"), '# App\n\nOur checkout passes axe in [every theme](src/checkout.test.tsx "verify:testExists(src/checkout.test.tsx::checkout passes axe)").\n');
  writeFileSync(join(app, "src/copy.ts"), readFileSync(join(app, "src/copy.ts"), "utf8").replace('export const NOTE = "Every page loads fast.";\n', ""));
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /2 claims verified/);
});

test("a release commit's registry.json lints as main's does: its docs messages name the version it records", async () => {
  const { buildRegistry, release } = await import("./registry.mts");
  // Built from the sources as main has it, unreleased, also on a release commit, whose registry.json is released already.
  const registry = buildRegistry(repo);
  const main = `${JSON.stringify(registry, null, 2)}\n`;
  const released = `${JSON.stringify(release(registry, "9.9.9"), null, 2)}\n`;
  const verbs = new Set(loadConfig(repo).instructionVerbs);
  const lint = (text) => lintRegistry(hooks.prepare("registry.json", text), { file: "registry.json", verbs }).findings.map((finding) => finding.message);
  assert.match(released, /Ouro UI v9\.9\.9\./);
  assert.deepEqual(lint(released), lint(main));
  // `pnpm registry --check` holds the stamp to the registry's own version; any other version is a claim to source.
  const other = released.replace(/"version": "9\.9\.9"/, '"version": "9.9.8"');
  assert.ok(lint(other).some((message) => /names a version/.test(message)));
});

test("the tests that read the generated registry.json say how to make it when it is missing", () => {
  const dir = scratchDir("ouro-registry-hint-");
  assert.throws(() => requireRegistry(dir), { message: "registry.json missing: run pnpm registry" });
  writeFileSync(join(dir, "registry.json"), "{}");
  assert.throws(() => requireRegistry(dir), { message: "registry.json missing: run pnpm registry" });
  mkdirSync(join(dir, "site/public"), { recursive: true });
  writeFileSync(join(dir, "site/public/llms.txt"), "");
  assert.doesNotThrow(() => requireRegistry(dir));
});

test("the lint sees a claim through Unicode format characters hidden in its words, and passes the same text without a claim", () => {
  const lint = (text) => lintPlain(text, { file: "pull request body" });
  for (const text of ["Ev\u200Bery test passes now.", "All\u00AD components pass axe.", "\uFEFFNo\u2060 test fails.", "It always\u200D works.", "Ev\u034Fery test passes.", "Ev\uFE0Fery test passes.", "Ev\u3164ery test passes.", "Ev\u2800ery test passes."]) {
    assert.equal(lint(text).length, 1, JSON.stringify(text));
  }
  // Inside a short quotation, which the lint reads as a mention, a hidden character must not hide the word either.
  assert.equal(lint('The report says "Ev\u200Bery test passes now."').length, 1);
  assert.equal(lint('The report says "Ev\u3164ery test passes now."').length, 1);
  assert.equal(lint("Moves \u{1F468}\u200D\u{1F373}\u200B focus back to the\u00AD trigger.").length, 0);
});

test("TypeScript copy: a claim word split by a hidden character in a short string is still read", () => {
  const copy = (text) => lintTypeScript(`const a = ${JSON.stringify(text)};`, { file: "site/src/copy.tsx", copy: true }).findings;
  assert.equal(copy("Every test").length, 1);
  assert.equal(copy("Ev\u200Bery test").length, 1);
  assert.equal(copy("It is the\u3164best on the market.").length, 1);
  assert.equal(copy("the\u3164best around").length, 1);
  assert.equal(copy("Every\u3164test passes now.").length, 1);
});

test("a blank-drawing filler between two words is read as a space, so a claim across it is still seen", () => {
  const lint = (text) => lintPlain(text, { file: "pull request body" });
  assert.equal(lint("It is the\u3164best on the market.").length, 1);
  assert.equal(lint("It is the\u2800best on the market.").length, 1);
  assert.equal(lint('The report says "the\u3164best around"').length, 1);
});

test("the lint sees a claim through control characters and invisible HTML entities in Markdown", () => {
  const plain = (text) => lintPlain(text, { file: "pull request body" }).length;
  const markdown = (text) => lintMarkdown(text, { file: "docs/a.md" }).length;
  assert.equal(plain("It al\u0001ways works."), 1);
  assert.equal(plain("It al\u007Fways works."), 1);
  assert.equal(plain("It al\u0090ways works."), 1);
  for (const hidden of ["&shy;", "&ZeroWidthSpace;", "&zwj;", "&NoBreak;", "<wbr>", "<wbr/>", "<!-- -->", "<span></span>"]) {
    assert.equal(markdown(`It al${hidden}ways works.`), 1, hidden);
  }
  for (const hidden of ["&ic;", "&ZeroWidthNonJoiner;", "&LeftToRightMark;", "<wbr>&shy;", "&shy;<wbr>", "<span class=\"x\">"]) {
    assert.equal(markdown(`It al${hidden}ways works.`), 1, hidden);
  }
  // Prose between two in-word comments, or between a bare < and >, is still read.
  assert.equal(markdown("a<!-- x --> always works <!-- y -->b."), 1);
  assert.equal(markdown("Run<br>Next sentence. Always works."), 1);
  // A long run of unclosed comments does not stall the lint.
  const started = Date.now();
  markdown("a<!--".repeat(20000));
  assert.ok(Date.now() - started < 2000, "unclosed comments are read in linear time");
  // A visible tag between words, and a clean sentence, are not changed.
  assert.equal(markdown("It works.<br>Run `pnpm test`."), 0);
  assert.equal(markdown("The tab\tand line\nbreaks stay: run it."), 0);
});

test("prose between a bare less-than and a later greater-than is read, and real tags are still masked", () => {
  const markdown = (text) => lintMarkdown(text, { file: "docs/a.md" }).length;
  assert.equal(markdown("If x<y it is always so and z>w."), 1);
  assert.equal(markdown("a<b and always c>d"), 1);
  assert.equal(markdown("a<i hello always world>b"), 1);
  // Real tags hold no claim of their own: their attributes are not read as prose.
  assert.equal(markdown('Press <kbd>Enter</kbd>, <Button variant="always on" size={big}>Go</Button> or <details open>.'), 0);
  assert.equal(markdown('See <img src="a.png" alt="every page" /> and <br/>.'), 0);
});

test("a claim word split by a long comment, a tag with many attributes or an uncommon tag is still read", () => {
  const markdown = (text) => lintMarkdown(text, { file: "docs/a.md" }).length;
  const filler = "x".repeat(600);
  assert.equal(markdown(`It is fas<!--${filler}-->test.`), 1);
  assert.equal(markdown("It is fas<span a=1 b=2 c=3 d=4 e=5 f=6 g=7>test</span>."), 1);
  assert.equal(markdown(`It is fas<span class="${filler}">test</span>.`), 1);
  assert.equal(markdown('It is fas<span @click="go" :a="b">test</span>.'), 1);
  for (const tag of ["<big>", "<ruby>", "<cite>", "<img src=x>", "<svg viewBox='0 0 1 1'>"]) assert.equal(markdown(`It is fas${tag}test.`), 1, tag);
  // A comment is read in a time that grows with the text, however many are left open.
  const started = Date.now();
  markdown("a<!--".repeat(40000));
  assert.ok(Date.now() - started < 1500, "unclosed comments are read in linear time");
  // An unclosed expression value is read in a time that grows with the text too.
  const braced = Date.now();
  markdown("<a b={".repeat(40000));
  markdown("a<b c={".repeat(40000) + "d");
  assert.ok(Date.now() - braced < 3000, "unclosed expression values are read in linear time");
});

test("a claim word split by a vertical tab, form feed or NEL is still read", () => {
  const markdown = (text) => lintMarkdown(text, { file: "docs/a.md" }).length;
  for (const separator of ["\u000B", "\u000C", "\u0085"]) assert.equal(markdown(`It is al${separator}ways fast.`), 1, JSON.stringify(separator));
});

test("a tag with several bare attributes is masked, and prose between a bare less-than and a later greater-than is still read", () => {
  const markdown = (text) => lintMarkdown(text, { file: "docs/a.md" }).length;
  for (const tag of ["<input disabled required>", '<input type="checkbox" checked disabled>', "<Foo {...a} {...b}>", '<Foo a="x" {...p} b="y">', "<video controls muted loop>"]) {
    assert.equal(markdown(`Use ${tag} here.`), 0, tag);
    assert.equal(markdown(`It is fas${tag}test.`), 1, tag);
  }
  assert.equal(markdown("a<b and always c>d"), 1);
  assert.equal(markdown("a<i hello always world>b"), 1);
  // A spread holds a name, not words, so prose in braces after the dots is still read.
  assert.equal(markdown("It is fas<b {...we always never every}>test</b>."), 1);
});

test("fetchStatus asks a 5xx or a dropped connection again, and a 4xx never", async () => {
  const real = globalThis.fetch;
  const run = async (answers) => {
    const asked = [];
    globalThis.fetch = async (url, { method }) => {
      asked.push(method);
      const next = answers[Math.min(asked.length - 1, answers.length - 1)];
      if (next === "drop") throw new Error("socket hang up");
      return { status: next, ok: next >= 200 && next < 300 };
    };
    try {
      return { status: await fetchStatus("https://example.com/x", [0, 0, 0]), asked: asked.length };
    } finally {
      globalThis.fetch = real;
    }
  };
  assert.deepEqual(await run([503, 503, 503, 503, 200]), { status: 200, asked: 5 });
  assert.deepEqual(await run(["drop", "drop", 200]), { status: 200, asked: 3 });
  assert.deepEqual(await run([503]), { status: 503, asked: 8 });
  assert.deepEqual(await run([404]), { status: 404, asked: 2 });
});

test("verify memoizes parsed test names per context, and a fresh context sees edits on disk", async () => {
  const root = verifyFixture();
  const context = { root, urlCache: "claims-urls.json", network: false };
  const check = { testExists: "scripts/a.test.mjs::script works" };
  assert.deepEqual(await verify([check], context, [{ test: check.testExists }]), []);
  assert.equal(context.tests.size, 1);
  // Changing the file on disk does not trigger a re-parse inside the same run's context.
  writeFileSync(join(root, "scripts/a.test.mjs"), 'test("renamed", () => {});\n');
  assert.deepEqual(await verify([check], context, [{ test: check.testExists }]), []);
  // A fresh run's context reads the updated file from disk.
  const fresh = await verify([check], { root, urlCache: "claims-urls.json", network: false }, [{ test: check.testExists }]);
  assert.equal(fresh.length, 2);
  assert.match(fresh[0].message, /has no test "script works"/);
});
