import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
  *"branches/adoption-data"*) echo def456 ;;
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
  assert.equal(output.trim(), "Published ledger.json to adoption-data.\n1 of 2 confirmed.");
  const sent = JSON.parse(readFileSync(join(dir, "sent.json"), "utf8"));
  assert.equal(sent.branch, "adoption-data");
  assert.equal(sent.sha, "abc123", "it replaces the ledger that is there");
  assert.match(sent.message, /^Ledger \d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/);
  assert.deepEqual(JSON.parse(Buffer.from(sent.content, "base64").toString("utf8")), ledger);
});

/**
 * Runs a workflow's publish step, or the script itself, against a fake gh that answers as the real one does: a failed
 * lookup prints its JSON body on stdout, even with --jq, and "gh: … (HTTP <status>)" on stderr. Each status may be a list, one per try.
 */
function publishWith({ branch = 200, main = 200, refs = 200, file = 200, sha = "abc123", put = 200, script = "scripts/adoption/publish-file.sh data.json \"$RUNNER_TEMP/data.json\" \"A message\"", local = { "data.json": "{}" } }) {
  const dir = scratchDir("adoption-publish-file-");
  for (const [name, text] of Object.entries(local)) writeFileSync(join(dir, name), text);
  for (const [name, statuses] of Object.entries({ branch, main, refs, file, put })) writeFileSync(join(dir, `${name}.statuses`), `${[statuses].flat().join("\n")}\n`);
  writeFileSync(
    join(dir, "gh"),
    `#!/usr/bin/env bash
echo "$*" >> "${dir}/calls"
answer() { # <kind> <value when it succeeds>
  status=$(head -1 "${dir}/$1.statuses")
  if [ "$(wc -l < "${dir}/$1.statuses")" -gt 1 ]; then tail -n +2 "${dir}/$1.statuses" > "${dir}/next"; mv "${dir}/next" "${dir}/$1.statuses"; fi
  if [ "$status" = 200 ]; then echo "$2"; exit 0; fi
  echo "{\\"message\\":\\"Failed\\",\\"status\\":\\"$status\\"}"; echo "gh: Failed (HTTP $status)" >&2; exit 1
}
case "$*" in
  *"-X PUT"*) for arg; do [ "$last" = --input ] && cp "$arg" "${dir}/sent.json"; last=$arg; done; answer put '{}' ;;
  *"git/refs"*) answer refs '{}' ;;
  *"git/ref/heads/main"*) answer main mainsha ;;
  *"branches/adoption-data"*) answer branch def456 ;;
  *"contents/"*"?ref=adoption-data"*) answer file '${sha}' ;;
  *) echo "unexpected: $*" >&2; exit 1 ;;
esac
`,
  );
  chmodSync(join(dir, "gh"), 0o755);
  const run = spawnSync("bash", ["-c", script], { env: sandboxEnv({ RUNNER_TEMP: dir, REPO: "ourostack/ouro-ui", RETRY_SECONDS: "0" }, [dir]), encoding: "utf8" });
  const calls = existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").trim().split("\n") : [];
  return { ...run, calls, puts: calls.filter((call) => call.includes("-X PUT")).length, sent: existsSync(join(dir, "sent.json")) ? JSON.parse(readFileSync(join(dir, "sent.json"), "utf8")) : undefined };
}

const publishSteps = [
  ["ledger.json", "Publish to the adoption-data branch", workflow, { "ledger.json": '{"summary":{"confirmed":1,"total":2}}' }],
  ["search-cache.json", "Publish the code search cache to the adoption-data branch", workflow, { "search-cache.json": "{}" }],
  ["current.json", "Publish who it keeps current", readFileSync(join(workflows, "ouro-current.yml"), "utf8"), { "current.json": "{}" }],
];

for (const [name, step, source, local] of publishSteps) {
  test(`${name} is created without a sha when adoption-data has none, and replaced by its sha when it has`, () => {
    const first = publishWith({ file: 404, script: stepScript(step, source), local });
    assert.equal(first.status, 0, first.stderr);
    assert.ok(!("sha" in first.sent), "a new file is sent with no sha");
    assert.equal(Buffer.from(first.sent.content, "base64").toString("utf8"), local[name]);
    assert.ok(first.calls.some((call) => call.includes(`-X PUT repos/ourostack/ouro-ui/contents/${name} `)));
    assert.equal(publishWith({ script: stepScript(step, source), local }).sent.sha, "abc123");
  });
}

test("a publish writes nothing when the lookup fails with anything but a 404", () => {
  for (const failure of [{ file: 500 }, { file: 403 }, { branch: 500 }]) {
    const run = publishWith(failure);
    assert.equal(run.status, 1, JSON.stringify(failure));
    assert.equal(run.puts, 0, "nothing is sent");
    assert.ok(!run.calls.some((call) => call.includes("git/refs")), "no branch is created");
    assert.match(run.stdout, /::error::data\.json could not be published/);
  }
});

test("a publish writes nothing when a lookup answers with no sha, or the branch cannot be created", () => {
  for (const failure of [{ sha: "" }, { sha: "null" }, { branch: 404, main: 500 }, { branch: 404, main: 404 }, { branch: 404, refs: 422 }]) {
    const run = publishWith(failure);
    assert.equal(run.status, 1, JSON.stringify(failure));
    assert.equal(run.puts, 0, "nothing is sent");
    if (failure.main) assert.ok(!run.calls.some((call) => call.includes("git/refs")), "no branch is created");
  }
});

test("a publish looks the sha up again when another job wrote first, and gives up after three tries", () => {
  const again = publishWith({ put: [409, 200] });
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.puts, 2);
  assert.equal(again.calls.filter((call) => call.includes("contents/data.json?ref")).length, 2);
  const never = publishWith({ put: 409 });
  assert.equal(never.status, 1);
  assert.equal(never.puts, 3);
});

test("a publish creates the adoption-data branch from main only when it is not there", () => {
  const made = publishWith({ branch: 404, file: 404 });
  assert.equal(made.status, 0, made.stderr);
  assert.ok(made.calls.some((call) => call.includes("git/refs -f ref=refs/heads/adoption-data -f sha=mainsha")));
  assert.ok(!publishWith({}).calls.some((call) => call.includes("git/refs")));
});

test("a publish refuses a missing or empty file", () => {
  for (const local of [{}, { "data.json": "" }]) {
    const run = publishWith({ local });
    assert.equal(run.status, 1);
    assert.equal(run.puts, 0);
  }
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
  *"branches/adoption-data"*) echo def456 ;;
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
