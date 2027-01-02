// Ouro Current: our own Dependabot for Ouro UI pins. For every repository the Ouro Current GitHub App is installed on,
// it finds the Ouro UI pin files by name (web, core, SwiftPM, NuGet and Gradle), and when one is behind the newest release it follows, opens or updates one
// pull request, "Update to Ouro UI vX", on the branch `ouro-current/update`, with auto-merge off: land.mjs lands it once every check on it has passed (or, where the repository's `.github/ouro-current.json` names a review team, that team is asked to review). See scripts/current/README.md.
//
//   OURO_CURRENT_APP_ID=… OURO_CURRENT_PRIVATE_KEY=… node scripts/current/current.mjs [--out current.json] [--only owner/repo]
//   GH_TOKEN=… node scripts/current/current.mjs --dry-run --only owner/repo   # what it would change; writes nothing
//   GH_TOKEN=… node scripts/current/current.mjs --with-token --only owner/repo   # the same pull request, opened with that token
//
// It never pushes to a default branch and never touches a branch other than its own. Outside ourostack it also turns on auto-merge for Dependabot's
// pull requests labelled `merge-when-green`.
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { appJwt, createGitHub } from "./github.mjs";
import { AGENTS_PATH, agentsBar } from "./agents.mjs";
import { lowerBaseline } from "./baseline.mjs";
import { GENERATOR, regenerate } from "./generate.mjs";
import { DESK, NAMES, REPOS, UPDATERS, WORKFLOWS_PERMISSION, appleRequirement, asBytes, findPins, hxSquircleBehind, hxStylesheetBehind, isAppleCommit, isBefore, isBehind, isCandidate, isPackageFile, laggingHostCases, ouroPackages, ourostackPackages, takes } from "./pins.mjs";
import { bringsCheck, checkConfigs, checkRulesSection, seedKnown } from "./known.mjs";
import { CENSUS_ARTIFACT, CENSUS_BASELINE, CENSUS_FILE, carryCensus } from "./census.mjs";
import { RULES_PATH, applyRules, isIgnored, isUnder, reviewTeam } from "./rules.mjs";
import { readTarball } from "./tar.mjs";
import { landAll } from "./land.mjs";
import { listJobsAsync } from "../run-jobs.mjs";

export const BRANCH = "ouro-current/update";
/** Ouro UI's web and core repositories are where releases come from, not consumers. The native kits are both: they vendor core (#7224). */
const UPSTREAM = new Set([REPOS.web, REPOS.core]);
const NATIVE_KITS = new Set([REPOS.apple, REPOS.windows, REPOS.android]);

/** The newest stable release of each Ouro UI repository, with the commit its tag points at. */
export async function latestReleases(gh) {
  const out = {};
  for (const [follows, repo] of Object.entries(REPOS)) {
    const release = await gh.get(`repos/${repo}/releases/latest`);
    const commit = await gh.get(`repos/${repo}/commits/${encodeURIComponent(release.tag_name)}`);
    out[follows] = { repo, name: NAMES[follows], tag: release.tag_name, sha: commit.sha, url: release.html_url };
  }
  return out;
}

/**
 * How often a Desk pin moves: to the newest release as of midnight and noon UTC. Desk releases dozens of times a day and
 * every merge in ouroboros publishes a version, so following each release would publish for little and restart the open
 * pull request's checks before they end. Half a day leaves another half to fix a failed update before the pin is a day
 * behind, the most ouroboros allows. Chosen by the harness-small-fixes lane on 2026-12-23, for ouroboros's stopped
 * v2-alpha.73 release; a judgment, not a measurement.
 */
const RELEASE_WINDOW_MS = 12 * 60 * 60 * 1000;

export function windowStart(now, offset = 0) {
  const time = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return new Date(Math.floor((time - offset) / RELEASE_WINDOW_MS) * RELEASE_WINDOW_MS + offset);
}

export function repositoryWindowOffset(repo) {
  const hash = createHash("sha256").update(repo.toLowerCase()).digest();
  return (hash.readUInt32BE(0) % (RELEASE_WINDOW_MS / 60_000)) * 60_000;
}

const releaseForWindow = (history, at) =>
  history
    .filter((release) => !release.draft && !release.prerelease && release.published_at && Date.parse(release.published_at) <= at.getTime())
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))[0] ?? null;

const releaseIndex = (history, tag) => history.findIndex((release) => release.tag_name.replace(/^v/, "") === String(tag).replace(/^v/, ""));
const pinReleaseIndex = (history, pin) => pin.kind === "vendor-lock"
  ? history.findIndex((release) => release.sha === pin.commit)
  : releaseIndex(history, pin.current);

// `slack` is how many of the target's commits a pinned commit may lack and still count as at it. While a release waits
// for its window, one: the commit before a release holds everything but the release commit. Once the release is due,
// none, or that pin would never take it.
async function pinAtOrAhead(pin, target, history, sources, follows = "web", slack = 1) {
  if (pin.kind === "core-provenance") {
    return (await Promise.all(pin.tags.map((tag) => pinAtOrAhead({ current: tag }, target, history, sources, follows, slack)))).every(Boolean);
  }
  const currentIndex = pinReleaseIndex(history, pin);
  const targetIndex = target.kind ? pinReleaseIndex(history, target) : releaseIndex(history, target.tag);
  if (currentIndex >= 0 && targetIndex >= 0) return currentIndex <= targetIndex;
  const currentTag = currentIndex >= 0 ? history[currentIndex].tag_name : pin.kind === "vendor-lock" ? null : pin.current;
  const targetTag = targetIndex >= 0 ? history[targetIndex].tag_name : target.kind ? (target.kind === "vendor-lock" ? null : target.current) : target.tag;
  if (/^v?\d+(?:\.\d+)*$/.test(currentTag ?? "") && /^v?\d+(?:\.\d+)*$/.test(targetTag ?? "")) {
    const currentParts = currentTag.replace(/^v/, "").split(".").map(BigInt);
    const targetParts = targetTag.replace(/^v/, "").split(".").map(BigInt);
    for (let i = 0; i < Math.max(currentParts.length, targetParts.length); i++) {
      if ((currentParts[i] ?? 0n) !== (targetParts[i] ?? 0n)) return (currentParts[i] ?? 0n) > (targetParts[i] ?? 0n);
    }
    return true;
  }
  const compare = sources[`${follows}Compare`];
  if (!compare) return true;
  const currentRef = pin.kind === "vendor-lock" ? pin.commit : pin.current;
  const targetRef = target.kind ? (target.kind === "vendor-lock" ? target.commit : target.current) : target.sha;
  if (currentRef === targetRef) return true;
  try {
    return (await compare(currentRef, targetRef)).ahead_by <= slack;
  } catch (error) {
    if (error.status === 404) return false; // a commit GitHub no longer has is at no release
    throw error;
  }
}

function coveredWebReleases(pins, target, history) {
  const targetIndex = releaseIndex(history, target.tag);
  if (targetIndex < 0) return [];
  let oldestIndex = targetIndex;
  for (const pin of pins.filter((item) => item.follows === "web")) {
    const index = pinReleaseIndex(history, pin);
    if (index < 0) return [];
    oldestIndex = Math.max(oldestIndex, index);
  }
  return history.slice(targetIndex, oldestIndex).reverse();
}

/** The Desk release a pin moves to now, with the Git tree of its plugin. */
async function deskRelease(gh, now) {
  const until = windowStart(now).toISOString();
  let commit;
  let releaseVersion;
  for (let page = 1; !commit; page += 1) {
    const commits = await gh.get(`repos/${DESK.repo}/commits?sha=${DESK.branch}&until=${until}&per_page=100&page=${page}`);
    for (const candidate of commits) {
      const match = /^Release Desk (\d+\.\d+\.\d+)$/.exec(candidate.commit.message.split("\n")[0]);
      if (candidate.commit.author?.email === "41898282+github-actions[bot]@users.noreply.github.com" && match) {
        const run = /\bReleased by https:\/\/github\.com\/ourostack\/desk\/actions\/runs\/(\d+)\./.exec(candidate.commit.message)?.[1];
        if (!run) throw new Error(`Desk release ${candidate.sha} has no release run`);
        const jobs = await listJobsAsync((path) => gh.get(path), `repos/${DESK.repo}/actions/runs/${run}`);
        const push = jobs.find((job) => job.name === "Push the Desk release to main")?.steps?.find((step) => step.name === "Verify and push the release");
        const published = Date.parse(push?.completed_at);
        if (push?.conclusion !== "success" || !Number.isFinite(published)) throw new Error(`Desk release ${candidate.sha} has no confirmed push time`);
        // GitHub reports whole seconds; a step ending in the boundary second may have pushed after it.
        if (published >= Date.parse(until)) continue;
        commit = candidate;
        releaseVersion = match[1];
        break;
      }
    }
    if (!commit && commits.length < 100) throw new Error(`No Desk release found on ${DESK.branch} before ${until}`);
  }
  const folder = await gh.get(`repos/${DESK.repo}/contents/${dirname(DESK.path)}?ref=${commit.sha}`);
  const plugin = await gh.get(`repos/${DESK.repo}/contents/${DESK.path}/plugin.json?ref=${commit.sha}`);
  const { version } = JSON.parse(Buffer.from(plugin.content, "base64").toString("utf8"));
  if (version !== releaseVersion) throw new Error(`Desk release ${commit.sha} says ${releaseVersion}, but plugin.json says ${version}`);
  return { repo: DESK.repo, name: NAMES.desk, tag: `v${version}`, sha: commit.sha, tree: folder.find((entry) => entry.path === DESK.path).sha, url: `https://github.com/${DESK.repo}/blob/${commit.sha}/${DESK.path}/CHANGELOG.md` };
}

/** What a pin is at, in words a person can read: a vendor lock's commit is the day it was built, never its hash. */
export const pinAt = (pin) => (/^commit [0-9a-f]+$/i.test(pin.current) ? pin.label ?? "an earlier build" : pin.current);

/** The words in an update's description that keep it open until its packages are updated by hand; land.mjs looks for them. */
export const PACKAGES_HOLD = "Auto-merge is off until the package update is resolved.";

/** "Update to Ouro UI v1.3.187" or, for several, "Update to Ouro UI v1.3.187 and Ouro UI core v0.15.0". */
export function title(behind, releases) {
  const names = [...new Set(behind.map((pin) => pin.follows))].sort().map((follows) => `${NAMES[follows]} ${releases[follows].tag}`);
  return `Update to ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}`;
}

export function body(behind, releases, notes, sections = [], manualPackages = false, held = false, coveredWebReleases = [], latestWeb = releases.web) {
  const rows = behind.map((pin) => {
    const release = pin.repair ?? (pin.stylesheet || pin.squircles ? latestWeb : releases[pin.follows]);
    return `| \`${pin.file}\` | ${NAMES[pin.follows]} | ${/^commit [0-9a-f]+$/i.test(pin.current) ? pinAt(pin) : `\`${pin.current}\``} | [\`${release.tag}\`](${release.url}) |`;
  });
  return [
    // Versions and file names stay in code spans: a repository that runs Ouro UI's claims check on pull requests
    // reads a bare version as a claim to cite, and would fail every update.
    "Ouro Current moves the pins of this repository to the releases below.",
    "",
    "| File | Follows | From | To |",
    "|---|---|---|---|",
    ...[...new Set(rows)],
    "",
    ...(coveredWebReleases.length ? [`Ouro UI for web releases covered: ${coveredWebReleases.map((release) => `\`${release.tag_name}\``).join(", ")}.`, ""] : []),
    ...(behind.some((pin) => pin.follows === "web" || pin.follows === "core") ? ["To move Ouro UI for web or core pins now, run [Ouro Current](https://github.com/ourostack/ouro-ui/actions/workflows/ouro-current.yml) with `repositories` set to `owner/repo`.", ""] : []),
    ...(notes.length ? [...new Set(notes)].map((note) => `- ${note}`).concat("") : []),
    ...sections.flatMap((section) => [section, ""]),
    (manualPackages ? PACKAGES_HOLD : held ? "Somebody turned auto-merge off, so this pull request waits until somebody turns it back on or merges it." : "Your checks decide: Ouro Current merges this pull request when they pass, including the ones this repository doesn't require. To hold it, make it a draft.") + " A newer release updates this same pull request. The release notes say what changed: https://github.com/ourostack/ouro-ui/blob/main/UPGRADING.md",
    "",
    "<!-- ouro-current -->",
  ].join("\n");
}

/**
 * The repository_dispatch event that asks an app's sharded Ouro check to run every shard on client_payload.sha, and to
 * name its report artifacts `ouro-check…-full-<sha>`: a workflow that listens for it checks that commit out.
 */
export const FULL_RUN = "ouro-current-full-run";

/** How many of the default branch's newest commits are read for a finished result of a check an update failed. */
const MAIN_COMMITS = 10;

// Not checkSuite.app: GitHub refuses the whole query for it in an organisation with SAML sign-on.
const CHECKS_QUERY = `query($owner: String!, $name: String!, $oid: GitObjectID!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    object(oid: $oid) {
      ... on Commit {
        parents(first: 1) { nodes { oid } }
        statusCheckRollup {
          contexts(first: 100, after: $after) {
            pageInfo { hasNextPage endCursor }
            nodes {
              __typename
              ... on CheckRun { isRequired(pullRequestNumber: $number) name startedAt conclusion status checkSuite { workflowRun { workflow { id } } } }
              ... on StatusContext { isRequired(pullRequestNumber: $number) context createdAt state }
            }
          }
        }
      }
    }
  }
}`;

/** Every check on a commit and the commit's first parent, from the first client that may read them; else the last error. */
export async function checksOn(clients, repo, sha, number) {
  const [owner, name] = repo.split("/");
  let refused;
  for (const client of clients) {
    try {
      const nodes = [];
      let after = null;
      let commit;
      do {
        const data = await client.graphql(CHECKS_QUERY, { owner, name, oid: sha, number, after });
        commit = data.repository?.object;
        if (!commit) throw new Error("GitHub returned no such commit");
        const contexts = commit.statusCheckRollup?.contexts;
        nodes.push(...(contexts?.nodes ?? []));
        after = contexts?.pageInfo?.hasNextPage ? contexts.pageInfo.endCursor : null;
        if (contexts?.pageInfo?.hasNextPage && !after) throw new Error("GitHub gave no cursor for the next page of checks");
      } while (after);
      return { nodes, parent: commit.parents?.nodes?.[0]?.oid ?? null };
    } catch (error) {
      refused = error;
    }
  }
  return { error: refused };
}

const RED = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ERROR", "CANCELLED", "ACTION_REQUIRED"]);
/** A check's result. A cancelled check is red: a run that fails fast cancels the required checks it had left. */
export const verdict = (check) => {
  if (check.__typename === "CheckRun" ? check.status !== "COMPLETED" : ["EXPECTED", "PENDING"].includes(check.state)) return "pending";
  return RED.has(check.conclusion ?? check.state) ? "red" : "green";
};

/**
 * A check's result on the default branch: null when this commit says nothing about it, because it was skipped there. A
 * cancelled one is red beside a failure in its own workflow, which is a run that failed fast, and otherwise unfinished:
 * a newer push replaced its run.
 */
function mainVerdict(check, checks) {
  if (!check || ["SKIPPED", "NEUTRAL", "STALE"].includes(check.conclusion)) return null;
  if (check.conclusion !== "CANCELLED") return verdict(check);
  const workflow = (item) => item.checkSuite?.workflowRun?.workflow?.id;
  return checks.some((item) => item.conclusion !== "CANCELLED" && verdict(item) === "red" && workflow(item) === workflow(check)) ? "red" : "pending";
}

/**
 * The newest result of each check, by its name and workflow: a check that failed and then passed is listed twice. One
 * still running has no completion time, and one still queued may have no start either, so an unfinished one wins a tie.
 */
export function newestChecks(nodes) {
  const newest = new Map();
  for (const check of nodes) {
    const key = JSON.stringify([check.__typename, check.name ?? check.context, check.checkSuite?.workflowRun?.workflow?.id]);
    const pending = verdict(check) === "pending";
    const time = check.startedAt ?? check.createdAt ?? (pending ? "9999" : "");
    const known = newest.get(key);
    if (!known || time > known.time || (time === known.time && pending)) newest.set(key, { check, time });
  }
  return new Map([...newest].map(([key, { check }]) => [key, check]));
}

/**
 * Where an app's build downloads each native kit from. A kit's release is on GitHub before these serve its packages, and
 * an app moved to it in between can't build. `packages` are asked for when the repository only names a version.
 */
const REGISTRIES = {
  nuget: {
    name: "nuget.org",
    packages: ["ouro.ui.windows", "ouro.actions"],
    url: (id) => `https://api.nuget.org/v3-flatcontainer/${id}/index.json`,
    versions: (text) => JSON.parse(text).versions,
  },
  gradle: {
    name: "Maven Central",
    packages: ["ouro-actions", "ouro-hx"],
    url: (id) => `https://repo1.maven.org/maven2/bot/ouro/ui/${id}/maven-metadata.xml`,
    versions: (text) => [.../<versions>([\s\S]*?)<\/versions>/.exec(text)[1].matchAll(/<version>\s*([^<\s]+)\s*<\/version>/g)].map((match) => match[1]),
  },
};

/**
 * How long a registry gets for one whole answer, in milliseconds. Chosen with this check on 31 December 2026: both
 * answered in under 0.8 s from one Mac that day, and a run that visits every repository has 30 minutes. Ten seconds is
 * a guess at "not answering", and nothing depends on it being exact: a pin that waits moves in a later run.
 */
const REGISTRY_LIMIT = 10_000;

const bare = (tag) => tag.replace(/^v/, "");

/** Downloads and caches what the updaters read: release tarballs, release assets, and the consumer's own files. */
export function createSources(publicGh, { unzip = defaultUnzip, fetchImpl = globalThis.fetch, registryLimit = REGISTRY_LIMIT } = {}) {
  const registries = new Map();
  // A registry that let one request run out isn't asked again in this run, so it costs the run one limit, not one per repository.
  const silent = new Set();
  /** Every version a registry has of a package, none when it has no such package, or null when it gave no usable answer. */
  const askRegistry = async (kind, id) => {
    if (silent.has(kind)) return null;
    const stop = new globalThis.AbortController();
    let timer;
    const limit = new Promise((resolve) => {
      timer = globalThis.setTimeout(() => {
        silent.add(kind);
        stop.abort();
        resolve(null);
      }, registryLimit);
    });
    const answer = (async () => {
      const response = await fetchImpl(REGISTRIES[kind].url(id), { signal: stop.signal });
      if (response.status === 404) return [];
      const versions = response.ok ? REGISTRIES[kind].versions(await response.text()) : null;
      return Array.isArray(versions) ? versions : null;
    })().catch(() => null);
    try {
      return await Promise.race([answer, limit]);
    } finally {
      globalThis.clearTimeout(timer);
    }
  };
  const tarballs = new Map();
  const zips = new Map();
  const histories = {};
  const releaseHistory = (follows) => (histories[follows] ??= (async () => {
    const data = await publicGh.graphql(`query {
      repository(owner: "ourostack", name: "${follows === "web" ? "ouro-ui" : "ouro-ui-core"}") {
        releases(first: 100, orderBy: {field: CREATED_AT, direction: DESC}) {
          nodes { tagName publishedAt isDraft isPrerelease tagCommit { oid } url }
        }
      }
    }`, {});
    return data.repository.releases.nodes.map((release) => ({
      tag_name: release.tagName, published_at: release.publishedAt, draft: release.isDraft,
      prerelease: release.isPrerelease, sha: release.tagCommit?.oid, html_url: release.url,
    })).filter((release) => release.sha);
  })());
  const releaseAt = async (follows, tag) => {
    const release = (await releaseHistory(follows)).find((item) => item.tag_name === tag);
    if (!release) throw new Error(`${REPOS[follows]} has no published release ${tag}`);
    return { ...release, repo: REPOS[follows], name: NAMES[follows], tag, url: release.html_url };
  };
  const webReleaseHistory = () => releaseHistory("web");
  const webRelease = (tag) => releaseAt("web", tag);
  const assetZip = (follows, tag, assetName) => {
    const key = `${follows}@${tag}/${assetName}`;
    if (!zips.has(key)) {
      zips.set(key, (async () => {
        const release = await publicGh.get(`repos/${REPOS[follows]}/releases/tags/${encodeURIComponent(tag)}`);
        const asset = release.assets.find((item) => item.name === assetName);
        if (!asset) throw new Error(`${REPOS[follows]} ${tag} has no asset ${assetName}`);
        return publicGh.get(asset.browser_download_url, { raw: true, accept: "application/octet-stream" });
      })());
    }
    return zips.get(key);
  };
  return {
    /** The versions the registry a pin of this kind downloads from has of every one of these packages, or null when it can't be read. */
    async served(kind, packages) {
      const lists = await Promise.all((packages.length ? packages : REGISTRIES[kind].packages).map((id) => {
        const key = `${kind}/${id}`;
        if (!registries.has(key)) registries.set(key, askRegistry(kind, id));
        return registries.get(key);
      }));
      return lists.includes(null) ? null : lists.reduce((all, list) => all.filter((version) => list.includes(version)));
    },
    webReleaseHistory,
    webRelease,
    coreReleaseHistory: () => releaseHistory("core"),
    coreRelease: (tag) => releaseAt("core", tag),
    async webCompare(base, head) {
      return publicGh.get(`repos/${REPOS.web}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=1`);
    },
    async coreCompare(base, head) {
      return publicGh.get(`repos/${REPOS.core}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=1`);
    },
    /** "the 4 Dec build": the day a vendor lock's commit was made, for a person to read; null when it can't be read. */
    async buildName(follows, sha) {
      try {
        const commit = await publicGh.get(`repos/${REPOS[follows]}/commits/${encodeURIComponent(sha)}`);
        const date = new Date(commit.commit?.committer?.date ?? commit.commit?.author?.date);
        if (Number.isNaN(date.getTime())) return null;
        return `the ${date.getUTCDate()} ${date.toLocaleString("en-US", { month: "short", timeZone: "UTC" })} build`;
      } catch {
        return null;
      }
    },
    tarball(follows, tag) {
      const key = `${follows}@${tag}`;
      if (!tarballs.has(key)) tarballs.set(key, publicGh.get(`repos/${REPOS[follows]}/tarball/${encodeURIComponent(tag)}`, { raw: true }).then(readTarball));
      return tarballs.get(key);
    },
    /** Whether a release has a commit: its tag is that commit, or ahead of it. */
    async releaseHolds(follows, tag, commit) {
      const { status } = await publicGh.get(`repos/${REPOS[follows]}/compare/${commit}...${encodeURIComponent(tag)}`);
      return status === "identical" || status === "ahead";
    },
    async assetFile(follows, tag, assetName, path) {
      return unzip(await assetZip(follows, tag, assetName), path);
    },
    /**
     * The Ouro check reports a commit's checks uploaded (artifacts named ouro-check…), read with the app's token, or
     * the public one where the app may not read a repository's Actions; none when neither can.
     */
    async ciReports(gh, repo, sha) {
      for (const client of [gh, publicGh]) {
        try {
          const reports = [];
          const { workflow_runs: runs = [] } = await client.get(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`);
          // A full run (FULL_RUN) runs on the default branch's workflow, so its run is not on this commit: its
          // artifacts name the commit they checked instead.
          const { workflow_runs: full = [] } = await client.get(`repos/${repo}/actions/runs?event=repository_dispatch&per_page=20`);
          for (const run of [...runs, ...full]) {
            const { artifacts = [] } = await client.get(`repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`);
            const ours = (item) => (run.event === "repository_dispatch" ? item.name.endsWith(`-full-${sha}`) : true);
            for (const artifact of artifacts.filter((item) => /^ouro-check/.test(item.name) && ours(item) && !item.expired)) {
              const zip = await client.get(artifact.archive_download_url, { raw: true });
              try {
                reports.push(JSON.parse(String(unzip(zip, "report.json"))));
              } catch {
                // an artifact without a report (a shard's screenshots alone) has nothing to record
              }
            }
          }
          return reports;
        } catch {
          // this token may not read the repository's Actions: the next one tries
        }
      }
      return [];
    },
    /**
     * The workflows whose run on a commit uploaded an Ouro check report but had a job cancelled, as { id, path }, with
     * no full run of that workflow since: a sharded check that fails fast cancels the other shards, so their findings
     * were never reported (ourostack/ouroboros-website#293: 8 findings of a new rule, all from shards a failing one
     * cancelled). A full run is one dispatched on the commit, or a FULL_RUN event's run of the workflow that started
     * after the cut-short one. Read like ciReports; none when neither token can.
     */
    async ciCutShort(gh, repo, sha) {
      for (const client of [gh, publicGh]) {
        try {
          const { workflow_runs: runs = [] } = await client.get(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`);
          const { workflow_runs: sent = [] } = await client.get(`repos/${repo}/actions/runs?event=repository_dispatch&per_page=20`);
          const full = new Set(runs.filter((run) => run.event === "workflow_dispatch").map((run) => run.workflow_id));
          const cut = new Map();
          for (const run of runs) {
            if (run.status !== "completed" || full.has(run.workflow_id) || cut.has(run.workflow_id)) continue;
            if (sent.some((later) => later.workflow_id === run.workflow_id && later.created_at > run.created_at)) continue;
            const jobs = await listJobsAsync((url) => client.get(url), `repos/${repo}/actions/runs/${run.id}`);
            if (!jobs.some((job) => job.conclusion === "cancelled")) continue;
            const { artifacts = [] } = await client.get(`repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`);
            if (artifacts.some((item) => /^ouro-check/.test(item.name))) cut.set(run.workflow_id, { id: run.workflow_id, path: run.path });
          }
          return [...cut.values()];
        } catch {
          // this token may not read the repository's Actions: the next one tries
        }
      }
      return [];
    },
    /**
     * The HX census a commit's newest run uploaded (the ouro-census-actual artifact census-merge writes), as
     * { census, run: { id, url } }, read like ciReports; null when no run has one or neither token can read them.
     */
    async ciCensus(gh, repo, sha) {
      for (const client of [gh, publicGh]) {
        try {
          const { workflow_runs: runs = [] } = await client.get(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`);
          for (const run of [...runs].filter((item) => item.status === "completed").sort((a, b) => (a.created_at < b.created_at ? 1 : -1))) {
            const { artifacts = [] } = await client.get(`repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`);
            const artifact = artifacts.find((item) => item.name === CENSUS_ARTIFACT && !item.expired);
            if (!artifact) continue;
            const zip = await client.get(artifact.archive_download_url, { raw: true });
            return { census: JSON.parse(String(unzip(zip, CENSUS_FILE))), run: { id: run.id, url: run.html_url } };
          }
          return null;
        } catch {
          // this token may not read the repository's Actions: the next one tries
        }
      }
      return null;
    },
    /**
     * Whether a commit still has a workflow run that has not finished (queued or in progress), read like ciReports;
     * false when neither token can, so a repository whose Actions this cannot read is never held on a guess.
     */
    async ciPending(gh, repo, sha) {
      for (const client of [gh, publicGh]) {
        try {
          const { workflow_runs: runs = [] } = await client.get(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`);
          return runs.some((run) => run.status !== "completed");
        } catch {
          // this token may not read the repository's Actions: the next one tries
        }
      }
      return false;
    },
    /**
     * Whether an update's failed checks let it take the newest release before its window: every required check has
     * finished, at least one failed, and the repository's default branch (`base`, a commit) fails none of the same
     * checks. With main failing one too, a newer release cannot make the update pass, so it waits like any other. What
     * neither token can read counts as no, so the update still moves once per window, and `say` hears what was not read.
     */
    async ciFailed(gh, repo, sha, number, { base = null, say = console.log } = {}) {
      const checks = await checksOn([gh, publicGh], repo, sha, number);
      if (checks.error) {
        say("could not read the update's required checks, so a failed update waits for its next window", checks.error);
        return false;
      }
      const required = newestChecks(checks.nodes.filter((check) => check.isRequired));
      if ([...required.values()].some((check) => verdict(check) === "pending")) return false;
      let failed = [...required].filter(([, check]) => verdict(check) === "red").map(([key]) => key);
      if (!failed.length || !base) return failed.length > 0;
      // Main's newest commit may still be running a check, or not have started it, so each check is read from the
      // newest commit where it finished. One that none of these commits ran does not run on main.
      let unfinished = false;
      for (let commit = base, depth = 0; commit && failed.length && depth < MAIN_COMMITS; depth += 1) {
        const main = await checksOn([gh, publicGh], repo, commit, number);
        if (main.error) {
          say("could not read the default branch's checks, so the failed update waits for its next window", main.error);
          return false;
        }
        const newest = newestChecks(main.nodes);
        const verdicts = failed.map((key) => mainVerdict(newest.get(key), [...newest.values()]));
        if (verdicts.includes("red")) return false;
        unfinished ||= verdicts.includes("pending");
        failed = failed.filter((_, index) => verdicts[index] !== "green");
        commit = main.parent;
      }
      if (failed.length && unfinished) {
        say("the default branch has no finished result for a check the update failed, so the update waits for its next window");
        return false;
      }
      return true;
    },
    deskRelease: (now) => deskRelease(publicGh, now),
    /** Whether a Desk commit lacks changes the release has. A comparison's second page leaves out every changed file. */
    deskLacks: async (commit, release) => (await publicGh.get(`repos/${DESK.repo}/compare/${commit}...${release}?per_page=1&page=2`)).ahead_by > 0,
    /** Several files from one release asset, downloaded once: a Map of path to bytes, without the paths it lacks. */
    async assetFiles(follows, tag, assetName, paths) {
      const zip = await assetZip(follows, tag, assetName);
      const out = new Map();
      for (const path of paths) {
        try {
          out.set(path, unzip(zip, path));
        } catch {
          // not in the asset: the caller names what is missing
        }
      }
      return out;
    },
  };
}

function defaultUnzip(zip, path) {
  const dir = mkdtempSync(join(tmpdir(), "ouro-current-"));
  try {
    const file = join(dir, "asset.zip");
    writeFileSync(file, zip);
    return execFileSync("unzip", ["-p", file, path], { maxBuffer: 256 * 1024 * 1024 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The pins in a repository at a commit: its file list, filtered by name, then each candidate read. */
export async function readPins(gh, repo, sha) {
  const tree = await gh.get(`repos/${repo}/git/trees/${sha}?recursive=1`);
  const pins = [];
  const texts = {};
  const packageTexts = {};
  const blobs = new Map();
  for (const node of tree.tree) {
    if (node.type === "blob") blobs.set(node.path, node.sha);
    if (node.type !== "blob" || !isCandidate(node.path)) continue;
    const blob = await gh.get(`repos/${repo}/git/blobs/${node.sha}`);
    const text = Buffer.from(blob.content, "base64").toString("utf8");
    if (isPackageFile(node.path)) packageTexts[node.path] = text;
    let found;
    try {
      found = findPins(node.path, text);
    } catch {
      continue; // a file of that name that is not a pin file (unparseable JSON) is not ours
    }
    if (found.length) texts[node.path] = text;
    pins.push(...found);
  }
  // A core manifest a lock file vendors is the lock's to update.
  const locked = new Set(pins.filter((pin) => pin.kind === "vendor-lock").flatMap((pin) => JSON.parse(texts[pin.file]).sources.flatMap((source) => (source.files ?? []).map((file) => file.generatedPath))));
  return { pins: pins.filter((pin) => !(pin.kind === "core-manifest" && locked.has(pin.file))), texts, packageTexts, blobs, treeSha: tree.sha, truncated: Boolean(tree.truncated) };
}

// A new blob (#4719) or tree (#7104) may not be readable by the next Git request yet.
export const GIT_OBJECT_SETTLE = { delays: [1000, 3000, 8000] };

async function postGitObject(gh, path, body, missingObject) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await gh.post(path, body);
    } catch (error) {
      const delay = GIT_OBJECT_SETTLE.delays[attempt];
      if (error.status !== 422 || !missingObject.test(error.message) || delay === undefined) throw error;
      await new Promise((settle) => globalThis.setTimeout(settle, delay));
    }
  }
}

/** Writes the files as one commit on top of `parent`, and returns its sha (or the branch's, when nothing differs). */
async function commitFiles(gh, repo, parent, baseTree, files, message, existing) {
  const entries = [];
  for (const [path, value] of Object.entries(files)) {
    if (value === null) {
      entries.push({ path, mode: "100644", type: "blob", sha: null });
      continue;
    }
    const blob = await gh.post(`repos/${repo}/git/blobs`, { content: asBytes(value).toString("base64"), encoding: "base64" });
    entries.push({ path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const tree = await postGitObject(gh, `repos/${repo}/git/trees`, { base_tree: baseTree, tree: entries }, /not a valid blob/i);
  if (existing && existing.tree === tree.sha && existing.parent === parent) return { sha: existing.sha, changed: false };
  const commit = await postGitObject(gh, `repos/${repo}/git/commits`, { message, tree: tree.sha, parents: [parent] }, /\bTree SHA does not exist\b/i);
  return { sha: commit.sha, changed: true };
}

/** What every commit Ouro Current writes says after its title, so a commit someone else pushed is told apart. */
export const MARK = "\n\nOuro Current: ";

/**
 * The bot's branch, if it exists: its commit, that commit's tree and first parent, and whether it is still Ouro
 * Current's own: its commit, or that commit with only merges of the default branch on top ("Update branch", or an agent
 * keeping it current, as ourostack/ouroboros#1389 had three of).
 * Such a merge brings in nothing but the default branch, which the next update is built on anyway, so it is replaced;
 * any other commit on top is someone's fix, and is left to them.
 */
async function branchState(gh, repo, base) {
  try {
    const ref = await gh.get(`repos/${repo}/git/ref/heads/${BRANCH}`);
    const commit = await gh.get(`repos/${repo}/git/commits/${ref.object.sha}`);
    let walk = commit;
    for (let hops = 0; hops < 20 && !String(walk.message ?? "").includes(MARK) && (await mergesBase(gh, repo, walk, base)); hops += 1) {
      walk = await gh.get(`repos/${repo}/git/commits/${walk.parents[0].sha}`);
    }
    return { sha: commit.sha, tree: commit.tree.sha, parent: commit.parents[0]?.sha ?? null, ours: String(walk.message ?? "").includes(MARK), moves: String(walk.message ?? "") };
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}

/** Whether a commit is a merge of the default branch into the update branch: two parents, the second on `base`. */
async function mergesBase(gh, repo, commit, base) {
  if (!base || commit.parents?.length !== 2) return false;
  if (!new RegExp(`^Merge (remote-tracking )?branch '(origin/)?${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'`).test(String(commit.message ?? ""))) return false;
  try {
    const { status } = await gh.get(`repos/${repo}/compare/${commit.parents[1].sha}...${encodeURIComponent(base)}`);
    return status === "identical" || status === "ahead";
  } catch {
    return false;
  }
}

async function openPr(gh, repo, owner) {
  const list = await gh.get(`repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${BRANCH}`)}`);
  return list[0] ?? null;
}

/**
 * Turns on auto-merge (squash where allowed, else a merge commit), or says why it could not. The merge commit's
 * headline and body are given, never left to GitHub: its default squash text adds a `Co-authored-by: ouro-current[bot]`
 * trailer, which the organisation's no-AI-attribution rule forbids on main. With `head`, GitHub refuses once the
 * branch has moved past that commit.
 */
export async function autoMerge(gh, pr, commitBody, head = null) {
  const failures = [];
  const commitHeadline = `${pr.title} (#${pr.number})`;
  for (const method of ["SQUASH", "MERGE", "REBASE"]) {
    try {
      await gh.graphql(
        "mutation($id: ID!, $method: PullRequestMergeMethod!, $headline: String, $body: String, $head: GitObjectID) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method, commitHeadline: $headline, commitBody: $body, expectedHeadOid: $head }) { clientMutationId } }",
        { id: pr.node_id, method, headline: commitHeadline, body: commitBody, head },
      );
      return { on: true, note: null };
    } catch (error) {
      failures.push(error.message);
      if (!/merge method|not allowed|squash|rebase/i.test(error.message)) break;
    }
  }
  return { on: false, note: failures.at(-1) };
}

/** Turns off a pull request's auto-merge; false when GitHub would not, so the push goes ahead as before. */
export async function disarm(gh, pr) {
  try {
    await gh.graphql("mutation($id: ID!) { disablePullRequestAutoMerge(input: { pullRequestId: $id }) { clientMutationId } }", { id: pr.node_id });
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the last event that turned off a pull request's auto-merge, or took it out of the queue, was somebody other
 * than Ouro Current. GitHub gives the app's own turning off the same reason, so only the name tells them apart.
 */
export const turnedOffBySomeone = (last) =>
  Boolean(last) && (last.reason === "manual" || last.reasonCode === "manually_disabled") && last.actor?.login !== "ouro-current";

async function heldBySomeone(gh, pr) {
  const { node } = await gh.graphql(
    "query($id: ID!) { node(id: $id) { ... on PullRequest { timelineItems(last: 1, itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT, AUTO_MERGE_DISABLED_EVENT]) { nodes { ... on RemovedFromMergeQueueEvent { reason actor { login } } ... on AutoMergeDisabledEvent { reasonCode actor { login } } } } } } }",
    { id: pr.node_id },
  );
  return turnedOffBySomeone(node.timelineItems.nodes[0]);
}

/**
 * Turns on auto-merge for Dependabot's open pull requests labelled `merge-when-green`, and returns a line for each. It leaves
 * alone one a person took out of auto-merge or the queue, one the queue has rejected twice since its last commit, which would
 * otherwise go round for ever, and every one in a repository that names a review team. ourostack's own repositories have a job
 * for this already (ourostack/.github tools/rearm-merges).
 */
export async function armDependabot(gh, repo) {
  const [owner, name] = repo.split("/");
  if (owner === "ourostack") return [];
  const { repository } = await gh.graphql(
    `query($owner: String!, $name: String!, $rules: String!) { repository(owner: $owner, name: $name) { rules: object(expression: $rules) { ... on Blob { text } } pullRequests(states: OPEN, labels: ["merge-when-green"], first: 50) { nodes {
      node_id: id number title isDraft isInMergeQueue author { login } autoMergeRequest { enabledAt } commits(last: 1) { nodes { commit { committedDate } } }
      timelineItems(last: 20, itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT, AUTO_MERGE_DISABLED_EVENT]) { nodes { ... on RemovedFromMergeQueueEvent { createdAt reason } ... on AutoMergeDisabledEvent { reasonCode } } } } } } }`,
    { owner, name, rules: `HEAD:${RULES_PATH}` },
  );
  if (reviewTeam(JSON.parse(repository.rules?.text ?? "null"), owner)) return [];
  const lines = [];
  for (const pr of repository.pullRequests.nodes) {
    if (pr.author?.login !== "dependabot" || pr.isDraft || pr.isInMergeQueue || pr.autoMergeRequest) continue;
    const events = pr.timelineItems.nodes;
    const stopped = events.some((event) => event.reason === "manual" || event.reasonCode === "manually_disabled");
    const rejections = events.filter(({ createdAt }) => createdAt > pr.commits.nodes[0].commit.committedDate).length;
    const merge = stopped ? { note: "someone turned it off" } : rejections > 1 ? { note: "the merge queue rejected it twice" } : await autoMerge(gh, pr, "");
    lines.push(`#${pr.number} from Dependabot: auto-merge ${merge.on ? "on" : `off: ${merge.note}`}`);
  }
  return lines;
}

/** The ourostack packages a repository resolves whose manifest, at that revision, does not take ouro-ui-apple's release. */
async function appleHolds(gh, pins, texts, release) {
  const out = [];
  for (const pin of pins.filter((pin) => pin.kind === "swiftpm-resolved")) {
    for (const dependency of ourostackPackages(texts[pin.file])) {
      let manifest;
      try {
        manifest = Buffer.from((await gh.get(`repos/${dependency.repo}/contents/Package.swift?ref=${dependency.revision}`)).content, "base64").toString("utf8");
      } catch (error) {
        if (error.status === 404) continue;
        throw error;
      }
      const requirement = appleRequirement(manifest);
      if (requirement && !takes(requirement, release.tag)) out.push({ ...dependency, requirement });
    }
  }
  return out;
}

const RANGE = { commit: (v) => `only its commit ${v.slice(0, 7)}`, exact: (v) => `exactly ${v}`, minor: (v) => `${v} up to the next minor`, major: (v) => `${v} up to the next major` };
const holdNote = (holds, release) =>
  `${NAMES.apple} stays where it is for now: ${holds
    .map(({ repo, revision, requirement }) => `${repo} at ${revision.slice(0, 7)} takes ${RANGE[requirement.rule](requirement.version)}`)
    .join(", and ")}, so moving only this repository to ${release.tag} would leave its Swift packages unable to resolve. It moves once a revision of that package it resolves takes ${release.tag}.`;
const commitNote = (commits, release) =>
  `${NAMES.apple} stays where it is for now: ${release.tag} does not have ${commits.map((commit) => `\`${commit.slice(0, 7)}\``).join(" or ")}, which this repository pins. It moves once a release has ${commits.length > 1 ? "them" : "it"}.`;

/** Whether a path is a workflow, which an app writes only with the `workflows` permission. */
export const inWorkflows = (path) => /^\.github\/workflows\//.test(path);
const workflowNote = (paths) =>
  `Leaves ${paths.map((path) => `\`${path}\``).join(", ")} alone: ${WORKFLOWS_PERMISSION}. Keep the Ouro UI version in a file the workflow reads at run time, such as \`.github/ouro-hx-installed.json\`.`;

/** The newest release a registry serves, no newer than the kit's newest on GitHub, or null when it serves none. */
function servedRelease(versions, newest) {
  const version = versions.filter((each) => /^\d+(\.\d+)*$/.test(each) && !isBefore(newest.tag, each)).reduce((a, b) => (a && isBefore(b, a) ? a : b), null);
  if (!version) return null;
  const tag = `v${version}`;
  return tag === newest.tag ? newest : { ...newest, tag, url: `https://github.com/${newest.repo}/releases/tag/${tag}` };
}

/**
 * Whether a pull request's branch moves one of the waiting pins forward from what the default branch has: to a later
 * version, or from a commit to a release that has it, which `appleHas` answers.
 */
async function bringsMore(waits, pins, branchPins, appleHas) {
  const inFile = (among, { kind, file }) => among.filter((pin) => pin.kind === kind && pin.file === file);
  for (const there of branchPins) {
    // A file's pins are found in order, so each is compared with the same one. One whose file is gone is compared with any.
    const here = inFile(pins, there)[inFile(branchPins, there).indexOf(there)];
    for (const pin of waits.filter((pin) => pin.follows === there.follows && (!here || here === pin))) {
      if (pin.commit ? !there.commit && (await appleHas(`v${bare(there.current)}`, pin.commit)) : isBefore(pin.current, there.current)) return true;
    }
  }
  return false;
}

/** One repository: current, or updated through the bot's one pull request. */
export async function keepRepo(gh, repo, releases, sources, options = {}) {
  // Each try reads the repository again, so a moved main can also have merged, closed or edited the pull request.
  for (let left = MOVED_TRIES; ; left -= 1) {
    try {
      return await keepRepoOnce(gh, repo, releases, sources, options);
    } catch (error) {
      if (!(error instanceof MovedBase)) throw error;
      if (left <= 1) throw error.cause;
    }
  }
}

/** How many times one run reads a repository whose default branch keeps moving under it. */
const MOVED_TRIES = 3;

/** GitHub refused the update's commit, and the default branch has moved since the commit was built on it. */
class MovedBase extends Error {}

async function keepRepoOnce(gh, repo, releases, sources, { dryRun = false, now = () => new Date(), fetchImpl = null, early = false, log = console.log } = {}) {
  const info = await gh.get(`repos/${repo}`);
  const base = info.default_branch;
  const instant = now();
  // Look first: a merge during the pin reads would otherwise leave us with the old base and no
  // open pull request to recheck before writing its replacement (#7062).
  let existingPr = dryRun ? null : await openPr(gh, repo, info.owner.login);
  const head = (await gh.get(`repos/${repo}/git/ref/heads/${encodeURIComponent(base)}`)).object.sha;
  const found = await readPins(gh, repo, head);
  const { texts, blobs, treeSha } = found;
  // What the repository asks of every change (.github/ouro-current.json): a new version, a changelog fragment.
  const readAt = async (ref, path) => {
    try {
      const file = await gh.get(`repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${ref}`);
      return Buffer.from(file.content, "base64").toString("utf8");
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  };
  const read = (path) => readAt(head, path);
  const rulesText = found.pins.length ? await read(RULES_PATH) : null;
  const rules = rulesText === null ? null : JSON.parse(rulesText);
  const review = reviewTeam(rules, info.owner.login);
  // A repository never follows itself (Ouro UI's own copy of core's generator follows core, not Ouro UI), and a pin
  // the repository's rules ignore stays where it is.
  let pins = found.pins.filter((pin) => REPOS[pin.follows] !== repo && !isIgnored(rules, pin.file));
  // Package.resolved records what a manifest asked for, so its commit moves only with a manifest's pin of that commit.
  const inManifests = new Set(pins.filter((pin) => isAppleCommit(pin) && pin.kind !== "swiftpm-resolved").map((pin) => pin.commit));
  pins = pins.filter((pin) => pin.kind !== "swiftpm-resolved" || !pin.commit || inManifests.has(pin.commit));
  if (pins.some((pin) => pin.kind === "desk-lock")) {
    releases = { ...releases, desk: await sources.deskRelease(instant) };
    for (const pin of pins) if (pin.kind === "desk-lock") pin.behind = await sources.deskLacks(pin.commit, releases.desk.sha);
  }
  const releaseHolds = async (follows, tag, commit) => {
    try {
      return await sources.releaseHolds(follows, tag, commit);
    } catch (error) {
      if (error.status !== 404) throw error;
      return false; // GitHub has no such commit, so no release has it either
    }
  };
  // A release without a commit an app pins would take that commit's change back out. One such commit holds every pin of
  // Ouro UI for Apple here, since the pins of one app must agree and several can share a file.
  const appleHas = (tag, commit) => releaseHolds("apple", tag, commit);
  const unreleased = [];
  for (const commit of new Set(pins.filter(isAppleCommit).map((pin) => pin.commit))) if (!(await appleHas(releases.apple.tag, commit))) unreleased.push(commit);
  for (const pin of pins) if (isAppleCommit(pin)) pin.behind = !unreleased.includes(pin.commit);
  // Host cases at a commit the release lacks are ahead of it, so they wait for no app host.
  for (const pin of pins) {
    for (const held of laggingHostCases(pin, releases[pin.follows]).filter(({ commit }) => commit)) {
      if (await releaseHolds("core", releases.core.tag, held.commit)) held.tag = (await sources.buildName?.("core", held.commit)) ?? "an earlier build";
      else pin.hostCases = pin.hostCases.filter((entry) => entry !== held);
    }
  }
  let consumer = null;
  const ctx = {
    ...sources,
    /** Every path in the repository, from its tree, without reading a file. */
    consumerPaths: () => [...blobs.keys()],
    consumerFiles: async () => (consumer ??= readTarball(await gh.get(`repos/${repo}/tarball/${head}`, { raw: true }))),
    /** One file of the repository, or null when it has none at that path. */
    consumerFile: async (path) => (blobs.has(path) ? Buffer.from((await gh.get(`repos/${repo}/git/blobs/${blobs.get(path)}`)).content, "base64") : null),
    /** The files directly in one folder of the repository, read one blob at a time rather than as a tarball. */
    consumerFolder: async (dir) => {
      const out = new Map();
      for (const [path, sha] of blobs) {
        if (dirname(path) !== dir) continue;
        const blob = await gh.get(`repos/${repo}/git/blobs/${sha}`);
        out.set(path, Buffer.from(blob.content, "base64"));
      }
      return out;
    },
  };
  // An install record already on the release whose stylesheet lacks what the release's theme items add (an update that
  // moved the components alone, before Ouro Current wrote stylesheets: #1843) is behind too, for its stylesheet.
  for (const pin of pins) {
    if (pin.kind !== "hx-installed" || isBehind(pin, releases.web)) continue;
    if (await hxStylesheetBehind(pin, texts[pin.file], releases.web, ctx)) pin.stylesheet = true;
    // Its build lacks the squircleCorners() plugin the release draws squircles in WebKit with (#3488).
    else if (await hxSquircleBehind(pin, texts[pin.file], releases.web, ctx)) pin.squircles = true;
  }
  const needsWebRelease = pins.some((pin) => pin.follows === "web" && pin.kind !== "workflow-tag" && isBehind(pin, releases.web));
  const needsCoreRelease = !NATIVE_KITS.has(repo.toLowerCase()) && pins.some((pin) => pin.follows === "core" && isBehind(pin, releases.core));
  const failedChecks = Boolean(
    (needsWebRelease || needsCoreRelease) &&
    !early &&
    existingPr?.head?.sha &&
    sources.ciFailed &&
    await sources.ciFailed(gh, repo, existingPr.head.sha, existingPr.number, {
      base: head,
      say: (what, error) => log(`${info.private ? "a private repository" : repo}: ${what}${error ? `: ${info.private ? privateReason(error, repo) : error.message}` : ""}`),
    }),
  );
  let history = [];
  let targetReleases = releases;
  let waitingForWebWindow = false;
  let eligible = null;
  if (needsWebRelease && !early && !failedChecks && sources.webReleaseHistory && sources.webRelease) {
    history = (await sources.webReleaseHistory())
      .filter((release) => !release.draft && !release.prerelease && release.published_at)
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    eligible = releaseForWindow(history, windowStart(instant, repositoryWindowOffset(repo)));
    if (!eligible) {
      waitingForWebWindow = true;
    } else if (eligible.tag_name !== releases.web.tag) {
      targetReleases = { ...releases, web: await sources.webRelease(eligible.tag_name) };
      waitingForWebWindow = true;
    }
  }
  if (waitingForWebWindow && existingPr?.head?.sha) {
    const branchPins = (await readPins(gh, repo, existingPr.head.sha)).pins;
    // With no release from before the window in the list, every listed one is newer than the window's.
    const targetIndex = eligible ? releaseIndex(history, targetReleases.web.tag) : history.length;
    let branchTargetTag = null;
    let branchTargetIndex = Infinity;
    for (const pin of pins.filter((item) => item.follows === "web" && item.kind !== "workflow-tag")) {
      const branchPin = branchPins.find((item) => item.file === pin.file && item.follows === pin.follows && item.source === pin.source);
      if (!branchPin) continue;
      const branchIndex = pinReleaseIndex(history, branchPin);
      const currentTag = branchIndex >= 0 ? history[branchIndex].tag_name : null;
      if (branchIndex >= 0 && targetIndex >= 0 && branchIndex <= targetIndex && !(await pinAtOrAhead(pin, branchPin, history, sources))) {
        if (branchIndex < branchTargetIndex) {
          branchTargetIndex = branchIndex;
          branchTargetTag = currentTag;
        }
      } else if (branchIndex < 0 && await pinAtOrAhead(branchPin, targetReleases.web, history, sources) && !(await pinAtOrAhead(pin, branchPin, history, sources))) {
        throw new Error("Cannot preserve an open web update whose release is outside the release history");
      }
    }
    if (branchTargetTag) {
      targetReleases = { ...targetReleases, web: await sources.webRelease(branchTargetTag) };
      waitingForWebWindow = targetReleases.web.tag !== releases.web.tag;
    }
  }
  const webWindowed = waitingForWebWindow;
  const windowedAhead = new Set();
  if (webWindowed && targetReleases.web.tag !== releases.web.tag) {
    for (const pin of pins.filter((item) => item.follows === "web" && item.kind !== "workflow-tag" && !item.stylesheet && !item.squircles)) {
      if (await pinAtOrAhead(pin, targetReleases.web, history, sources)) windowedAhead.add(pin);
    }
  } else if (webWindowed) {
    for (const pin of pins.filter((item) => item.follows === "web" && item.kind !== "workflow-tag" && !item.stylesheet && !item.squircles)) windowedAhead.add(pin);
  }
  let coreWindowed = false;
  if (needsCoreRelease && !early && !failedChecks && sources.coreReleaseHistory && sources.coreRelease) {
    const coreHistory = (await sources.coreReleaseHistory())
      .filter((release) => !release.draft && !release.prerelease && release.published_at)
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    const coreEligible = releaseForWindow(coreHistory, windowStart(instant, repositoryWindowOffset(repo)));
    coreWindowed = !coreEligible || coreEligible.tag_name !== releases.core.tag;
    if (coreEligible && coreWindowed) targetReleases = { ...targetReleases, core: await sources.coreRelease(coreEligible.tag_name) };
    if (coreWindowed && existingPr?.head?.sha) {
      const branchPins = (await readPins(gh, repo, existingPr.head.sha)).pins;
      const targetIndex = coreEligible ? releaseIndex(coreHistory, targetReleases.core.tag) : coreHistory.length;
      let branchTargetIndex = Infinity;
      for (const pin of pins.filter((item) => item.follows === "core")) {
        const branchPin = branchPins.find((item) => item.file === pin.file && item.follows === pin.follows && item.source === pin.source);
        if (!branchPin) continue;
        const branchIndex = pinReleaseIndex(coreHistory, branchPin);
        if (branchIndex >= 0 && branchIndex <= targetIndex && !(await pinAtOrAhead(pin, branchPin, coreHistory, sources, "core"))) {
          branchTargetIndex = Math.min(branchTargetIndex, branchIndex);
        } else if (branchIndex < 0 && await pinAtOrAhead(branchPin, targetReleases.core, coreHistory, sources, "core") && !(await pinAtOrAhead(pin, branchPin, coreHistory, sources, "core"))) {
          throw new Error("Cannot preserve an open core update whose release is outside the release history");
        }
      }
      if (branchTargetIndex < Infinity) {
        targetReleases = { ...targetReleases, core: await sources.coreRelease(coreHistory[branchTargetIndex].tag_name) };
        coreWindowed = targetReleases.core.tag !== releases.core.tag;
      }
    }
    for (const pin of pins.filter((item) => item.follows === "core")) {
      const newerProvenance = pin.kind === "core-provenance" && (await Promise.all(pin.allTags.map((tag) =>
        pinAtOrAhead({ current: targetReleases.core.tag }, { kind: "core-pin", current: tag }, coreHistory, sources, "core"),
      ))).some((atOrAhead) => !atOrAhead);
      if ((!coreEligible && coreWindowed && targetReleases.core.tag === releases.core.tag) || newerProvenance || await pinAtOrAhead(pin, targetReleases.core, coreHistory, sources, "core", coreWindowed ? 1 : 0)) windowedAhead.add(pin);
    }
  }
  // An install record that waits for its window can lack what its own release's stylesheet or squircles need, as one on
  // the newest release can: it is repaired from its own release, without moving the pin.
  for (const pin of windowedAhead) {
    if (pin.kind !== "hx-installed" || releaseIndex(history, pin.current) < 0) continue;
    const own = await sources.webRelease(history[releaseIndex(history, pin.current)].tag_name);
    if (await hxStylesheetBehind(pin, texts[pin.file], own, ctx)) pin.stylesheet = true;
    else if (await hxSquircleBehind(pin, texts[pin.file], own, ctx)) pin.squircles = true;
    if (pin.stylesheet || pin.squircles) pin.repair = own;
  }
  let behind = pins.filter((pin) =>
    pin.stylesheet || pin.squircles ||
    (isBehind(pin, pin.kind === "workflow-tag" ? releases.web : targetReleases[pin.follows]) && !windowedAhead.has(pin)),
  );
  // An app that also builds an ourostack package which takes ouro-ui-apple itself (Ouro MD and its app shell) resolves
  // only when both take the same version. Ouro UI for Apple waits until each such package, at the revision the app
  // resolves, takes the new release: moving the app alone left ouro-md#194 unable to resolve its packages.
  const swiftHolds = !unreleased.length && behind.some((pin) => pin.follows === "apple") ? await appleHolds(gh, pins, texts, releases.apple) : [];
  const appleNote = unreleased.length ? commitNote(unreleased, releases.apple) : swiftHolds.length ? holdNote(swiftHolds, releases.apple) : null;
  if (appleNote) behind = behind.filter((pin) => pin.follows !== "apple");
  for (const pin of pins) if (pin.kind === "vendor-lock" || isAppleCommit(pin)) pin.label = (await sources.buildName?.(pin.follows, pin.commit)) ?? "an earlier build";
  const result = { repo, private: Boolean(info.private), pins: pins.map((pin) => ({ kind: pin.kind, file: pin.file, follows: pin.follows, current: pin.current, label: pin.label, latest: releases[pin.follows].tag, behind: Boolean(pin.stylesheet || pin.squircles || isBehind(pin, releases[pin.follows])), ...(unreleased.includes(pin.commit) ? { waiting: true } : {}), ...(laggingHostCases(pin, releases[pin.follows]).length ? { hostCases: laggingHostCases(pin, releases[pin.follows]).map(({ file, tag }) => ({ file, tag })) } : {}) })) };
  const leftOpen = existingPr ? { number: existingPr.number, url: existingPr.html_url, title: existingPr.title, autoMerge: Boolean(existingPr.auto_merge), note: "left as it is", pushed: false } : null;
  const waitNotes = appleNote ? [appleNote] : [];
  for (const [kind, { name: registry }] of Object.entries(REGISTRIES)) {
    const theirs = behind.filter((pin) => pin.kind === kind);
    if (!theirs.length || !sources.served) continue;
    const { follows } = theirs[0];
    const newest = `${NAMES[follows]} \`${releases[follows].tag}\``;
    const versions = await sources.served(kind, ouroPackages(kind, Object.fromEntries(Object.entries(found.packageTexts).filter(([path]) => !isIgnored(rules, path)))));
    const unread = `${registry} couldn't be read to check for ${newest}`;
    // Rebuilding or closing the pull request without these pins could take back a move it already brings.
    if (!versions && existingPr) return { ...result, state: "skipped", reason: `${unread}, so the open pull request stays as it is until a later run.`, pr: leftOpen };
    const release = versions && servedRelease(versions, releases[follows]);
    if (release === releases[follows]) continue;
    if (release) targetReleases = { ...targetReleases, [follows]: release };
    behind = behind.filter((pin) => pin.kind !== kind || (release && isBehind(pin, release)));
    waitNotes.push(`${versions ? `${newest} isn't on ${registry} yet` : unread}, so its pins ${behind.some((pin) => pin.kind === kind) ? `move to \`${release.tag}\` for now` : "wait for the next run"}.`);
  }
  if (pins.length === 0 || behind.length === 0) {
    const waiting = ["web", "core"].filter((follows) => (follows === "web" ? webWindowed : coreWindowed) && pins.some((pin) =>
      pin.follows === follows &&
      pin.kind !== "workflow-tag" &&
      !pin.stylesheet &&
      !pin.squircles &&
      isBehind(pin, releases[follows]) &&
      !behind.includes(pin),
    ));
    const hosts = result.pins.flatMap((pin) => (pin.hostCases ?? []).map(({ file, tag }) => `\`${file}\` is still at ${/^v?\d/.test(tag) ? `\`${tag}\`` : tag} while the rest is at \`${pin.latest}\`: update the app host to pass the newer cases, then move them together.`));
    // The pull request itself may be what brought the base up to date. Close it even while releases wait for their window.
    if (existingPr && (await gh.get(`repos/${repo}/pulls/${existingPr.number}`)).state === "open") {
      const waits = pins.filter((pin) => (pin.follows === "apple" ? appleNote : REGISTRIES[pin.kind]) && isBehind(pin, releases[pin.follows]));
      if (waits.length && (await bringsMore(waits, pins, (await readPins(gh, repo, existingPr.head.sha)).pins, appleHas))) return { ...result, state: "skipped", reason: [...waitNotes, ...hosts].join(" "), pr: leftOpen };
      const why = unreleased.length ? "This pull request is no longer needed." : waiting.length || waitNotes.length ? "This repository already has everything this pull request brings, so it is no longer needed." : "This repository is already on the newest releases, so this pull request is no longer needed.";
      const later = waiting.length ? [`${waiting.map((follows) => `${NAMES[follows]} ${releases[follows].tag}`).join(" and ")} ${waiting.length > 1 ? "come" : "comes"} in a new one at the next update window.`] : [];
      await gh.post(`repos/${repo}/issues/${existingPr.number}/comments`, { body: [why, ...later, ...waitNotes].join(" ") });
      await gh.patch(`repos/${repo}/pulls/${existingPr.number}`, { state: "closed" });
    }
    if (waiting.length) return { ...result, state: "scheduled", reason: [`${waiting.map((follows) => `${NAMES[follows]} ${releases[follows].tag}`).join(" and ")} will be picked up at the next 12-hour window.`, ...waitNotes, ...hosts].join(" "), pr: null };
    if (waitNotes.length) return { ...result, state: "skipped", reason: [...waitNotes, ...hosts].join(" "), pr: null };
    return { ...result, state: pins.length === 0 ? "no-pins" : "current", ...(hosts.length ? { reason: hosts.join(" ") } : {}), pr: null };
  }
  // Each file's pins apply in turn to its text, so two pins in one file (two vendored sources) both land.
  const files = {};
  const notes = [...waitNotes];
  // The Ouro check rules the release adds to a check the app vendors, which the body lists under their own heading, after the notes.
  const checkRules = [];
  const heldPins = new Set();
  // The files each followed product's update changes, for a changelog that tells only some of them.
  const moved = {};
  let manualPackages = false;
  // HX and a vendor lock can both edit the same manifest. Only pin updaters see these
  // edits; the later comparisons against the default branch still need its original bytes.
  const packages = new Map();
  const pinContext = {
    ...ctx,
    consumerFile: async (path) => packages.get(path) ?? ctx.consumerFile(path),
    consumerFiles: async () => new Map([...(await ctx.consumerFiles()), ...packages]),
  };
  const releaseForPin = (pin) => pin.repair ?? (pin.stylesheet || pin.squircles ? releases.web : targetReleases[pin.follows]);
  for (const pin of behind) {
    const text = typeof files[pin.file] === "string" ? files[pin.file] : texts[pin.file];
    const update = await UPDATERS[pin.kind](pin, text, releaseForPin(pin), pinContext);
    // An updater that holds its pin back whole (an Ouro HX release the app's build cannot draw yet: #3488) moves nothing,
    // and its note says why.
    if (update.held) heldPins.add(pin);
    if (update.manualPackages) manualPackages = true;
    Object.assign(files, update.files);
    (moved[pin.follows] ??= []).push(...Object.keys(update.files));
    for (const [path, value] of Object.entries(update.files)) {
      if (value !== null && /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml)$/.test(path)) packages.set(path, asBytes(value));
    }
    notes.push(...update.notes);
    checkRules.push(...(update.checkRules ?? []));
  }
  // Every pin held back: nothing to propose, not even what the repository's rules ask of a change.
  if (heldPins.size === behind.length) return { ...result, state: "skipped", reason: [...new Set(notes)].join(" "), pr: leftOpen };
  behind = behind.filter((pin) => !heldPins.has(pin));
  // A new ouro-actions generator generates the projections again, as the repository runs generate (ouro-ui-core#123).
  const generated = await regenerate(files, ctx);
  Object.assign(files, generated.files);
  for (const paths of Object.values(moved)) if (paths.some((path) => GENERATOR.test(path))) paths.push(...Object.keys(generated.files));
  notes.push(...generated.notes);
  // Fewer lint hits in what the update vendors lowers the app's oxlint baseline, which its lint holds every count to (spoonjoy-v2#814).
  const linted = await lowerBaseline(files, ctx);
  Object.assign(files, linted.files);
  notes.push(...linted.notes);
  // GitHub lets an app write under .github/workflows/ only with the `workflows` permission, which Ouro Current does not
  // ask for: it would need every installation approved again, and give the app write access to every repository's CI.
  // A pin there is left alone and said so; the repository keeps the version in a file its workflow reads instead.
  const held = [...new Set([...Object.keys(files), ...behind.map((pin) => pin.file)].filter(inWorkflows))].sort();
  for (const path of held) delete files[path];
  if (held.length) notes.push(workflowNote(held));
  if (behind.every((pin) => inWorkflows(pin.file))) return { ...result, state: "skipped", reason: [...waitNotes, workflowNote(held)].join(" "), pr: leftOpen };
  const shown = behind.filter((pin) => !inWorkflows(pin.file));
  const repairTags = [...new Set(shown.map((pin) => releaseForPin(pin).tag))].join(" and ");
  const name = shown.every((pin) => pin.squircles) ? `Draw squircles in WebKit with ${NAMES.web} ${repairTags}` : shown.every((pin) => pin.stylesheet || pin.squircles) ? `Update the stylesheet to ${NAMES.web} ${repairTags}` : title(shown, targetReleases);
  const latestRelease = async () => {
    try {
      return (await gh.get(`repos/${repo}/releases/latest`)).tag_name ?? null;
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  };
  const tagged = async (version) => {
    for (const tag of [`v${version}`, version]) {
      try {
        await gh.get(`repos/${repo}/git/ref/tags/${encodeURIComponent(tag)}`);
        return true;
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    return false;
  };
  const published = async (name, version) => (await (fetchImpl ?? globalThis.fetch)(`https://registry.npmjs.org/${name.replace("/", "%2F")}/${version}`)).ok;
  const told = behind.map((pin) => pin.follows).filter((follows) => !rules?.changelog?.paths || moved[follows].some((path) => isUnder(rules.changelog.paths, path)));
  // A product whose pins are only repaired is told by the release they are on, never by a window's older one.
  const releaseTold = (follows) => {
    const theirs = behind.filter((pin) => pin.follows === follows);
    return releaseForPin(theirs.find((pin) => !pin.stylesheet && !pin.squircles) ?? theirs[0]);
  };
  const newest = [...new Set(told)].sort().map((follows) => `${NAMES[follows]} ${releaseTold(follows).tag}`);
  const readUpdated = async (path) => path in files ? files[path]?.toString("utf8") ?? null : read(path);
  const asked = await applyRules(rules, { read: readUpdated, latestRelease, tagged, published, releases: newest.join(" and "), newest: releaseTold(told[0] ?? behind[0].follows).tag });
  Object.assign(files, asked.files);
  notes.push(...asked.notes);
  // Two pins that vendor the same generator say the same thing once.
  notes.splice(0, notes.length, ...new Set(notes));
  // Every updater held back (a set that moves together or not at all): there is nothing to propose, and the notes say why.
  if (Object.keys(files).length === 0) return { ...result, state: "skipped", reason: notes.join(" "), pr: leftOpen };
  // Ouro UI's bar for the agents working here rides along in AGENTS.md, between markers (agents.mjs).
  if (!isIgnored(rules, AGENTS_PATH)) {
    const agents = await agentsBar(read, info.owner.login);
    Object.assign(files, agents.files);
    notes.push(...agents.notes);
  }
  if (review) notes.push(`Auto-merge is off: this repository asks \`${info.owner.login}/${review}\` to review the update.`);
  if (dryRun) {
    return { ...result, state: "would-update", pr: null, plan: { title: name, files: Object.keys(files).sort(), notes, sections: [checkRulesSection(checkRules, null, checkConfigs(files)[0])].filter(Boolean) } };
  }
  const existing = await branchState(gh, repo, base);
  // The pull request open when this run began may have merged or closed since (GitHub deletes a merged pull request's
  // branch): main as this run read it is from before that, so nothing is written, neither a branch on the old main nor
  // a title on the merged pull request, and the next run starts from the new main (#1840).
  if (existingPr) {
    existingPr = await gh.get(`repos/${repo}/pulls/${existingPr.number}`);
    if (existingPr.state !== "open") return { ...result, state: "skipped", reason: `#${existingPr.number} ${existingPr.merged ? "merged" : "closed"} while this run read the repository, so the next run starts from the new main.`, pr: null };
  } else if (existing) {
    // Someone may have reopened the pull request while we read the pins.
    existingPr = await openPr(gh, repo, info.owner.login);
  }
  // Someone pushed to the open pull request's branch (a fix its checks needed): as Dependabot does, leave it to them
  // rather than force-push their work away. Closing the pull request or deleting the branch hands it back.
  if (existing && !existing.ours && existingPr) {
    return { ...result, state: "pr", pr: { number: existingPr.number, url: existingPr.html_url, title: existingPr.title, autoMerge: Boolean(existingPr.auto_merge), note: "edited by someone else, so left alone", pushed: false, edited: true } };
  }
  // The last push's checks may still be running: force-pushing a newer release over them restarts those checks, so a
  // release that keeps coming before the repository's slowest check finishes never gets a run that completes (#3573).
  // The newer release waits; the run after this one, once nothing is still queued or in progress, moves the pull
  // request straight to whatever is newest by then, in one push.
  if (!early && !failedChecks && existing?.ours && existingPr && sources.ciPending && (await sources.ciPending(gh, repo, existing.sha))) {
    return { ...result, state: "pr", pr: { number: existingPr.number, url: existingPr.html_url, title: existingPr.title, autoMerge: Boolean(existingPr.auto_merge), note: "held: its last push still has checks running, so this release waits for them to finish", pushed: false, held: true } };
  }
  // An Ouro check rule this update brings in: the findings the pull request's own checks reported for it are recorded as
  // known, so they pass and a new one fails (known.mjs). The run after the one that brought the rule writes them.
  let seed = null;
  const seeding = Boolean(existing?.ours && sources.ciReports && bringsCheck(files));
  if (seeding) {
    const reports = await sources.ciReports(gh, repo, existing.sha);
    // Each check's own ouro-check.json, the one it reads where it runs: a package's in a monorepo, not the root's.
    for (const path of checkConfigs(files)) {
      const one = await seedKnown({
        files,
        oldCheck: async (folder) => {
          const own = await ctx.consumerFolder(folder.replace(/\/$/, ""));
          return own.has(`${folder}run.ts`) ? [...own.values()].map(String) : [];
        },
        reports,
        base: await read(path),
        branch: await readAt(existing.sha, path),
        widened: checkRules.filter((rule) => rule.widened).map((rule) => rule.rule),
      });
      if (!one) continue;
      files[path] = one.file;
      seed ??= { ...one, path };
    }
  }
  const moves = `${MARK.trim()} ${behind.map((pin) => `${pin.file} ${pinAt(pin)} to ${releaseForPin(pin).tag}`).join("; ")}.`;
  // The census the update's own checks recorded, carried into the app's baseline when every change in it is to Ouro's
  // own controls (census.mjs). Only a census of this very update counts: one built on an older main, or bringing
  // another release, measured something else.
  if (sources.ciCensus && !isIgnored(rules, CENSUS_BASELINE)) {
    const baseCensus = await read(CENSUS_BASELINE);
    const thisUpdate = Boolean(existing?.ours && existing.parent === head && existing.moves.includes(moves));
    if (baseCensus !== null && thisUpdate) {
      const carried = carryCensus({ base: baseCensus, actual: await sources.ciCensus(gh, repo, existing.sha), branch: await readAt(existing.sha, CENSUS_BASELINE) });
      if (carried.file) files[CENSUS_BASELINE] = carried.file;
      if (carried.note) notes.push(carried.note);
    }
  }
  const commit = await commitFiles(gh, repo, head, treeSha, files, `${name}\n\n${moves}`, existing);
  // Auto-merge left on from the last push lets a merge queue take the pull request in the same second as this push,
  // and GitHub then started no \`pull_request\` checks for it (ourostack/m365crawl#366, 07:45Z). It is turned off
  // before the push, and land.mjs lands the pull request once the new commit's checks have passed.
  const disarmed = (commit.changed || manualPackages) && existing && existingPr?.auto_merge ? await disarm(gh, existingPr) : false;
  if (manualPackages && existingPr?.auto_merge && !disarmed) throw new Error(`#${existingPr.number} needs a package update and GitHub would not turn off auto-merge`);
  if (commit.changed) {
    try {
      if (existing) await gh.patch(`repos/${repo}/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: true });
      else await gh.post(`repos/${repo}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
    } catch (error) {
      // The branch went between the read and the write: its pull request merged or closed and GitHub deleted it, as the
      // check above catches when it happens earlier. The next run starts from the new main (ourostack/ouro-ui#1993).
      if (existing && error.status === 422 && /reference does not exist/i.test(error.message)) {
        return { ...result, state: "skipped", reason: `${existingPr ? `#${existingPr.number}'s branch` : `The ${BRANCH} branch`} was deleted while this run wrote it (its pull request merged or closed), so the next run starts from the new main.`, pr: null };
      }
      // GitHub refuses a commit whose workflows no branch holds from an app without the `workflows` permission, which is
      // what an update built on the old main becomes when main's workflows change before this write (#7429).
      if (error.status === 403 && /not accessible by integration/i.test(error.message)) {
        const tip = (await gh.get(`repos/${repo}/git/ref/heads/${encodeURIComponent(base)}`)).object.sha;
        if (tip !== head) {
          throw new MovedBase(`${base} moved from ${head} to ${tip}`, { cause: error });
        }
      }
      // GitHub keeps the branch of a pull request in a merge queue as it is: the queued update merges, or leaves the
      // queue, and the next run brings it up to date (ourostack/ouro-ui#1809).
      if (!(existing && existingPr && error.status === 422 && /merge queue/i.test(error.message))) throw error;
      return { ...result, state: "pr", pr: { number: existingPr.number, url: existingPr.html_url, title: existingPr.title, autoMerge: Boolean(existingPr.auto_merge), note: "in the merge queue, so left as it is until it merges or leaves the queue", pushed: false } };
    }
  }
  // The reports seeding read came from a run that a failing shard cut short, and nothing new was pushed, so no run on
  // the branch will ever report the cancelled shards. A FULL_RUN repository_dispatch event, which needs only the
  // Contents write the app has, asks the check's workflow to run every shard on the commit; the next round records
  // what that run reports. A workflow without that trigger is left alone, and the result says so.
  let fullRun = null;
  if (seeding && !commit.changed && sources.ciCutShort) {
    for (const workflow of await sources.ciCutShort(gh, repo, existing.sha)) {
      const text = workflow.path ? await read(workflow.path) : null;
      if (!text?.includes(FULL_RUN)) {
        fullRun = `${workflow.path ?? `workflow ${workflow.id}`} has no \`repository_dispatch\` trigger for \`${FULL_RUN}\`, so the cancelled shards' findings wait for a run that reports them`;
        continue;
      }
      try {
        await gh.post(`repos/${repo}/dispatches`, { event_type: FULL_RUN, client_payload: { sha: existing.sha } });
        fullRun = `sent \`${FULL_RUN}\` for ${existing.sha}, since a failing shard cancelled the others in ${workflow.path}`;
      } catch (error) {
        fullRun = `could not send \`${FULL_RUN}\` (${error.status ?? error.message}), so the cancelled shards' findings wait for a run that reports them`;
      }
    }
  }
  if (behind.some((pin) => pin.follows === "web") && sources.webReleaseHistory) {
    if (!history.length) {
      history = (await sources.webReleaseHistory())
        .filter((release) => !release.draft && !release.prerelease && release.published_at)
        .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
    }
  }
  const covered = history.length ? coveredWebReleases(behind, targetReleases.web, history) : [];
  if (history.length && behind.some((pin) => pin.follows === "web" && pinReleaseIndex(history, pin) < 0)) {
    notes.push("A previous web pin does not match a recent release, so its covered releases could not be listed.");
  }
  const leftOff = Boolean(existingPr && !existingPr.auto_merge && !review && !manualPackages && (await heldBySomeone(gh, existingPr)));
  const text = body(behind, targetReleases, notes, [checkRulesSection(checkRules, seed, checkConfigs(files)[0])].filter(Boolean), manualPackages, leftOff, covered, releases.web);
  let pr = existingPr;
  if (pr) {
    if (pr.title !== name || pr.body !== text) pr = await gh.patch(`repos/${repo}/pulls/${pr.number}`, { title: name, body: text });
  } else {
    try {
      pr = await gh.post(`repos/${repo}/pulls`, { title: name, body: text, head: BRANCH, base });
    } catch (error) {
      // A request that GitHub answered with a server error may still have opened the pull request, and the retry then
      // meets "already exists": that pull request is this run's own, so it is the one to carry on with.
      if (error.status !== 422 || !/already exists/i.test(error.message)) throw error;
      const found = await openPr(gh, repo, info.owner.login);
      if (!found) throw error;
      pr = found.title !== name || found.body !== text ? await gh.patch(`repos/${repo}/pulls/${found.number}`, { title: name, body: text }) : found;
    }
  }
  if (review) {
    // A repository that asked for review after the pull request armed auto-merge has it turned off, so a person decides.
    // One that stays armed would merge without the review, so the run fails rather than report it off.
    if (pr.auto_merge && !disarmed && !(await disarm(gh, pr))) throw new Error(`#${pr.number} has auto-merge on and GitHub would not turn it off, so it could merge without review by ${info.owner.login}/${review}`);
    const team = `${info.owner.login}/${review}`;
    // Asked when the pull request opens and after each push; between pushes, only if the team is not waiting and nobody
    // has reviewed yet (a request that failed before), so a team that already reviewed is not asked again for nothing.
    const waiting = Boolean(existingPr?.requested_teams?.some((item) => item.slug === review));
    const ask = !existingPr || commit.changed || (!waiting && (await gh.get(`repos/${repo}/pulls/${pr.number}/reviews`)).length === 0);
    let note = ask ? `review requested from ${team}` : `review left to ${team}, already asked`;
    if (ask) {
      try {
        await gh.post(`repos/${repo}/pulls/${pr.number}/requested_reviewers`, { team_reviewers: [review] });
      } catch (error) {
        note = `could not request review from ${team} (${error.status ?? error.message}), which needs to be a team with access to this repository`;
      }
    }
    return { ...result, state: "pr", pr: { number: pr.number, url: pr.html_url, title: name, autoMerge: false, note, pushed: commit.changed, review: team, ...(fullRun ? { fullRun } : {}) } };
  }
  if (manualPackages) return { ...result, state: "pr", pr: { number: pr.number, url: pr.html_url, title: name, autoMerge: false, note: "package update needed", pushed: commit.changed } };
  // Auto-merge waits only for required checks, so it stays off here and land.mjs lands the update (#7772).
  const on = Boolean(pr.auto_merge) && !disarmed;
  const note = leftOff ? "someone turned it off" : on ? null : "it lands once every check has passed";
  return { ...result, state: "pr", pr: { number: pr.number, url: pr.html_url, title: name, autoMerge: on, note, pushed: commit.changed, ...(fullRun ? { fullRun } : {}) } };
}

/**
 * Every installation of the app, every repository it can see. A repository that fails is reported, never skipped in
 * silence, and the others still run.
 */
export async function keepCurrent({ appId, privateKey, makeGitHub = createGitHub, publicToken = null, only = null, early = [], now = () => new Date(), log = console.log, unzip } = {}) {
  const app = () => makeGitHub({ token: appJwt(appId, privateKey, now().getTime()), scheme: "Bearer" });
  const publicGh = makeGitHub({ token: publicToken });
  const releases = await latestReleases(publicGh);
  const sources = createSources(publicGh, { unzip });
  const installations = await app().all("app/installations");
  const repos = [];
  const requestedEarly = new Set(early.map((repo) => repo.toLowerCase()));
  for (const installation of installations) {
    const owner = installation.account?.login ?? String(installation.id);
    let gh;
    let list;
    try {
      const { token } = await app().post(`app/installations/${installation.id}/access_tokens`, {});
      gh = makeGitHub({ token });
      list = await gh.all("installation/repositories", "repositories");
    } catch (error) {
      repos.push({ repo: owner, private: false, state: "failed", error: `could not read the installation: ${error.message}`, pins: [] });
      continue;
    }
    for (const item of list) {
      if (item.archived || UPSTREAM.has(item.full_name) || (only && !only.some((name) => name.toLowerCase() === item.full_name.toLowerCase()))) continue;
      requestedEarly.delete(item.full_name.toLowerCase());
      try {
        const kept = await keepRepo(gh, item.full_name, releases, sources, { now, log, early: early.some((repo) => repo.toLowerCase() === item.full_name.toLowerCase()) });
        if (!item.private) log(`${item.full_name}: ${kept.state}${kept.reason ? `: ${kept.reason}` : ""}${kept.pr ? ` ${kept.pr.url}` : ""}`);
        repos.push(kept);
      } catch (error) {
        log(`${item.private ? "a private repository" : item.full_name}: failed: ${item.private ? privateReason(error, item.full_name) : error.message}`);
        repos.push({ repo: item.full_name, private: Boolean(item.private), state: "failed", error: error.message, reason: item.private ? privateReason(error, item.full_name) : null, pins: [] });
      }
      // On its own, so that a failure here is never reported as a failed update, nor the other way round.
      try {
        for (const line of await armDependabot(gh, item.full_name)) log(item.private ? `a private repository: ${line.replace(/ off: .*/s, " off")}` : `${item.full_name}: ${line}`);
      } catch (error) {
        log(`::warning::${item.private ? "a private repository" : item.full_name}: could not turn on auto-merge for Dependabot: ${item.private ? privateReason(error, item.full_name) : error.message}`);
      }
    }
  }
  for (const repo of requestedEarly) repos.push({ repo, private: true, state: "failed", reason: "not found in an Ouro Current installation; install the app on the repository first", pins: [] });
  return { schema: 1, generatedAt: now().toISOString(), releases, installations: installations.length, repos };
}

/**
 * Why a call for a private repository failed, in words safe for a public log: the kind of call (`PUT repos/<repo>/contents`),
 * GitHub's status and its message, with the repository's name and the file paths left out.
 */
export function privateReason(error, fullName) {
  const [owner, name] = fullName.split("/");
  const parts = /^(\w+) (\S+): (\d+) ([\s\S]*)$/.exec(error.message);
  if (!parts) return `${error.status ?? "error"} (no further detail)`;
  const [, method, path, status, body] = parts;
  let text = body;
  try {
    text = JSON.parse(body).message ?? body;
  } catch {
    // not JSON: the body is the message
  }
  const route = path.replace(/^repos\/[^/]+\/[^/]+/, "repos/<repo>").split("/").slice(0, 3).join("/");
  const word = (value) => new RegExp(`(?<![\\w.-])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\.git)?(?![\\w-]|\\.\\w)`, "gi");
  const hidden = text.replace(word(fullName), "<repo>").replace(word(name), "<repo>").replace(word(owner), "<owner>");
  return `${method} ${route}: ${status} ${hidden.slice(0, 200)}`;
}

/** What the public page shows: a private repository is counted but never named. */
export function publicView(report) {
  const shown = report.repos.filter((repo) => !repo.private);
  return {
    schema: 1,
    generatedAt: report.generatedAt,
    releases: Object.fromEntries(Object.entries(report.releases).map(([key, release]) => [key, { name: release.name, tag: release.tag, url: release.url }])),
    installations: report.installations,
    privateRepos: report.repos.length - shown.length,
    repos: shown
      .filter((repo) => repo.state !== "no-pins")
      .map((repo) => ({ repo: repo.repo, state: repo.state, pins: repo.pins.map(({ file, follows, current, label, latest, behind, waiting, hostCases }) => ({ file, follows, current, ...(label ? { label } : {}), latest, behind, ...(waiting ? { waiting } : {}), ...(hostCases ? { hostCases } : {}) })), pr: repo.pr ? { number: repo.pr.number, url: repo.pr.url } : null }))
      .sort((a, b) => a.repo.localeCompare(b.repo)),
  };
}

export function parseEarlyRepositories(value = "") {
  const repos = value.split(",").map((repo) => repo.trim()).filter(Boolean);
  for (const repo of repos) {
    if (!/^[a-z\d_.-]+\/[a-z\d_.-]+$/i.test(repo)) throw new Error("invalid repository input; use owner/repo");
  }
  return [...new Set(repos.map((repo) => repo.toLowerCase()))];
}

export async function main(argv = process.argv.slice(2), env = process.env, { makeGitHub = createGitHub, log = console.log, land = landAll } = {}) {
  const args = { out: null, only: null, early: "", dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--out") args.out = resolve(argv[++index]);
    else if (argv[index] === "--dry-run") args.dryRun = true;
    else if (argv[index] === "--with-token") args.withToken = true;
    else if (argv[index] === "--only") args.only = argv[++index].split(",");
    else if (argv[index] === "--early") args.early = argv[++index] ?? "";
    else throw new Error(`unknown argument ${argv[index]}`);
  }
  const eventInput = env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.GITHUB_EVENT_PATH
    ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8")).inputs?.repositories ?? ""
    : "";
  const early = parseEarlyRepositories(args.early || eventInput);
  if (args.withToken) {
    // The same pull request, opened with GH_TOKEN for the repositories named: a repository the app is not installed on
    // yet is kept current by hand with exactly what the app would write.
    if (!args.only || args.dryRun) throw new Error("--with-token needs --only <owner/repo>[,<owner/repo>], and is not --dry-run");
    const token = env.GH_TOKEN ?? env.GITHUB_TOKEN;
    if (!token) throw new Error("--with-token needs GH_TOKEN: a token that can push a branch and open a pull request in each repository");
    const gh = makeGitHub({ token });
    const releases = await latestReleases(gh);
    const sources = createSources(gh);
    let failed = 0;
    const opened = [];
    for (const repo of args.only) {
      try {
        const kept = await keepRepo(gh, repo, releases, sources, { log, early: early.some((name) => name.toLowerCase() === repo.toLowerCase()) });
        log(`${repo}: ${kept.state}${kept.reason ? `: ${kept.reason}` : ""}${kept.pr ? ` ${kept.pr.url}${kept.pr.edited ? ` (${kept.pr.note})` : kept.pr.autoMerge ? " (auto-merge on)" : ` (auto-merge off: ${kept.pr.note})`}` : ""}`);
        if (kept.pr) opened.push({ full_name: repo, private: false });
      } catch (error) {
        failed += 1;
        log(`${repo}: failed: ${error.message}`);
      }
    }
    // No other run looks at a repository without the app, so this one waits for the checks and lands the update itself.
    if (opened.length) failed += (await land([{ gh, repos: opened }], gh, { log, explain: true })).length;
    return failed ? 1 : 0;
  }
  if (args.dryRun) {
    // Reads only, with GH_TOKEN, for the repositories named: what the bot would change, without the app or a write.
    if (!args.only) throw new Error("--dry-run needs --only <owner/repo>[,<owner/repo>]");
    // A repository that fails is reported, and the others still run.
    const gh = makeGitHub({ token: env.GH_TOKEN ?? env.GITHUB_TOKEN ?? null });
    const releases = await latestReleases(gh);
    const sources = createSources(gh);
    const repos = [];
    for (const repo of args.only) {
      let kept;
      try {
        kept = await keepRepo(gh, repo, releases, sources, { dryRun: true, early: early.some((name) => name.toLowerCase() === repo.toLowerCase()) });
      } catch (error) {
        kept = { repo, state: "failed", error: error.message, pins: [] };
      }
      repos.push(kept);
      log(JSON.stringify(kept, null, 2));
    }
    if (args.out) {
      mkdirSync(dirname(args.out), { recursive: true });
      writeFileSync(args.out, `${JSON.stringify({ schema: 1, dryRun: true, repos }, null, 2)}\n`);
    }
    return repos.some((repo) => repo.state === "failed") ? 1 : 0;
  }
  if (!env.OURO_CURRENT_APP_ID || !env.OURO_CURRENT_PRIVATE_KEY) throw new Error("set OURO_CURRENT_APP_ID and OURO_CURRENT_PRIVATE_KEY (the app's ID and private key)");
  const report = await keepCurrent({ appId: env.OURO_CURRENT_APP_ID, privateKey: env.OURO_CURRENT_PRIVATE_KEY, publicToken: env.GH_TOKEN ?? env.GITHUB_TOKEN ?? null, only: early.length ? early : args.only, early, makeGitHub, log });
  if (args.out && !early.length) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, `${JSON.stringify(publicView(report), null, 2)}\n`);
  }
  const failed = report.repos.filter((repo) => repo.state === "failed");
  const prs = report.repos.filter((repo) => repo.state === "pr").length;
  console.log(`${report.installations} installations, ${report.repos.length} repositories: ${prs} with an update pull request, ${failed.length} failed.`);
  for (const repo of failed) console.log(`Failed: ${repo.private ? `a private repository: ${repo.reason}` : `${repo.repo}: ${repo.error}`}`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
