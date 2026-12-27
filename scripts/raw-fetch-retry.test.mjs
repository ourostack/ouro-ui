import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { promisify } from "node:util";
import { gitFiles, withFetchLog, withPinnedCommit, withRetry, withSecondRoute, withTagFallback } from "./raw-fetch-retry.mjs";
import { scratchDir } from "./scratch.mjs";
import { sandboxEnv } from "./sandbox.mjs";

const { AbortController, AbortSignal, clearTimeout, DOMException, ReadableStream, Response, setTimeout, TextEncoder } = globalThis;

const RAW = "https://raw.githubusercontent.com/ourostack/ouro-ui/v1/registry.json";
const notFound = () => new Response("gone", { status: 404 });
const ok = () => new Response("ok", { status: 200 });
const status = (code) => () => new Response("", { status: code });
const dropped = () => {
  throw new TypeError("fetch failed", { cause: Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }) });
};
// The headers arrive with a 200, then the body stream ends early: shadcn reads registry.json this way ("TypeError: terminated").
const bodyDropped = () =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"items":'));
        controller.error(new TypeError("terminated"));
      },
    }),
    { status: 200 },
  );

/** A fake fetch that answers each call with the next step: a Response, or a function that throws. */
function scripted(steps) {
  const calls = [];
  const fetchImpl = async (input, init) => {
    calls.push({ url: String(input), init });
    const step = steps[calls.length - 1];
    if (!step) throw new Error(`unexpected call ${calls.length}`);
    return step();
  };
  return { fetchImpl, calls };
}

function harness(steps, options = {}) {
  const { fetchImpl, calls } = scripted(steps);
  const lines = [];
  const sleeps = [];
  const fetch = withRetry(fetchImpl, { log: (line) => lines.push(line), sleep: async (ms) => sleeps.push(ms), ...options });
  return { fetch, calls, lines, sleeps };
}

test("a dropped raw fetch is tried again and then succeeds", async () => {
  const { fetch, calls, lines, sleeps } = harness([dropped, ok]);
  const response = await fetch(RAW);
  assert.equal(response.status, 200);
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [500]);
  assert.deepEqual(lines, ["raw-fetch-retry: /ourostack/ouro-ui/v1/registry.json failed (ECONNRESET); try 2 of 4 in 0.5s"]);
});

test("a 200 whose body ends early is tried again, and the caller reads the complete second body", async () => {
  const { fetch, calls, lines, sleeps } = harness([bodyDropped, ok]);
  const response = await fetch(RAW);
  assert.equal(await response.text(), "ok");
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [500]);
  assert.deepEqual(lines, ["raw-fetch-retry: /ourostack/ouro-ui/v1/registry.json failed (terminated); try 2 of 4 in 0.5s"]);
});

test("a 503 and a 429 are tried again", async () => {
  for (const code of [503, 429]) {
    const { fetch, calls } = harness([status(code), ok]);
    assert.equal((await fetch(RAW)).status, 200, `HTTP ${code} is retried`);
    assert.equal(calls.length, 2);
  }
});

test("a 404 is not retried", async () => {
  const { fetch, calls, lines } = harness([notFound, ok]);
  const response = await fetch(RAW);
  assert.equal(response.status, 404);
  assert.equal(calls.length, 1);
  assert.deepEqual(lines, []);
});

test("after the last of four tries it throws the last error, and returns the last response for a status", async () => {
  const last = new TypeError("fetch failed");
  const { fetch, calls, lines, sleeps } = harness([dropped, dropped, dropped, () => Promise.reject(last)]);
  await assert.rejects(fetch(RAW), (error) => error === last);
  assert.equal(calls.length, 4);
  assert.deepEqual(sleeps, [500, 1500, 4000]);
  assert.deepEqual(lines.map((line) => line.replace(/^.*; /, "")), ["try 2 of 4 in 0.5s", "try 3 of 4 in 1.5s", "try 4 of 4 in 4s"]);

  const statuses = harness([status(503), status(503), status(503), status(502)]);
  assert.equal((await statuses.fetch(RAW)).status, 502);
  assert.equal(statuses.calls.length, 4);
});

test("another host is passed through untouched, with its error", async () => {
  const error = new TypeError("fetch failed");
  const { fetch, calls, lines } = harness([() => Promise.reject(error)]);
  await assert.rejects(fetch("https://example.com/registry.json"), (thrown) => thrown === error);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].url, "https://example.com/registry.json");
  assert.deepEqual(lines, []);
});

test("an aborted request is not tried again", async () => {
  const controller = new AbortController();
  controller.abort();
  const error = new DOMException("aborted", "AbortError");
  const { fetch, calls } = harness([() => Promise.reject(error), ok], {});
  await assert.rejects(fetch(RAW, { signal: controller.signal }), (thrown) => thrown === error);
  assert.equal(calls.length, 1);
});

test("the request's options, dispatcher included, reach every try unchanged with a per-attempt timeout signal", async () => {
  const dispatcher = { name: "proxy" };
  const { fetch, calls } = harness([dropped, ok]);
  await fetch(RAW, { redirect: "manual", dispatcher });
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.init.redirect, "manual");
    assert.equal(call.init.dispatcher, dispatcher);
    assert.ok(call.init.signal instanceof AbortSignal);
  }
  assert.notEqual(calls[0].init.signal, calls[1].init.signal);
});

test("a real connection dropped mid-request and a real 503 are both tried again", async () => {
  let requests = 0;
  const server = createServer((request, response) => {
    requests += 1;
    if (requests === 1) return request.socket.destroy();
    if (requests === 2) {
      response.writeHead(503).end();
      return;
    }
    response.writeHead(200).end("the file");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/registry.json`;
    const lines = [];
    const fetch = withRetry(globalThis.fetch, { hosts: ["127.0.0.1"], log: (line) => lines.push(line), sleep: async () => {} });
    const response = await fetch(url);
    assert.equal(await response.text(), "the file");
    assert.equal(requests, 3);
    assert.equal(lines.length, 2);
    assert.match(lines[1], /failed \(HTTP 503\); try 3 of 4/);
  } finally {
    server.close();
  }
});

test("a real response cut off mid-body is tried again", async () => {
  let requests = 0;
  const server = createServer((request, response) => {
    requests += 1;
    if (requests === 1) {
      response.writeHead(200, { "Content-Length": 1000 });
      response.write('{"items":', () => request.socket.destroy());
      return;
    }
    response.writeHead(200).end("the file");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/registry.json`;
    const lines = [];
    const fetch = withRetry(globalThis.fetch, { hosts: ["127.0.0.1"], log: (line) => lines.push(line), sleep: async () => {} });
    const response = await fetch(url);
    assert.equal(await response.text(), "the file");
    assert.equal(requests, 2);
    assert.equal(lines.length, 1);
  } finally {
    server.close();
  }
});

test("a stalled raw fetch times out per attempt and succeeds on retry, both before headers and mid-body", { timeout: 2000 }, async () => {
  const hung = [];
  let requests = 0;
  const server = createServer((request, response) => {
    requests += 1;
    if (requests === 1) {
      // Stall before sending headers.
      hung.push(request.socket);
      return;
    }
    if (requests === 2) {
      // Send headers, then stall mid-body.
      response.writeHead(200, { "Content-Length": 1000 });
      response.write('{"items":');
      hung.push(request.socket);
      return;
    }
    response.writeHead(200).end("recovered");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/registry.json`;
    const lines = [];
    const fetch = withRetry(globalThis.fetch, { hosts: ["127.0.0.1"], timeoutMs: 80, log: (line) => lines.push(line), sleep: async () => {} });
    const response = await fetch(url);
    assert.equal(await response.text(), "recovered");
    assert.equal(requests, 3);
    assert.equal(lines.length, 2);
    assert.match(lines[0], /timeout|TimeoutError/i);
    assert.match(lines[1], /timeout|TimeoutError/i);
  } finally {
    for (const socket of hung) socket.destroy();
    server.close();
  }
});

test("the preload wraps the global fetch in a process that imports it", () => {
  const preload = fileURLToPath(new URL("./raw-fetch-retry-preload.mjs", import.meta.url));
  const result = spawnSync(process.execPath, ["--import", preload, "-e", "console.log(globalThis.fetch.name)"], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "secondRouteFetch");
});

const COMMIT = "6a5b2b8e6799774683ce90d854e9fc7b9e008b3d";
const AT_COMMIT = `https://raw.githubusercontent.com/ourostack/ouro-ui/${COMMIT}/registry.json`;

/** withSecondRoute over withRetry, as the preload builds it, on a raw host that always answers one way. */
function twoRoutes(raw, readFile = async () => "the file") {
  const calls = [];
  const lines = [];
  const reads = [];
  const log = (line) => lines.push(line);
  const fetchImpl = async (input) => {
    calls.push(String(input));
    return raw();
  };
  const fetch = withSecondRoute(withRetry(fetchImpl, { log, sleep: async () => {} }), {
    log,
    readFile: (commit, path) => {
      reads.push([commit, path]);
      return readFile(commit, path);
    },
  });
  return { fetch, calls, lines, reads };
}
const noFile = async () => {
  throw new Error("no such path");
};

test("a file the raw host refuses on all four tries is read from Git at the same commit (#7251)", async () => {
  for (const raw of [status(503), status(429), dropped, bodyDropped]) {
    const { fetch, calls, lines, reads } = twoRoutes(raw);
    const response = await fetch(AT_COMMIT, { headers: { "User-Agent": "shadcn" } });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "the file");
    assert.equal(calls.length, 4);
    assert.deepEqual(reads, [[COMMIT, "registry.json"]]);
    assert.equal(lines.at(-1), `raw-fetch-retry: /ourostack/ouro-ui/${COMMIT}/registry.json read from Git instead`);
  }
});

test("once Git has given a file the raw host refused, later files ask it first, and the raw host again if it has none", async () => {
  let readFile = async () => "the file";
  const { fetch, calls } = twoRoutes(status(503), () => readFile());
  await fetch(AT_COMMIT);
  calls.length = 0;
  assert.equal((await fetch(AT_COMMIT)).status, 200);
  assert.deepEqual(calls, []);
  readFile = noFile;
  assert.equal((await fetch(AT_COMMIT)).status, 503);
  assert.equal(calls.length, 4);
});

test("a file missing from the raw host, or served by it, is never read from Git", async () => {
  for (const [raw, expected] of [[notFound, 404], [ok, 200]]) {
    const { fetch, calls, reads } = twoRoutes(raw);
    assert.equal((await fetch(AT_COMMIT)).status, expected);
    assert.equal(calls.length, 1);
    assert.deepEqual(reads, []);
  }
});

test("when Git doesn't give the file either, the caller gets the raw host's own answer or error", async () => {
  const { fetch, lines } = twoRoutes(status(502), noFile);
  assert.equal((await fetch(AT_COMMIT)).status, 502);
  assert.match(lines.at(-1), /Git did not give \/ourostack\/ouro-ui\/\w+\/registry\.json either \(no such path\)/);
  await assert.rejects(twoRoutes(dropped, noFile).fetch(AT_COMMIT), (error) => error.cause?.code === "ECONNRESET");
});

test("only a plain read of this repository's file at a full commit has the second route, and an abort stops it", async () => {
  for (const [input, init] of [
    [RAW],
    [`https://raw.githubusercontent.com/other/repo/${COMMIT}/registry.json`],
    [AT_COMMIT, { method: "HEAD" }],
    [AT_COMMIT, { headers: { Range: "bytes=0-1" } }],
    [new globalThis.Request(AT_COMMIT)],
  ]) {
    const { fetch, reads } = twoRoutes(status(503));
    assert.equal((await fetch(input, init)).status, 503);
    assert.deepEqual(reads, []);
  }
  const controller = new AbortController();
  const aborted = twoRoutes(() => {
    controller.abort();
    return dropped();
  });
  await assert.rejects(aborted.fetch(AT_COMMIT, { signal: controller.signal }), /fetch failed/);
  assert.deepEqual(aborted.reads, []);
});

test("gitFiles fetches a commit the checkout lacks, once, and reads each file at it once, however many ask", async () => {
  const dir = scratchDir("git-files-");
  const origin = join(dir, "origin");
  const checkout = join(dir, "checkout");
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", env: sandboxEnv({ GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" }) }).trim();
  git("init", "-q", "-b", "main", origin);
  git("-C", origin, "config", "uploadpack.allowAnySHA1InWant", "true");
  writeFileSync(join(origin, "a file.txt"), "released \u2713\n");
  git("-C", origin, "add", "-A");
  git("-C", origin, "commit", "-q", "-m", "release");
  const commit = git("-C", origin, "rev-parse", "HEAD");
  git("init", "-q", "-b", "main", checkout);
  git("-C", checkout, "remote", "add", "origin", pathToFileURL(origin).href);

  const ran = [];
  const readFile = gitFiles(checkout, {
    run: (command, args, options) => {
      ran.push(args[2]);
      return promisify(execFile)(command, args, options);
    },
  });
  const { fetch } = twoRoutes(status(503), readFile);
  const url = `https://raw.githubusercontent.com/ourostack/ouro-ui/${commit}/a%20file.txt`;
  const answers = await Promise.all([fetch(url), fetch(url), fetch(url)]);
  for (const answer of [...answers, await fetch(url)]) assert.equal(await answer.text(), "released \u2713\n");
  assert.deepEqual(ran, ["cat-file", "fetch", "cat-file"]);
  await assert.rejects(readFile(commit, "missing.txt"));
});

test("gitFiles tries again after a failed fetch, and a Git failure with nothing on stderr still logs its reason", async () => {
  let fetches = 0;
  const readFile = gitFiles("checkout", {
    run: async (command, args) => {
      if (args[2] === "fetch" && ++fetches === 1) throw Object.assign(new Error("Command failed: git fetch"), { stderr: globalThis.Buffer.from("") });
      if (args[3] === "-e") throw new Error("no such commit");
      return { stdout: "the file" };
    },
  });
  const { fetch, lines } = twoRoutes(status(503), readFile);
  assert.equal((await fetch(AT_COMMIT)).status, 503);
  assert.match(lines.at(-1), /either \(Command failed: git fetch\)$/);
  assert.equal(await (await fetch(AT_COMMIT)).text(), "the file");
  assert.equal(fetches, 2);
});

test("a release's proof keeps to the raw host: the preload adds no second route when it checks a commit", () => {
  const preload = fileURLToPath(new URL("./raw-fetch-retry-preload.mjs", import.meta.url));
  const result = spawnSync(process.execPath, ["--import", preload, "-e", "console.log(globalThis.fetch.name)"], { encoding: "utf8", env: { ...process.env, OURO_EXPECT_SHA: COMMIT } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "pinnedFetch");
});

test("the released Current add reuses only a complete anonymous registry at its exact commit", async () => {
  const currentSha = "a".repeat(40);
  const url = `https://raw.githubusercontent.com/ourostack/ouro-ui/${currentSha}/registry.json`;
  const init = { headers: new globalThis.Headers({ "Accept-Encoding": "identity", "User-Agent": "shadcn" }) };
  let reads = 0;
  const fetch = withRetry(
    async () => {
      reads++;
      if (reads === 1) return notFound();
      if (reads === 2) return bodyDropped();
      return new Response(`registry ${reads}`, { headers: { "content-type": "application/json" } });
    },
    { currentSha, delays: [] },
  );
  assert.equal((await fetch(url, init)).status, 404);
  await assert.rejects(fetch(url, init), /terminated/);
  const first = await fetch(url, init);
  assert.equal(await first.text(), "registry 3");
  const second = await fetch(url, init);
  assert.equal(await second.text(), "registry 3");
  assert.equal(second.headers.get("content-type"), "application/json");
  assert.equal(reads, 3);
  for (const other of [RAW, url.replace(currentSha, "b".repeat(40)), url.replace("registry.json", "registry/button.tsx"), `${url}?ref=main`]) {
    assert.notEqual(await (await fetch(other, init)).text(), "registry 3");
  }
  for (const opts of [{ method: "POST" }, { headers: { Authorization: "test" } }, { headers: { Range: "bytes=0-1" } }, { signal: new AbortController().signal }]) {
    assert.notEqual(await (await fetch(url, { ...init, ...opts })).text(), "registry 3");
  }
  const otherAdd = withRetry(async () => new Response(`fresh ${++reads}`));
  assert.notEqual(await (await otherAdd(url, init)).text(), await (await otherAdd(url, init)).text());
});

test("Current shares the real Git reply only for shadcn's exact released tag lookup within the add", () => {
  const dir = scratchDir("current-ref-");
  const tag = "v1.2.3";
  const sha = "a".repeat(40);
  const answer = `${sha}\trefs/tags/${tag}\n`;
  const args = ["ls-remote", "--symref", "--", "https://github.com/ourostack/ouro-ui.git", `refs/heads/${tag}`, `refs/tags/${tag}^{}`, `refs/tags/${tag}`, tag];
  const wrapper = fileURLToPath(new URL("./current/registry-git/git", import.meta.url));
  const real = `${dir}/git`;
  writeFileSync(real, '#!/bin/sh\necho "$*" >> "$CALLS"\nprintf "%s" "$REPLY"\nexit "$STATUS"\n', { mode: 0o755 });
  const env = sandboxEnv({ OURO_CURRENT_GIT: real, OURO_CURRENT_TAG: tag, OURO_CURRENT_SHA: sha, OURO_CURRENT_REFS: `${dir}/refs`, CALLS: `${dir}/calls` });
  const git = (argv, reply, status = 0) => {
    const result = spawnSync(wrapper, argv, { encoding: "utf8", env: { ...env, REPLY: reply, STATUS: String(status) } });
    assert.equal(result.status, status, String(result.error ?? result.stderr));
    return result.stdout;
  };
  assert.equal(git(args, answer, 128), answer);
  assert.equal(git(args, ""), "");
  assert.equal(git(args, answer.replace(sha, "b".repeat(40))), answer.replace(sha, "b".repeat(40)));
  const ambiguous = `${sha}\trefs/heads/${tag}\n${answer}`;
  assert.equal(git(args, ambiguous), ambiguous);
  assert.equal(git(args, answer), answer);
  assert.equal(git(args, "another call"), answer);
  for (const changed of [args.with(3, "https://github.com/other/repo.git"), args.with(4, "refs/heads/main"), args.slice(0, -1), ["rev-parse", "HEAD"]]) {
    assert.equal(git(changed, "passed through\n"), "passed through\n");
  }
  assert.equal(readFileSync(env.CALLS, "utf8").split("\n").filter((call) => call === args.join(" ")).length, 5);
});

function currentAdd(npx, env = {}) {
  const dir = scratchDir("current-add-");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const script = readFileSync(`${root}scripts/install-test.sh`, "utf8");
  const retry = script.slice(script.indexOf("raw_fetch_dropped() {"), script.indexOf('\nif [ "$variant" = github ]; then'));
  const add = script.slice(script.indexOf("  current_git="), script.indexOf("  # The install record a product keeps"));
  const sha = "b".repeat(40);
  writeFileSync(`${dir}/git`, `#!/bin/sh
case "$1" in
  -C) echo ${sha} ;;
  ls-remote) echo lookup >> "$CALLS"; printf '${sha}\\trefs/tags/v1.2.3\\n' ;;
  *) exit 97 ;;
esac\n`, { mode: 0o755 });
  writeFileSync(`${dir}/npx`, `#!/bin/bash
set -eu
for i in 1 2; do
  git ls-remote --symref -- https://github.com/ourostack/ouro-ui.git refs/heads/v1.2.3 'refs/tags/v1.2.3^{}' refs/tags/v1.2.3 v1.2.3
done
${npx}\n`, { mode: 0o755 });
  const result = spawnSync("bash", ["-c", `set -euo pipefail
sleep() { :; }
variant=current; from=v1.2.3; tag_shadcn=shadcn@4.21.1; addresses=("ourostack/ouro-ui/ouro-base#$from")
${retry}
${add}
test "$(command -v git)" = "$registry/git"`], { encoding: "utf8", env: sandboxEnv({ root, registry: dir, CALLS: `${dir}/calls`, ...env }, [dir]) });
  return { result, calls: readFileSync(`${dir}/calls`, "utf8") };
}

test("after a dropped source the next Current add resolves the release live again", () => {
  const { result, calls } = currentAdd(`if [ ! -f "$CALLS.once" ]; then
  touch "$CALLS.once"
  echo 'RegistrySourceFileError: could not fetch from raw.githubusercontent.com'
  exit 1
fi`);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /retrying the same add/);
  assert.equal(calls, "lookup\nlookup\n");
});

test("Current retries a source error only for a final 5xx on the same file and commit in this add", () => {
  const path = "registry/ouro/lib/ouro/native-button.tsx";
  const url = `https://raw.githubusercontent.com/ourostack/ouro-ui/${"b".repeat(40)}/${path}`;
  const failure = `RegistrySourceFileError: Failed to read GitHub source file "${path}" from ourostack/ouro-ui#v1.2.3.`;
  const run = (reads, next = "pass", message = failure) => currentAdd(`
if [ -f "$CALLS.once" ]; then
  if [ "$NEXT" = pass ]; then exit 0; fi
  if [ "$NEXT" = missing ]; then READS="404 ${url}"; fi
  if [ "$NEXT" = empty ]; then READS=""; fi
fi
touch "$CALLS.once"
echo 'raw-fetch-retry: /ourostack/ouro-ui/${"b".repeat(40)}/${path} failed (HTTP 503); try 4 of 4 in 4s'
if [ -n "\${OURO_FETCH_LOG:-}" ]; then printf '%s\\n' "$READS" >> "$OURO_FETCH_LOG"; fi
echo "$MESSAGE"
exit 1`, { READS: reads, NEXT: next, MESSAGE: message });

  const recovered = run(`503 ${url}`);
  assert.equal(recovered.result.status, 0, recovered.result.stdout + recovered.result.stderr);
  assert.ok(recovered.result.stdout.includes(`Final raw read of ${path}: 503`));
  assert.equal(recovered.calls, "lookup\nlookup\n");
  for (const [reads, message] of [
    [""],
    [`404 ${url}`],
    [`503 ${url}\n404 ${url}`],
    [`503 ${url}.other`],
    [`503 ${url.replace("b".repeat(40), "a".repeat(40))}`],
    [`503 ${url}`, failure.replace("v1.2.3", "v1.2.4")],
    [`503 ${url}`, "npm install failed"],
  ]) {
    const { result, calls } = run(reads, "pass", message);
    assert.equal(result.status, 1, reads);
    assert.equal(calls, "lookup\n", reads);
  }
  for (const next of ["empty", "missing", "persistent"]) {
    const { result, calls } = run(`503 ${url}`, next);
    assert.equal(result.status, 1, next);
    assert.equal(calls, "lookup\n".repeat(next === "persistent" ? 3 : 2), next);
  }
});

test("every shadcn add from GitHub in the install test goes through add_retrying_raw_fetch", () => {
  const script = readFileSync(fileURLToPath(new URL("./install-test.sh", import.meta.url)), "utf8");
  const lines = script.split("\n").filter((line) => !/^\s*#/.test(line));
  // A direct add of a GitHub address fails on one dropped raw fetch, as the upgrade variant's v0.1.0 add did on main (run 43939020664).
  assert.deepEqual(lines.filter((line) => /\badd\b/.test(line) && /ourostack\/ouro-ui\//.test(line) && !/^\s*add_retrying_raw_fetch /.test(line)), []);
  assert.ok(lines.some((line) => /^\s*add_retrying_raw_fetch "\$\{shadcn\[2\]\}" "ourostack\/ouro-ui\/dialog#v0\.1\.0"$/.test(line)));
  assert.ok(lines.some((line) => /^\s*add_retrying_raw_fetch "\$\{shadcn\[2\]\}" "ourostack\/ouro-ui\/ouro-theme#\$ref"$/.test(line)));
});

const BRANCH_LOOKUP = "https://api.github.com/repos/ourostack/ouro-ui/commits/heads/v0.1.0";
const TAG_LOOKUP = "https://api.github.com/repos/ourostack/ouro-ui/commits/tags/v0.1.0";

test("a tag whose branch lookup GitHub answers 422 is looked up as a tag, and that answer is returned", async () => {
  const { fetchImpl, calls } = scripted([status(422), () => new Response('{"sha":"6a5b"}', { status: 200 })]);
  const response = await withTagFallback(fetchImpl)(BRANCH_LOOKUP, { redirect: "manual" });
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '{"sha":"6a5b"}');
  assert.deepEqual(calls.map((call) => call.url), [BRANCH_LOOKUP, TAG_LOOKUP]);
  assert.equal(calls[1].init.redirect, "manual");
  assert.ok(calls[1].init.signal instanceof AbortSignal);
});

test("a stalled tag lookup times out per attempt and retries while respecting a caller abort", async () => {
  const calls = [];
  const stalled = async (url, init) => {
    calls.push({ url: String(url), init });
    if (calls.length === 1) return new Response("", { status: 422 });
    if (calls.length === 2) {
      return await new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }));
    }
    return new Response('{"sha":"ok"}', { status: 200 });
  };
  const lines = [];
  const keepAlive = setTimeout(() => {}, 2000);
  try {
    const response = await withTagFallback(stalled, { timeoutMs: 40, sleep: async () => {}, log: (line) => lines.push(line) })(BRANCH_LOOKUP);
    assert.equal(response.status, 200);
  } finally {
    clearTimeout(keepAlive);
  }
  assert.equal(calls.length, 3);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /timeout|TimeoutError/i);

  // A caller abort still stops immediately without retrying even when timeoutMs is active.
  const controller = new AbortController();
  let abortedCalls = 0;
  const aborting = async (url, init) => {
    abortedCalls += 1;
    if (abortedCalls === 1) return new Response("", { status: 422 });
    controller.abort(new DOMException("caller cancelled", "AbortError"));
    throw init.signal.reason;
  };
  await assert.rejects(
    withTagFallback(aborting, { timeoutMs: 5000, sleep: async () => {} })(BRANCH_LOOKUP, { signal: controller.signal }),
    /caller cancelled/,
  );
  assert.equal(abortedCalls, 2);
});

test("a ref that is neither a branch nor a tag still fails with GitHub's 422", async () => {
  const { fetchImpl, calls } = scripted([status(422), status(422), status(422), status(422), status(422)]);
  const response = await withTagFallback(fetchImpl, { sleep: async () => {} })(BRANCH_LOOKUP);
  assert.equal(response.status, 422);
  assert.equal(calls.length, 5);
});

test("a tag lookup GitHub answers with a 422 or a 5xx once is tried again, and each retry is logged", async () => {
  const { fetchImpl, calls } = scripted([status(422), status(422), status(503), dropped, ok]);
  const lines = [];
  const response = await withTagFallback(fetchImpl, { sleep: async () => {}, log: (line) => lines.push(line) })(BRANCH_LOOKUP);
  assert.equal(response.status, 200);
  assert.equal(calls.length, 5);
  assert.equal(lines.length, 3);
  assert.match(lines[0], /commits\/tags\/v0\.1\.0 failed \(HTTP 422\); try 2 of 4/);
  assert.match(lines[2], /ECONNRESET|socket hang up/);
});

test("only a 422 on a GitHub branch lookup is answered by the tag lookup; other answers and URLs pass through once", async () => {
  for (const url of [
    "https://raw.githubusercontent.com/ourostack/ouro-ui/v0.1.0/registry.json",
    "https://api.github.com/repos/ourostack/ouro-ui/git/ref/heads/v0.1.0",
    "https://example.com/repos/ourostack/ouro-ui/commits/heads/v0.1.0",
  ]) {
    const { fetchImpl, calls } = scripted([status(422)]);
    assert.equal((await withTagFallback(fetchImpl)(url)).status, 422, url);
    assert.equal(calls.length, 1, url);
  }
  // A 404 is shadcn's own signal to look the tag up, so the wrapper leaves it alone.
  const notFound = scripted([status(404)]);
  assert.equal((await withTagFallback(notFound.fetchImpl)(BRANCH_LOOKUP)).status, 404);
  assert.equal(notFound.calls.length, 1);
  const branch = scripted([ok]);
  assert.equal((await withTagFallback(branch.fetchImpl)(BRANCH_LOOKUP)).status, 200);
  assert.equal(branch.calls.length, 1);
});

test("shadcn init and add are rerun when their npm install hit a registry flake, once logged, and any other failure stays red", () => {
  const script = readFileSync(new URL("./install-test.sh", import.meta.url), "utf8");
  const fns = script.slice(script.indexOf("retrying_npm() {"), script.indexOf("# The README's init uses --preset nova."));
  // The stand-in CLI fails its first run; its init writes components.json first, and stops at one already there, as shadcn's does.
  const run = (call, code, failure) => {
    const dir = scratchDir("shadcn-retry-");
    const cli = `#!/bin/bash\necho "$*" >> calls\nif [[ "$*" == *" init "* ]]; then [ ! -e components.json ] || { echo "overwrite?"; exit 9; }; echo {} > components.json; fi\n[ "$(wc -l < calls)" -gt 1 ] || { echo "Command failed with exit code ${code}: npm install -D x"; echo "${failure}"; exit 1; }\n`;
    writeFileSync(`${dir}/npx`, cli, { mode: 0o755 });
    const setup = "set -euo pipefail; sleep() { :; }; shadcn=(npx --yes shadcn@1.2.3); preset=nova";
    const result = spawnSync("bash", ["-c", `${setup}; ${fns}\n${call}`], { cwd: dir, encoding: "utf8", env: sandboxEnv({}, [dir]) });
    return { status: result.status, stdout: result.stdout, calls: readFileSync(`${dir}/calls`, "utf8").trim().split("\n") };
  };
  const init = "init --base base --preset nova --yes --no-monorepo";
  for (const [call, command] of [
    ["shadcn_add a b", "--yes shadcn@1.2.3 add --yes a b"],
    ["shadcn_init", `--yes shadcn@1.2.3 ${init}`],
    ["shadcn_init shadcn@1.0.0", `--yes shadcn@1.0.0 ${init}`],
  ]) {
    for (const [code, failure] of [[152, "npm error code ECONNRESET"], [1, "npm error Found: storybook@undefined"]]) {
      const flaky = run(call, code, failure);
      assert.equal(flaky.status, 0, flaky.stdout);
      assert.deepEqual(flaky.calls, [command, command]);
      assert.equal(flaky.stdout.match(/::warning::npm could not read the registry/g).length, 1);
    }
    const real = run(call, 1, "npm error code E404 no such version");
    assert.notEqual(real.status, 0);
    assert.deepEqual(real.calls, [command]);
  }
  assert.equal(script.match(/ init --base base/g).length, 1, "every init goes through shadcn_init");
});

test("a pinned fetch reads this repository at the commit under test only, and lets every other request through", async () => {
  const sha = "32dee0e6ba86461859640b7860a38fd2959821d0";
  const seen = [];
  const pinned = withPinnedCommit(async (input) => {
    seen.push(String(input));
    return ok();
  }, sha);
  assert.equal((await pinned(`https://raw.githubusercontent.com/ourostack/ouro-ui/${sha}/registry.json`)).status, 200);
  assert.equal((await pinned("https://api.github.com/repos/ourostack/ouro-ui/commits/heads/release-candidate-v9.9.9")).status, 200);
  assert.equal((await pinned("https://raw.githubusercontent.com/other/repo/main/registry.json")).status, 200);
  for (const at of ["e7686b1a4b5dfccd92dfa54fc2ed5cb58b6f71e8", "v1.3.1191", "release-candidate-v9.9.9"]) {
    assert.throws(() => pinned(`https://raw.githubusercontent.com/ourostack/ouro-ui/${at}/registry/ouro/components/ouro/button/button.tsx`), new RegExp(`reads ${at}, not the commit under test ${sha}`));
  }
  assert.equal(seen.length, 3);
  assert.throws(() => withPinnedCommit(ok, "main"), /needs a full commit SHA/);
});

test("a logged fetch records each raw read's final status, or that it threw, and nothing else", async () => {
  const lines = [];
  let fail = false;
  const logged = withFetchLog(async (input) => {
    if (fail) throw new Error("reset");
    return String(input).includes("missing") ? notFound() : ok();
  }, (line) => lines.push(line));
  await logged(RAW);
  await logged("https://raw.githubusercontent.com/ourostack/ouro-ui/v1/missing.json");
  await logged("https://api.github.com/repos/ourostack/ouro-ui/commits/heads/x");
  fail = true;
  await assert.rejects(logged(RAW), /reset/);
  assert.deepEqual(lines, [`200 ${RAW}\n`, "404 https://raw.githubusercontent.com/ourostack/ouro-ui/v1/missing.json\n", `error ${RAW}\n`]);
});
