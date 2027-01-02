import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { drift, factsOf, gatherApple, gatherCore, pinnedProblems, render, renderAndroid, renderApple, renderPlatforms, renderSiteKits, renderWindows, syncUrlCache, urlOks } from "./platform-versions.mjs";
import { PAGE as PARITY_PAGE, readData, renderPage } from "./parity-matrix.mjs";
import { scratchDir } from "./scratch.mjs";
import { orderUrlCache } from "../registry/ouro/lib/ouro/claims-check.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const real = (path) => readFileSync(join(root, path), "utf8");
const VERSIONS = "scripts/parity-data/versions.json";
const PROVENANCE = "scripts/parity-data/provenance.json";
const PARITY = "scripts/parity-data/parity.json";
const PLATFORMS = "docs/platforms/README.md";
const APPLE_PAGE = "docs/platforms/apple.md";
const WINDOWS_PAGE = "docs/platforms/windows.md";
const ANDROID_PAGE = "docs/platforms/android.md";
const SITE_KITS = "site/src/platforms/kits.json";

const facts = {
  core: { tag: "v0.10.0", commit: "c".repeat(40) },
  web: { tag: "v1.3.24" },
  apple: { tag: "v0.5.1", commit: "a".repeat(40), coreTag: "v0.8.0", treeCoreTag: "v0.9.0" },
  windows: { tag: "v0.2.0", commit: "b".repeat(40), coreTag: "v0.10.0", treeCoreTag: "v0.10.0" },
  android: { tag: "v0.3.0", commit: "f".repeat(40), coreTag: "v0.15.0", treeCoreTag: "v0.15.0" },
};

/** A stand-in for GitHub's API and raw files, answering only what gather asks. */
function fakeGitHub(answers) {
  return async (url) => {
    if (!(url in answers)) return new globalThis.Response(`no ${url}`, { status: 404 });
    const body = answers[url];
    return new globalThis.Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
  };
}

test("the platform pages state what the committed data records, and the checked-in pages are rendered from it", () => {
  assert.deepEqual(drift(JSON.parse(real(VERSIONS)), real), []);
});

test("the pages' core and web come from the parity copies, and the Apple pin from versions.json", () => {
  const provenance = JSON.parse(real(PROVENANCE));
  const parity = JSON.parse(real(PARITY));
  const pages = factsOf(JSON.parse(real(VERSIONS)), real);
  assert.deepEqual(pages.core, { tag: provenance.coreTag, commit: provenance.coreCommit });
  assert.equal(pages.web.tag, parity.webTag);
  assert.deepEqual(pages.apple, JSON.parse(real(VERSIONS)).apple);
});

test("the list of versions is generated: each line names its release and the core it meets, with checked sources", () => {
  const page = renderPlatforms(real("docs/platforms/README.md"), facts);
  assert.match(page, /^- \*\*Web:\*\* \[v1\.3\.24\]\(https:\/\/github\.com\/ourostack\/ouro-ui\/releases\/tag\/v1\.3\.24\)\[\^web-release\] meets core v0\.10\.0, for its tokens\. .*\[\^web-core\]$/m);
  assert.match(page, /^- \*\*Apple:\*\* \[v0\.5\.1\]\(https:\/\/github\.com\/ourostack\/ouro-ui-apple\/releases\/tag\/v0\.5\.1\)\[\^apple-release\] meets core v0\.8\.0, and v0\.9\.0 for its A2UI conformance cases\. .*\[\^apple-core\]$/m);
  assert.match(page, /^Core's newest release is v0\.10\.0\.\[\^core-latest\]/m);
  assert.match(page, /^\[\^apple-core\]: https:\/\/github\.com\/ourostack\/ouro-ui-apple\/blob\/a{40}\/core-provenance\.json;.*verify:equals\(scripts\/parity-data\/versions\.json#apple\.coreTag\)=v0\.8\.0/m);
  assert.match(page, /^\[\^web-core\]: https:\/\/github\.com\/ourostack\/ouro-ui-core\/blob\/c{40}\/parity\.json;.*verify:equals\(scripts\/parity-data\/parity\.json#webTag\)=v1\.3\.24 verify:equals\(scripts\/parity-data\/provenance\.json#coreTag\)=v0\.10\.0/m);
  assert.match(page, /^\[\^core-latest\]: .*verify:equals\(scripts\/parity-data\/provenance\.json#coreTag\)=v0\.10\.0$/m);
  assert.doesNotMatch(page, /v0\.4\.0|v0\.5\.0/);
  // Rendering again changes nothing.
  assert.equal(renderPlatforms(page, facts), page);
});

test("two pins' version lines never conflict: the pages that name the releases merge in either order (#7302)", () => {
  const parityData = readData();
  /** Every page the pins write, with `facts`' releases on it. */
  const pagesAt = (facts) => {
    const platforms = { ...parityData.platforms };
    for (const kit of ["apple", "windows", "android"]) platforms[kit] = { ...platforms[kit], tag: facts[kit].tag, commit: facts[kit].commit };
    return { ...render(facts, real), [PARITY_PAGE]: renderPage(real(PARITY_PAGE), { ...parityData, platforms }) };
  };
  const kitAt = (tag, commit) => ({ tag, commit: commit.repeat(40), coreTag: "v0.99.0", treeCoreTag: "v0.99.0" });
  const pins = {
    core: { core: { tag: "v0.99.0", commit: "1".repeat(40) }, web: { tag: "v1.99.0" } },
    apple: { apple: kitAt("v0.91.0", "2") },
    windows: { windows: kitAt("v0.92.0", "3") },
    android: { android: kitAt("v0.93.0", "4") },
  };
  const dir = scratchDir("ouro-pins-");
  const file = (name, text) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };
  const base = pagesAt(facts);
  for (const [first, ours] of Object.entries(pins)) {
    for (const [second, theirs] of Object.entries(pins)) {
      if (first === second) continue;
      const [left, right, both] = [pagesAt({ ...facts, ...ours }), pagesAt({ ...facts, ...theirs }), pagesAt({ ...facts, ...ours, ...theirs })];
      for (const path of Object.keys(base)) {
        const merged = spawnSync("git", ["merge-file", "-p", file("ours", left[path]), file("base", base[path]), file("theirs", right[path])], { encoding: "utf8" });
        assert.equal(merged.status, 0, `${path}: ${second}'s pin conflicts with ${first}'s`);
        assert.equal(merged.stdout, both[path], `${path} after ${first}'s pin and then ${second}'s`);
      }
    }
  }
});

test("the Windows line names its release and the core it meets, with checked sources", () => {
  const page = renderPlatforms(real(PLATFORMS), facts);
  assert.match(page, /^- \*\*Windows:\*\* \[v0\.2\.0\]\(https:\/\/github\.com\/ourostack\/ouro-ui-windows\/releases\/tag\/v0\.2\.0\)\[\^windows-release\] meets core v0\.10\.0\. .*\[\^windows-core\]$/m);
  assert.match(page, /^\[\^windows-core\]: https:\/\/github\.com\/ourostack\/ouro-ui-windows\/blob\/b{40}\/core-provenance\.json;.*verify:equals\(scripts\/parity-data\/versions\.json#windows\.coreTag\)=v0\.10\.0$/m);
  assert.match(page, /^\[\^windows-release\]: .*verify:equals\(scripts\/parity-data\/versions\.json#windows\.tag\)=v0\.2\.0$/m);
});

test("the Android line names its release and the core it meets, with checked sources", () => {
  const page = renderPlatforms(real(PLATFORMS), facts);
  assert.match(page, /^- \*\*Android:\*\* \[v0\.3\.0\]\(https:\/\/github\.com\/ourostack\/ouro-ui-android\/releases\/tag\/v0\.3\.0\)\[\^android-release\] meets core v0\.15\.0\. .*\[\^android-core\]$/m);
  assert.match(page, /^\[\^android-core\]: https:\/\/github\.com\/ourostack\/ouro-ui-android\/blob\/f{40}\/core-provenance\.json;.*verify:equals\(scripts\/parity-data\/versions\.json#android\.coreTag\)=v0\.15\.0$/m);
  assert.match(page, /^\[\^android-release\]: .*verify:equals\(scripts\/parity-data\/versions\.json#android\.tag\)=v0\.3\.0$/m);
});

test("the Android page's release line names the core its release meets", () => {
  const page = renderAndroid(real(ANDROID_PAGE), facts);
  assert.match(page, /^Release \[v0\.3\.0\]\(https:\/\/github\.com\/ourostack\/ouro-ui-android\/releases\/tag\/v0\.3\.0\) meets core v0\.15\.0:/m);
  assert.match(page, /^\[\^core\]: https:\/\/github\.com\/ourostack\/ouro-ui-android\/releases\/tag\/v0\.3\.0; https:\/\/github\.com\/ourostack\/ouro-ui-android\/blob\/f{40}\/core-provenance\.json;.*verify:equals\(scripts\/parity-data\/versions\.json#android\.coreTag\)=v0\.15\.0$/m);
  assert.equal(renderAndroid(page, facts), page);
});

test("an Apple release that takes all of core from one tag names that tag alone", () => {
  const page = renderPlatforms(real("docs/platforms/README.md"), { ...facts, apple: { ...facts.apple, treeCoreTag: "v0.8.0" } });
  assert.match(page, /^- \*\*Apple:\*\* .* meets core v0\.8\.0\. .*\[\^apple-core\]$/m);
});

test("the Apple page's release line names the core its release meets", () => {
  const page = renderApple(real("docs/platforms/apple.md"), facts);
  assert.match(page, /^Release \[v0\.5\.1\]\(https:\/\/github\.com\/ourostack\/ouro-ui-apple\/releases\/tag\/v0\.5\.1\) meets core v0\.8\.0, and v0\.9\.0 for its A2UI conformance cases:/m);
  assert.match(page, /^\[\^core\]: https:\/\/github\.com\/ourostack\/ouro-ui-apple\/releases\/tag\/v0\.5\.1; https:\/\/github\.com\/ourostack\/ouro-ui-apple\/blob\/a{40}\/core-provenance\.json/m);
  assert.equal(renderApple(page, facts), page);
});

test("the Windows page's release line names the core its release meets", () => {
  const page = renderWindows(real(WINDOWS_PAGE), facts);
  assert.match(page, /^Release \[v0\.2\.0\]\(https:\/\/github\.com\/ourostack\/ouro-ui-windows\/releases\/tag\/v0\.2\.0\) meets core v0\.10\.0:/m);
  assert.match(page, /^\[\^core\]: https:\/\/github\.com\/ourostack\/ouro-ui-windows\/releases\/tag\/v0\.2\.0; https:\/\/github\.com\/ourostack\/ouro-ui-windows\/blob\/b{40}\/core-provenance\.json;.*verify:equals\(scripts\/parity-data\/versions\.json#windows\.coreTag\)=v0\.10\.0$/m);
  assert.equal(renderWindows(page, facts), page);
});

test("the lines that install a kit name its pinned release, whatever version they said before (#7256)", () => {
  const android = real(ANDROID_PAGE).replace(/ouro-hx:\d+\.\d+\.\d+/, "ouro-hx:0.1.7");
  assert.match(android, /ouro-hx:0\.1\.7/);
  assert.match(renderAndroid(android, facts), /^dependencies \{ implementation\("bot\.ouro\.ui:ouro-hx:0\.3\.0"\) \}$/m);
});

test("Windows installs from nuget.org with one command, on the guide and the start page alike, with no feed to add or token to make (#7759)", () => {
  const guide = renderWindows(real(WINDOWS_PAGE), facts);
  assert.deepEqual(guide.match(/^dotnet add .*$/gm), ["dotnet add package Ouro.UI.Windows"]);
  assert.equal(JSON.parse(renderSiteKits(real(SITE_KITS), facts)).windows.packageLine, "dotnet add package Ouro.UI.Windows");
  for (const text of [guide, real(SITE_KITS), real("site/src/platforms/windows-start.tsx")]) assert.doesNotMatch(text, /nuget\.pkg\.github|read:packages|nuget add source/);
});

test("the Windows pages generate actions with the package's build target and explain the published app's resource requirement (#7759)", () => {
  const guide = real(WINDOWS_PAGE);
  const start = real("site/src/platforms/windows-start.tsx");
  assert.equal(JSON.parse(real(SITE_KITS)).windows.generateLine, "dotnet build -t:OuroActions");
  assert.match(guide, /^dotnet build -t:OuroActions$/m);
  assert.ok(guide.indexOf("dotnet add package") < guide.indexOf("dotnet build -t:OuroActions"));
  assert.match(start, /<Command command=\{kit\.generateLine\}/);
  for (const text of [guide, start]) {
    assert.match(text, /README\.md#declare-your-actions/);
    assert.match(text, /EnableMsixTooling/);
    assert.match(text, /the published app crashes when it opens/);
    assert.doesNotMatch(text, /node vendor\/core\/ouro-actions-windows\.mts|controls draw nothing|controls&rsquo; templates load/);
  }
});

test("the site's kits.json names each kit's pinned release in its release, its link and its install lines, and nothing else moves (#7256)", () => {
  const before = JSON.parse(real(SITE_KITS));
  const after = JSON.parse(renderSiteKits(real(SITE_KITS), facts));
  assert.equal(after.android.release, "0.3.0");
  assert.equal(after.android.releaseUrl, "https://github.com/ourostack/ouro-ui-android/releases/tag/v0.3.0");
  assert.match(after.android.packageLine, /"bot\.ouro\.ui:ouro-hx:0\.3\.0"/);
  assert.match(after.android.attestLine, /ouro-hx-0\.3\.0\.aar/);
  assert.equal(after.windows.release, "0.2.0");
  assert.match(after.windows.attestLine, /Ouro\.UI\.Windows\.0\.2\.0\.nupkg/);
  for (const kit of ["windows", "android"]) for (const field of ["release", "releaseUrl", "packageLine", "attestLine"]) after[kit][field] = before[kit][field];
  assert.deepEqual(after, before);
});

test("an install line left at an older release is drift, named by file (#7256)", () => {
  const stale = (path) => (path === ANDROID_PAGE ? real(path).replace(/ouro-hx:\d+\.\d+\.\d+/, "ouro-hx:0.1.7") : real(path));
  assert.deepEqual(drift(JSON.parse(real(VERSIONS)), stale).map((problem) => problem.split(" ")[0]), [ANDROID_PAGE]);
});

test("a page that disagrees with the parity copies' release is drift, named by file, with the command that fixes it", () => {
  const provenance = JSON.parse(real(PROVENANCE));
  const read = (path) => (path === PROVENANCE ? JSON.stringify({ ...provenance, coreTag: "v9.9.9" }) : real(path));
  const problems = drift(JSON.parse(real(VERSIONS)), read);
  assert.ok(problems.some((problem) => problem.startsWith(PLATFORMS)));
  assert.ok(problems.every((problem) => /node scripts\/platform-versions\.mjs --render/.test(problem)));
});

test("a pinned Apple release that versions.json no longer matches is drift in the pages that state it", () => {
  const versions = JSON.parse(real(VERSIONS));
  const problems = drift({ ...versions, apple: { ...versions.apple, tag: "v9.9.9" } }, real);
  assert.ok(problems.some((problem) => problem.startsWith(PLATFORMS)));
  assert.ok(problems.some((problem) => problem.startsWith(APPLE_PAGE)));
});

test("the parity tables' copies are the release the Platforms pages name, which the Pages build sets to core's newest", () => {
  const provenance = JSON.parse(real(PROVENANCE));
  const parity = JSON.parse(real(PARITY));
  const pages = factsOf(JSON.parse(real(VERSIONS)), real);
  assert.equal(pages.core.tag, provenance.coreTag);
  assert.equal(pages.web.tag, parity.webTag);
  assert.deepEqual(Object.keys(provenance.files).sort(), ["actions.claims.json", "components.claims.json", "parity.json"]);
});

test("core's newest release is read from GitHub with the copies at it: the claim files from the release, parity.json from its commit", async () => {
  const commit = "c".repeat(40);
  const fetch = fakeGitHub({
    "https://api.github.com/repos/ourostack/ouro-ui-core/releases/latest": { tag_name: "v0.10.0" },
    "https://api.github.com/repos/ourostack/ouro-ui-core/commits/v0.10.0": { sha: commit },
    "https://github.com/ourostack/ouro-ui-core/releases/download/v0.10.0/components.claims.json": '{"claims":[]}',
    "https://github.com/ourostack/ouro-ui-core/releases/download/v0.10.0/actions.claims.json": '{"claims":[]}',
    [`https://raw.githubusercontent.com/ourostack/ouro-ui-core/${commit}/parity.json`]: { webTag: "v1.3.24" },
  });
  const { core, copies } = await gatherCore({ fetch, delayMs: 0 });
  assert.deepEqual(core, facts.core);
  assert.deepEqual(Object.keys(copies).sort(), ["actions.claims.json", "components.claims.json", "parity.json"]);
  assert.equal(JSON.parse(copies["parity.json"].toString("utf8")).webTag, "v1.3.24");
});

test("with the raw host down, core's parity.json is read from GitHub's API at the same commit (#7230)", async () => {
  const commit = "c".repeat(40);
  const answers = fakeGitHub({
    "https://api.github.com/repos/ourostack/ouro-ui-core/releases/latest": { tag_name: "v0.10.0" },
    "https://api.github.com/repos/ourostack/ouro-ui-core/commits/v0.10.0": { sha: commit },
    "https://github.com/ourostack/ouro-ui-core/releases/download/v0.10.0/components.claims.json": '{"claims":[]}',
    "https://github.com/ourostack/ouro-ui-core/releases/download/v0.10.0/actions.claims.json": '{"claims":[]}',
    [`https://api.github.com/repos/ourostack/ouro-ui-core/contents/parity.json?ref=${commit}`]: { webTag: "v1.3.24" },
  });
  const fetch = async (url, init) => (url.startsWith("https://raw.githubusercontent.com/") ? new globalThis.Response("down", { status: 503 }) : answers(url, init));
  const { copies } = await gatherCore({ fetch, delayMs: 0 });
  assert.equal(JSON.parse(copies["parity.json"].toString("utf8")).webTag, "v1.3.24");
});

test("the pinned Apple release is read from GitHub: its tag's commit and the cores its provenance names", async () => {
  const fetch = fakeGitHub({
    "https://api.github.com/repos/ourostack/ouro-ui-apple/commits/v0.5.1": { sha: "a".repeat(40) },
    [`https://raw.githubusercontent.com/ourostack/ouro-ui-apple/${"a".repeat(40)}/core-provenance.json`]: { coreTag: "v0.8.0", tree: { coreTag: "v0.9.0" } },
  });
  assert.deepEqual(await gatherApple("v0.5.1", { fetch, delayMs: 0 }), facts.apple);
});

test("a pinned kit release is drift when GitHub names another commit or core for its tag, with the command that pins it again", async () => {
  const versions = JSON.parse(real(VERSIONS));
  const repos = { apple: "ourostack/ouro-ui-apple", windows: "ourostack/ouro-ui-windows", android: "ourostack/ouro-ui-android" };
  const kitAnswers = (kit, commit, coreTag) => ({
    [`https://api.github.com/repos/${repos[kit]}/commits/${versions[kit].tag}`]: { sha: commit },
    [`https://raw.githubusercontent.com/${repos[kit]}/${commit}/core-provenance.json`]: { coreTag, tree: { coreTag: versions[kit].treeCoreTag } },
  });
  const github = ({ apple, windows, android }) => fakeGitHub({
    ...kitAnswers("apple", apple?.commit ?? versions.apple.commit, apple?.coreTag ?? versions.apple.coreTag),
    ...kitAnswers("windows", windows?.commit ?? versions.windows.commit, windows?.coreTag ?? versions.windows.coreTag),
    ...kitAnswers("android", android?.commit ?? versions.android.commit, android?.coreTag ?? versions.android.coreTag),
  });
  assert.deepEqual(await pinnedProblems(versions, { fetch: github({}), delayMs: 0 }), []);
  const appleMoved = await pinnedProblems(versions, { fetch: github({ apple: { commit: "d".repeat(40), coreTag: "v9.0.0" } }), delayMs: 0 });
  assert.equal(appleMoved.length, 1);
  assert.match(appleMoved[0], new RegExp(`--apple ${versions.apple.tag.replace(/\./g, "\\.")} and commit`));
  const windowsMoved = await pinnedProblems(versions, { fetch: github({ windows: { commit: "e".repeat(40), coreTag: "v0.12.1" } }), delayMs: 0 });
  assert.equal(windowsMoved.length, 1);
  assert.match(windowsMoved[0], new RegExp(`--windows ${versions.windows.tag.replace(/\./g, "\\.")} and commit`));
  const androidMoved = await pinnedProblems(versions, { fetch: github({ android: { commit: "9".repeat(40), coreTag: "v0.14.0" } }), delayMs: 0 });
  assert.equal(androidMoved.length, 1);
  assert.match(androidMoved[0], new RegExp(`--android ${versions.android.tag.replace(/\./g, "\\.")} and commit`));
});

test("GitHub failing to answer is an error to retry, not drift", async () => {
  await assert.rejects(gatherCore({ fetch: fakeGitHub({}), attempts: 1, delayMs: 0 }), { name: "VersionsUnreadable" });
  await assert.rejects(gatherApple("v0.5.1", { fetch: fakeGitHub({}), attempts: 1, delayMs: 0 }), { name: "VersionsUnreadable" });
});

/** Reads one pinned kit from a scripted GitHub: core-provenance.json's answers in turn, a status, "offline" for no answer, or "cut" for a body that breaks off. */
async function readProvenance(answers, coreTag = "v0.8.0") {
  const requests = [];
  const left = [...answers];
  const fetch = async (url, { headers }) => {
    if (url.includes("/commits/")) return new globalThis.Response(JSON.stringify({ sha: "a".repeat(40) }));
    assert.ok(left.length, "unexpected extra request");
    requests.push({ url, headers });
    const status = left.shift();
    if (status === "offline") throw new TypeError("fetch failed");
    if (status === "cut") return new globalThis.Response(new globalThis.ReadableStream({ start: (body) => body.error(new TypeError("terminated")) }));
    return new globalThis.Response(JSON.stringify({ coreTag, tree: { coreTag: "v0.9.0" } }), { status });
  };
  const outcome = await gatherApple("v0.5.1", { fetch, token: "test-token", delayMs: 0 }).catch((error) => error);
  return { outcome, requests, urls: requests.map(({ url }) => url) };
}

const RAW_PROVENANCE = `https://raw.githubusercontent.com/ourostack/ouro-ui-apple/${"a".repeat(40)}/core-provenance.json`;
const API_PROVENANCE = `https://api.github.com/repos/ourostack/ouro-ui-apple/contents/core-provenance.json?ref=${"a".repeat(40)}`;

test("after two server errors from the raw host, a kit's provenance is read from GitHub's API at the same commit (#7230)", async () => {
  const { outcome, requests, urls } = await readProvenance([503, 502, 200]);
  assert.deepEqual(outcome, facts.apple);
  assert.deepEqual(urls, [RAW_PROVENANCE, RAW_PROVENANCE, API_PROVENANCE]);
  assert.equal(requests[2].headers.accept, "application/vnd.github.raw+json");
  assert.equal(requests[2].headers.authorization, "Bearer test-token");
  assert.equal((await readProvenance([503, 503, 200], "v9.0.0")).outcome.coreTag, "v9.0.0", "changed content reaches the comparison");
  for (const status of [403, 404, 429, 503]) {
    const failed = await readProvenance([503, 503, status]);
    assert.equal(failed.outcome.name, "VersionsUnreadable");
    assert.ok(failed.outcome.message.startsWith(`${API_PROVENANCE} could not be read: ${status} `), failed.outcome.message);
  }
});

test("a missing file, a rate limit or a dropped connection keeps a kit's provenance on the raw host", async () => {
  for (const answers of [[404], [503, 404], [429, 429, 429], [403, 503, 200], [503, 429, 503], [503, 200], ["offline", 503, 200], ["cut", 200], ["cut", "cut", "cut"], ["offline", "offline", "offline"]]) {
    const { outcome, urls } = await readProvenance(answers);
    assert.deepEqual(urls, answers.map(() => RAW_PROVENANCE), answers.join(", "));
    if (answers.at(-1) !== 200) assert.ok(outcome.message.startsWith(`${RAW_PROVENANCE} could not be read: `), outcome.message);
  }
});

test("a server error from GitHub's API itself is retried where it was asked, with no second route", async () => {
  const asked = [];
  const fetch = async (url) => (asked.push(url), new globalThis.Response("down", { status: 503 }));
  await assert.rejects(gatherApple("v0.5.1", { fetch, delayMs: 0 }), { name: "VersionsUnreadable" });
  assert.deepEqual(asked, Array(3).fill("https://api.github.com/repos/ourostack/ouro-ui-apple/commits/v0.5.1"));
});

test("render writes versions.json with every kit's pin, and every page from the same facts", () => {
  const files = render(facts, real);
  assert.deepEqual(Object.keys(files).sort(), [ANDROID_PAGE, APPLE_PAGE, PLATFORMS, SITE_KITS, VERSIONS, WINDOWS_PAGE].sort());
  const written = JSON.parse(files[VERSIONS]);
  assert.deepEqual(Object.keys(written), ["$comment", "apple", "windows", "android"]);
  assert.deepEqual(written.apple, facts.apple);
  assert.deepEqual(written.windows, facts.windows);
  assert.deepEqual(written.android, facts.android);
});

test("rendering again keeps the claim cache in step: an address the pages stop citing leaves it, and one they start citing joins it", async () => {
  const old = "https://github.com/ourostack/ouro-ui-core/releases/tag/v0.12.1";
  const shared = "https://github.com/ourostack/ouro-ui-core/releases/tag/v0.9.0";
  const page = renderPlatforms(real(PLATFORMS), facts);
  const before = new Set([...urlOks(page), old, shared]);
  const after = urlOks(renderPlatforms(real(PLATFORMS), { ...facts, core: { tag: "v0.11.0", commit: "d".repeat(40) } }));
  const fresh = "https://github.com/ourostack/ouro-ui-core/releases/tag/v0.11.0";
  assert.ok(after.has(fresh) && !after.has(old));
  const cache = Object.fromEntries([...before].map((url) => [url, { status: 200, checked: "2026-11-01" }]));
  const asked = [];
  const synced = await syncUrlCache(cache, { before, after, citedElsewhere: (url) => url === shared, statusOf: async (url) => (asked.push(url), 200), today: "2026-11-18" });
  assert.equal(synced[old], undefined, "an address nothing cites any more leaves the cache");
  assert.deepEqual(synced[shared], { status: 200, checked: "2026-11-01" }, "an address another file still cites stays");
  assert.deepEqual(synced[fresh], { status: 200, checked: "2026-11-18" });
  assert.ok(asked.includes(fresh) && !asked.some((url) => url in cache), "only addresses the cache lacks are fetched");
  const kept = Object.keys(cache).filter((url) => url in synced);
  assert.deepEqual(Object.keys(synced).filter((url) => url in cache), kept, "existing entries stay in their relative order");
  assert.deepEqual(Object.keys(synced), Object.keys(orderUrlCache(cache, synced)), "matches claims-check's hash ordering");
});
