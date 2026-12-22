import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scratchDir } from "../scratch.mjs";
import { sandboxEnv } from "../sandbox.mjs";

const workflows = join(import.meta.dirname, "../../.github/workflows");
const workflow = readFileSync(join(workflows, "adoption-ledger.yml"), "utf8");
const pages = readFileSync(join(workflows, "pages.yml"), "utf8");

/** The shell of one step, as the workflow file has it. */
function stepScript(name, source = workflow) {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  assert.ok(start >= 0, `the workflow has a step named ${name}`);
  const run = lines.findIndex((line, index) => index > start && line.trim() === "run: |");
  const indent = lines[run + 1].match(/^ */)[0];
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && !line.startsWith(indent)) break;
    body.push(line.slice(indent.length));
  }
  return body.join("\n");
}

test("the hourly run publishes a ledger bigger than a command line can hold", () => {
  const dir = scratchDir("adoption-publish-");
  // A ledger past the 1 MiB that argument lists are commonly limited to (ARG_MAX), as base64 grows it by a third.
  const ledger = { summary: { confirmed: 1, total: 2 }, padding: "x".repeat(1_200_000) };
  writeFileSync(join(dir, "ledger.json"), JSON.stringify(ledger));
  // A fake gh: the branch exists, the ledger has a sha, and the PUT's body is kept for the test to read.
  writeFileSync(
    join(dir, "gh"),
    `#!/usr/bin/env bash
case "$*" in
  *"branches/adoption-data"*) echo '{}' ;;
  *"contents/ledger.json?ref=adoption-data"*) echo abc123 ;;
  *"-X PUT"*) while [ $# -gt 0 ]; do [ "$1" = --input ] && cp "$2" "${dir}/sent.json"; shift; done ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  const output = execFileSync("bash", ["-c", stepScript("Publish to the adoption-data branch")], {
    env: sandboxEnv({ RUNNER_TEMP: dir, REPO: "ourostack/ouro-ui" }, [dir]),
    encoding: "utf8",
  });
  assert.equal(output.trim(), "Published ledger.json to adoption-data: 1 of 2 confirmed.");
  const sent = JSON.parse(readFileSync(join(dir, "sent.json"), "utf8"));
  assert.equal(sent.branch, "adoption-data");
  assert.equal(sent.sha, "abc123", "it replaces the ledger that is there");
  assert.match(sent.message, /^Ledger \d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
  assert.deepEqual(JSON.parse(Buffer.from(sent.content, "base64").toString("utf8")), ledger);
});

test("the hourly run starts each measurement from the previous search cache on the adoption-data branch", () => {
  const dir = scratchDir("adoption-measure-");
  const cache = { "o/r": { q: { commit: "abc123", at: "2026-11-13T00:00:00Z", total: 1, paths: ["a"] } } };
  writeFileSync(
    join(dir, "gh"),
    `#!/usr/bin/env bash
case "$*" in
  *"contents/search-cache.json?ref=adoption-data"*"--jq .content"*) echo '${Buffer.from(JSON.stringify(cache)).toString("base64")}' ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  writeFileSync(
    join(dir, "node"),
    `#!/usr/bin/env bash
echo "$*" >> "$RUNNER_TEMP/node-calls"
cp "$RUNNER_TEMP/search-cache.json" "$RUNNER_TEMP/was-fed.json"
echo '{"summary":{"confirmed":0,"total":0,"unmeasuredCells":0}}' > "$RUNNER_TEMP/ledger.json"
echo '{"done":true}' > "$RUNNER_TEMP/search-cache.json"
`,
  );
  chmodSync(join(dir, "node"), 0o755);
  execFileSync("bash", ["-c", stepScript("Measure")], { env: sandboxEnv({ RUNNER_TEMP: dir, REPO: "ourostack/ouro-ui" }, [dir]), stdio: ["ignore", "pipe", "pipe"] });
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "was-fed.json"), "utf8")), cache, "the previous cache reached ledger.mjs unchanged");
  const call = readFileSync(join(dir, "node-calls"), "utf8").trim();
  assert.match(call, /--search-cache-in \S*search-cache\.json/);
  assert.match(call, /--search-cache-out \S*search-cache\.json/);
});

test("the hourly run starts from an empty search cache the first time, before adoption-data has one", () => {
  const dir = scratchDir("adoption-measure-");
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env bash\nexit 1\n`);
  chmodSync(join(dir, "gh"), 0o755);
  writeFileSync(
    join(dir, "node"),
    `#!/usr/bin/env bash
cp "$RUNNER_TEMP/search-cache.json" "$RUNNER_TEMP/was-fed.json"
echo '{"summary":{"confirmed":0,"total":0,"unmeasuredCells":0}}' > "$RUNNER_TEMP/ledger.json"
echo '{}' > "$RUNNER_TEMP/search-cache.json"
`,
  );
  chmodSync(join(dir, "node"), 0o755);
  execFileSync("bash", ["-c", stepScript("Measure")], { env: sandboxEnv({ RUNNER_TEMP: dir, REPO: "ourostack/ouro-ui" }, [dir]), stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(readFileSync(join(dir, "was-fed.json"), "utf8").trim(), "{}", "with no cache file on adoption-data, the run starts from an empty one");
});

test("the hourly run publishes the updated search cache, keyed to the repositories it searched", () => {
  const dir = scratchDir("adoption-publish-cache-");
  const cache = { "o/r": { q: { commit: "abc123", at: "2026-11-13T00:00:00Z", total: 1, paths: ["a"] } } };
  writeFileSync(join(dir, "search-cache.json"), JSON.stringify(cache));
  writeFileSync(
    join(dir, "gh"),
    `#!/usr/bin/env bash
case "$*" in
  *"contents/search-cache.json?ref=adoption-data"*) echo abc123 ;;
  *"-X PUT"*) while [ $# -gt 0 ]; do [ "$1" = --input ] && cp "$2" "${dir}/sent.json"; shift; done ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  execFileSync("bash", ["-c", stepScript("Publish the code search cache to the adoption-data branch")], {
    env: sandboxEnv({ RUNNER_TEMP: dir, REPO: "ourostack/ouro-ui" }, [dir]),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const sent = JSON.parse(readFileSync(join(dir, "sent.json"), "utf8"));
  assert.equal(sent.branch, "adoption-data");
  assert.equal(sent.sha, "abc123", "it replaces the search cache that is there");
  assert.deepEqual(JSON.parse(Buffer.from(sent.content, "base64").toString("utf8")), cache);
  const steps = [...workflow.matchAll(/- name: (.+)/g)].map((match) => match[1]);
  assert.ok(
    steps.indexOf("Publish the code search cache to the adoption-data branch") > steps.indexOf("Publish to the adoption-data branch"),
    "it publishes the search cache after the ledger",
  );
});

test("the hourly run reports the Pages request and its URL, not delivery", () => {
  const dir = scratchDir("adoption-pages-");
  const url = "https://github.com/ourostack/ouro-ui/actions/runs/123";
  const at = "2026-12-21T03:24:58.601Z";
  writeFileSync(join(dir, "ledger.json"), JSON.stringify({ generatedAt: at }));
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env bash\necho "$*" >> "${dir}/calls"\necho "$URL"\nexit "$STATUS"\n`);
  chmodSync(join(dir, "gh"), 0o755);
  const name = "Request a Pages refresh";
  const dispatch = (url, status) =>
    spawnSync("bash", ["-c", stepScript(name)], {
      env: sandboxEnv({ REPO: "ourostack/ouro-ui", RUNNER_TEMP: dir, URL: url, STATUS: String(status) }, [dir]),
      encoding: "utf8",
    });
  const requested = dispatch(url, 0);
  assert.equal(requested.status, 0, requested.stderr);
  assert.equal(requested.stdout.trim(), `Requested a Pages refresh for the adoption ledger measured at ${at}. ${url}`);
  assert.equal(readFileSync(join(dir, "calls"), "utf8").trim(), "workflow run pages.yml --repo ourostack/ouro-ui --ref main");
  const refused = dispatch("", 1);
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, "");
  const steps = [...workflow.matchAll(/- name: (.+)/g)].map((match) => match[1]);
  assert.ok(steps.indexOf(name) > steps.indexOf("Publish to the adoption-data branch"));
  assert.match(workflow, /actions: write # to rebuild the site/);
});

function report(deployment, again, html) {
  const dir = scratchDir("adoption-deploy-");
  const summary = join(dir, "summary.md");
  writeFileSync(summary, "");
  if (html !== undefined) {
    mkdirSync(join(dir, "_site/adoption"), { recursive: true });
    writeFileSync(join(dir, "_site/adoption/index.html"), html);
  }
  const output = execFileSync("bash", ["-e", "-c", stepScript("Report the deployed adoption ledger", pages)], {
    cwd: dir,
    env: sandboxEnv({ DEPLOYMENT: deployment, AGAIN: again, GITHUB_STEP_SUMMARY: summary }),
    encoding: "utf8",
  });
  return { output, summary: readFileSync(summary, "utf8") };
}

test("a fresh ledger and a queued, failed, cancelled or skipped deploy give no delivery receipt", () => {
  const start = pages.indexOf("- name: Report the deployed adoption ledger");
  assert.ok(start > pages.lastIndexOf("uses: actions/deploy-pages@"));
  const step = pages.slice(start);
  assert.ok(step.includes("continue-on-error: true"));
  assert.ok(step.includes("DEPLOYMENT: ${{ steps.deployment.outcome }}"));
  assert.ok(step.includes("AGAIN: ${{ steps.again.outcome }}"));
  const html = '<p class="adoption-fresh">Measured <time dateTime="2026-12-21T03:24:58.601Z">03:24 UTC</time></p>';
  for (const [first, again] of [["queued", ""], ["failure", "failure"], ["failure", "cancelled"], ["skipped", "skipped"]]) {
    assert.deepEqual(report(first, again, html), { output: "", summary: "" });
  }
});

test("Pages reports the measured time in the deployed page, including a superseding ledger", () => {
  const requested = "2026-12-21T03:24:58.601Z";
  const newer = "2026-12-21T04:23:11.000Z";
  const earlier = "2026-12-21T02:34:32.777Z";
  const page = (at) => `<time datetime="${requested}"></time><p class="adoption-fresh">Measured <!-- --> <time dateTime="${at}"></time></p><time datetime="${earlier}"></time>`;
  for (const [first, again, at] of [["success", "skipped", requested], ["failure", "success", newer], ["success", "skipped", earlier]]) {
    const { output, summary } = report(first, again, page(at));
    assert.equal(summary.trim(), `Pages deployed /adoption/ with the ledger measured at ${at}.`);
    assert.equal(output, summary);
  }
  for (const html of [undefined, page("invalid"), `<p class="adoption-fresh">Unknown</p><time datetime="${newer}"></time>`]) {
    const missing = report("success", "skipped", html);
    assert.match(missing.output, /::warning::/);
    assert.equal(missing.summary, "");
  }
});
