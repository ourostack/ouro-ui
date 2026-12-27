// Retries a fetch from raw.githubusercontent.com on its own, so one dropped request costs one retry, reads the
// file from Git when that host refuses every try (withSecondRoute), and
// answers shadcn's GitHub ref lookup for a tag (withTagFallback).
// shadcn add fetches each file of a release with the global fetch; the preload
// (raw-fetch-retry-preload.mjs) wraps it for that shadcn process only.
import { execFile } from "node:child_process";
import { setTimeout as sleepFor } from "node:timers/promises";
import { URL } from "node:url";
import { promisify } from "node:util";

const { AbortSignal, Headers, Response } = globalThis;

export const RAW_HOST = "raw.githubusercontent.com";
const API_HOST = "api.github.com";
const OURO_FILE_AT_COMMIT = /^\/ourostack\/ouro-ui\/([0-9a-f]{40})\/(.+)$/;
const BRANCH_LOOKUP = /^\/repos\/[^/]+\/[^/]+\/commits\/heads\//;

/** Waits before the 2nd, 3rd and 4th tries. */
export const RETRY_DELAYS_MS = [500, 1500, 4000];

/** Per-attempt timeout so a blackholed raw.githubusercontent.com or GitHub API socket fails fast instead of hanging a CI job (#5152). */
export const FETCH_TIMEOUT_MS = 30_000;

const retriableStatus = (status) => status === 429 || status >= 500;

function attemptInit(init, timeoutMs) {
  if (!(timeoutMs > 0)) return init;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return { ...init, signal };
}

function reasonOf(error) {
  return String(error.cause?.code ?? error.cause?.message ?? error.message ?? error);
}

function urlOf(input) {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(href);
  } catch {
    return undefined;
  }
}

/**
 * Wraps `fetchImpl` so every file read from this repository on raw.githubusercontent.com comes from the commit `sha`
 * (a release candidate under test, #6855): a read at any other ref or commit throws, naming both, before any request.
 * Every other request passes through.
 */
export function withPinnedCommit(fetchImpl, sha) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) throw new Error(`withPinnedCommit needs a full commit SHA, not "${sha}".`);
  return function pinnedFetch(input, init) {
    const url = urlOf(input);
    if (url?.hostname === RAW_HOST && url.pathname.startsWith("/ourostack/ouro-ui/")) {
      const at = decodeURIComponent(url.pathname.split("/")[3] ?? "");
      if (at !== sha) throw new Error(`raw fetch of ${url.pathname} reads ${at}, not the commit under test ${sha}`);
    }
    return fetchImpl(input, init);
  };
}

/**
 * Wraps `fetchImpl` so each read from raw.githubusercontent.com is written to `write` as "<status> <url>" once it has
 * its final answer (retries and the second route included), or "error <url>" when it throws: the record a release's proof checks (#6855).
 */
export function withFetchLog(fetchImpl, write) {
  return async function loggedFetch(input, init) {
    const url = urlOf(input);
    if (url?.hostname !== RAW_HOST) return fetchImpl(input, init);
    try {
      const response = await fetchImpl(input, init);
      write(`${response.status} ${url.href}\n`);
      return response;
    } catch (error) {
      write(`error ${url.href}\n`);
      throw error;
    }
  };
}

/**
 * Wraps `fetchImpl` for shadcn's ref lookup. When `git ls-remote` fails, shadcn resolves `owner/repo#ref` through
 * GitHub's API and reads the branch lookup (commits/heads/<ref>) first, reading the tag only after a 404. GitHub
 * answers 422, not 404, for a tag looked up as a branch, so that lookup failed for every tag whatever GitHub's
 * state. A 422 on a branch lookup is therefore answered by the tag lookup. A ref that is neither still gets 422.
 * The tag lookup is tried again, with a logged warning each time, after a network error, a 429, a 5xx or a 422,
 * because GitHub answered that lookup with 422 for a tag that exists (ourostack/ouro-ui run 47829979066).
 * Every other request and answer passes through.
 */
export function withTagFallback(fetchImpl, { delays = RETRY_DELAYS_MS, timeoutMs = FETCH_TIMEOUT_MS, log = () => {}, sleep = sleepFor } = {}) {
  return async function tagFallbackFetch(input, init) {
    const url = urlOf(input);
    const isBranchLookup = url?.hostname === API_HOST && BRANCH_LOOKUP.test(url.pathname);
    const response = await fetchImpl(input, isBranchLookup ? attemptInit(init, timeoutMs) : init);
    if (response.status !== 422 || !isBranchLookup) return response;
    response.body?.cancel().catch(() => {});
    const tag = new URL(url.href);
    tag.pathname = url.pathname.replace("/commits/heads/", "/commits/tags/");
    const tries = delays.length + 1;
    for (let attempt = 1; ; attempt++) {
      let reason;
      try {
        const answer = await fetchImpl(tag.href, attemptInit(init, timeoutMs));
        if (attempt === tries || !(answer.status === 422 || retriableStatus(answer.status))) return answer;
        reason = `HTTP ${answer.status}`;
        answer.body?.cancel().catch(() => {});
      } catch (error) {
        if (attempt === tries || init?.signal?.aborted) throw error;
        reason = reasonOf(error);
      }
      log(`raw-fetch-retry: ${tag.pathname} failed (${reason}); try ${attempt + 1} of ${tries} in ${delays[attempt - 1] / 1000}s`);
      await sleep(delays[attempt - 1]);
    }
  };
}

/**
 * Wraps `fetchImpl` so a request to one of `hosts` is tried again after a network error, a timeout, a 429 or a 5xx,
 * or when a 2xx body ends early (shadcn reads registry.json that way, and the headers have already come).
 * A 2xx body is read here, so the caller gets a complete response. A 404 and other non-retriable statuses
 * return at once. After the last try, the last error is thrown and the last response is returned, so the
 * caller reports the failure it always did.
 */
export function withRetry(fetchImpl, { hosts = [RAW_HOST], delays = RETRY_DELAYS_MS, timeoutMs = FETCH_TIMEOUT_MS, log = () => {}, sleep = sleepFor, currentSha } = {}) {
  const tries = delays.length + 1;
  const registry = /^[0-9a-f]{40}$/.test(currentSha) ? `https://${RAW_HOST}/ourostack/ouro-ui/${currentSha}/registry.json` : null;
  let cached;
  return async function retryingFetch(input, init) {
    const url = urlOf(input);
    if (!url || !hosts.includes(url.hostname)) return fetchImpl(input, init);
    // Only Current's anonymous shadcn GET of the immutable registry, never a ref, a source file or a partial request.
    const reuse =
      input === registry &&
      !init?.signal &&
      (init?.method ?? "GET") === "GET" &&
      init?.headers instanceof globalThis.Headers &&
      init.headers.get("user-agent") === "shadcn" &&
      init.headers.get("accept-encoding") === "identity" &&
      [...init.headers].length === 2;
    if (reuse && cached) return new Response(cached.body, cached.options);
    for (let attempt = 1; ; attempt++) {
      let reason;
      try {
        const response = await fetchImpl(input, attemptInit(init, timeoutMs));
        if (retriableStatus(response.status)) {
          if (attempt === tries) return response;
          reason = `HTTP ${response.status}`;
          response.body?.cancel().catch(() => {});
        } else if (!response.ok || response.body === null) {
          return response;
        } else {
          const body = await response.arrayBuffer();
          const options = { status: response.status, statusText: response.statusText, headers: response.headers };
          if (reuse && response.status === 200) cached = { body, options };
          return new Response(body, options);
        }
      } catch (error) {
        if (attempt === tries || init?.signal?.aborted) throw error;
        reason = reasonOf(error);
      }
      const delay = delays[attempt - 1];
      log(`raw-fetch-retry: ${url.pathname} failed (${reason}); try ${attempt + 1} of ${tries} in ${delay / 1000}s`);
      await sleep(delay);
    }
  };
}

/**
 * Reads this repository's files at a commit from the Git checkout at `dir`, fetching the commit from GitHub's Git host
 * when the checkout lacks it. A file is read once, however many reads ask for it, at the same time or later;
 * a failure is not kept, so the next read tries again.
 */
export function gitFiles(dir, { run = promisify(execFile) } = {}) {
  const git = (args) => run("git", ["-C", dir, ...args], { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  const once = (map, key, make) => {
    if (!map.has(key)) {
      const made = make();
      map.set(key, made);
      made.catch(() => map.delete(key));
    }
    return map.get(key);
  };
  const commits = new Map();
  const files = new Map();
  const haveCommit = (commit) =>
    once(commits, commit, () => git(["cat-file", "-e", `${commit}^{commit}`]).catch(() => git(["fetch", "--quiet", "--depth=1", "origin", commit])));
  return (commit, path) =>
    once(files, `${commit}:${path}`, async () => {
      await haveCommit(commit);
      return (await git(["cat-file", "blob", `${commit}:${path}`])).stdout;
    });
}

/**
 * Wraps `retried` (a fetch from withRetry) so a file of this repository it could not read from
 * raw.githubusercontent.com, because every try ended in a 429, a 5xx or a network error, comes from `readFile(commit,
 * path)` instead (gitFiles, #7251). Once Git has given one such file, later reads ask it first: the raw host is down,
 * and waiting out its retries for each file could outlast the job. Only a plain GET at a full commit SHA has this
 * route, so both name the same bytes. A 404 or any other answer from the raw host stands, and when Git doesn't give
 * the file either, the caller gets the raw host's own answer or error. Not GitHub's API: a whole release's adds would
 * spend the hourly quota all of the repository's runs share.
 */
export function withSecondRoute(retried, { readFile, log = () => {} }) {
  let rawIsDown = false;
  return async function secondRouteFetch(input, init) {
    const url = urlOf(input);
    const [, commit, path] = (url?.hostname === RAW_HOST && url.pathname.match(OURO_FILE_AT_COMMIT)) || [];
    const plain = (typeof input === "string" || input instanceof URL) && (init?.method ?? "GET") === "GET" && !new Headers(init?.headers).has("range");
    if (!commit || !plain) return retried(input, init);

    async function fromGit() {
      try {
        const body = await readFile(commit, decodeURIComponent(path));
        log(`raw-fetch-retry: ${url.pathname} read from Git instead`);
        return new Response(body, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
      } catch (error) {
        log(`raw-fetch-retry: Git did not give ${url.pathname} either (${String(error.stderr ?? "").trim() || reasonOf(error)})`);
        return undefined;
      }
    }

    if (rawIsDown) return (await fromGit()) ?? retried(input, init);
    let answer;
    let failure;
    try {
      answer = await retried(input, init);
      if (!retriableStatus(answer.status)) return answer;
    } catch (error) {
      if (init?.signal?.aborted) throw error;
      failure = error;
    }
    const second = await fromGit();
    if (second) {
      rawIsDown = true;
      return second;
    }
    if (failure) throw failure;
    return answer;
  };
}
