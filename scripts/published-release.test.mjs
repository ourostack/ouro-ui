import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { isNewer, publishedProblems, releaseProblem, sources } from "./published-release.mjs";
import { scratchDir } from "./scratch.mjs";

const llms = (tag) => `# Ouro UI\n\n\`\`\`sh\nnpx shadcn@latest add ourostack/ouro-ui/dialog#${tag}\n\`\`\`\n`;

test("the published llms.txt passes when every install address names the release", () => {
  assert.deepEqual(publishedProblems({ "llms.txt": llms("v0.7.0") }, "v0.7.0"), []);
});

test("a published llms.txt that names another release fails, with the page and the line", () => {
  const problems = publishedProblems({ "llms.txt": llms("v0.6.0") }, "v0.7.0");
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^llms\.txt names another release than v0\.7\.0 \(line 4: #v0\.6\.0\)/);
});

test("a page that names no release at all fails: it is not the page we publish", () => {
  const problems = publishedProblems({ "llms.txt": "Not found" }, "v0.7.0");
  assert.match(problems.join("\n"), /^llms\.txt names no release/);
});

test("it reads the site's llms.txt only: main's README no longer names the newest release", () => {
  assert.deepEqual(sources(), { "llms.txt": "https://ui.ouroboros.bot/llms.txt" });
});

/** Runs the command for v0.7.9 against a site whose llms.txt is `text` and a GitHub that has `releases`. */
function run(text, releases, args = ["--allow-superseded"]) {
  const dir = scratchDir("ouro-published-release-");
  const summary = join(dir, "summary");
  writeFileSync(join(dir, "site.mjs"), `const releases = ${JSON.stringify(releases)};
globalThis.fetch = async (url) => {
  const { host, pathname } = new URL(url);
  if (host !== "api.github.com") return new Response(${JSON.stringify(text)});
  const name = pathname.split("/").at(-1);
  return name in releases ? Response.json(releases[name]) : new Response("", { status: 404 });
};
`);
  const command = fileURLToPath(new URL("./published-release.mjs", import.meta.url));
  const result = spawnSync(process.execPath, ["--import", join(dir, "site.mjs"), command, "v0.7.9", ...args], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: summary } });
  return { status: result.status, output: result.stdout + result.stderr, summary: existsSync(summary) ? readFileSync(summary, "utf8") : "" };
}
const stable = { draft: false, prerelease: false };

test("--allow-superseded passes at once when the site names a newer published release, and says so in the summary (#7354)", () => {
  const result = run(llms("v0.7.10"), { "v0.7.10": stable }, ["--wait", "900", "--allow-superseded"]);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /^::notice::v0\.7\.9 has been superseded/m);
  assert.match(result.summary, /^v0\.7\.9 has been superseded: the published llms\.txt names v0\.7\.10, a newer published release/);
});

test("--allow-superseded still fails an older, unknown, draft, prerelease or mixed tag, and a newer one fails without it", () => {
  const cases = [
    ["older", llms("v0.7.8"), { "v0.7.8": stable }],
    ["unknown", llms("v0.7.10"), {}],
    ["draft", llms("v0.7.10"), { "v0.7.10": { draft: true, prerelease: false } }],
    ["prerelease", llms("v0.7.10"), { "v0.7.10": { draft: false, prerelease: true } }],
    ["mixed", llms("v0.7.9") + llms("v0.7.10"), { "v0.7.10": stable }],
    ["without the flag", llms("v0.7.10"), { "v0.7.10": stable }, []],
  ];
  for (const [what, text, releases, args] of cases) {
    const result = run(text, releases, args);
    assert.equal(result.status, 1, `${what}: ${result.output}`);
    assert.match(result.output, /^::error::llms\.txt names another release than v0\.7\.9/m, what);
    assert.equal(result.summary, "", what);
  }
});

test("versions compare by number, not as text", () => {
  assert.equal(isNewer("v1.3.1412", "v1.3.999"), true);
  assert.equal(isNewer("v2.0.0", "v1.9.9"), true);
  assert.equal(isNewer("v1.9.9", "v2.0.0"), false);
  assert.equal(isNewer("v1.0.0", "v1.0.0"), false);
  assert.equal(isNewer(undefined, "v1.0.0"), false);
});

test("a GitHub that can't answer confirms no release", async () => {
  const down = { repo: "ourostack/ouro-ui", fetch: async () => new globalThis.Response("", { status: 502 }) };
  assert.match(await releaseProblem("v0.7.10", down), /could not say whether v0\.7\.10 .*HTTP 502/);
  const cut = { repo: "ourostack/ouro-ui", fetch: async () => { throw new Error("socket hang up"); } };
  assert.match(await releaseProblem("v0.7.10", cut), /socket hang up/);
});
