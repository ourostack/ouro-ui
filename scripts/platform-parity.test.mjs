import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { load, pinProblems, releaseProblems } from "./platform-parity.mjs";
import { cellText, componentRows, sideState, surfaceRows, totals } from "./parity-rows.mjs";

test("a side's state comes from its check text: tested, partly with what is open, or not yet", () => {
  assert.deepEqual(sideState(undefined), { state: "none", open: "" });
  assert.deepEqual(sideState("  "), { state: "none", open: "" });
  assert.deepEqual(sideState("The Button test measures it."), { state: "checked", open: "" });
  assert.deepEqual(sideState("The Button test. Not yet checked on web: the Alert. The drag allowance: x."), { state: "partly", open: "the Alert" });
  assert.deepEqual(sideState("A test. Not yet checked on web: 7:1 under increased contrast."), { state: "partly", open: "7:1 under increased contrast" });
  assert.deepEqual(sideState("NavTests. Not yet checked on Windows: every spec case's events, in ourostack/ouro-ui-windows#98."), { state: "partly", open: "every spec case's events, in ourostack/ouro-ui-windows#98" });
  assert.deepEqual(sideState("Not yet checked in web's components: Ouro check's rule is ourostack/ouro-ui#6186. Core checks what web takes from it."), { state: "partly", open: "Ouro check's rule is ourostack/ouro-ui#6186" });
  assert.deepEqual(sideState("Not yet checked on Android: every spec case's events, in ClaimsTest, in ourostack/ouro-ui-android#105."), { state: "none", open: "" });
  assert.deepEqual(sideState("Not yet checked on Android."), { state: "none", open: "" });
  assert.deepEqual(sideState("Not yet checked on Windows"), { state: "none", open: "" });
  assert.deepEqual(sideState("Not yet checked in web's components."), { state: "none", open: "" });
  assert.equal(cellText({ state: "none", open: "" }), "Not yet");
  assert.equal(cellText({ state: "partly", open: "the Alert" }), "Partly. Not yet: the Alert");
  assert.equal(cellText({ state: "checked", open: "" }), "Covered");
});

test("a claim with no web check shows as not yet on web, and the totals count it", () => {
  const rows = componentRows({ claims: [{ id: "a", tier: "must", appliesTo: ["button"], checks: { apple: "A test." } }, { id: "b", tier: "should", appliesTo: ["alert"], checks: { web: "A test.", apple: "A test." } }] });
  assert.deepEqual(rows.map((row) => [row.web.state, row.apple.state]), [["none", "checked"], ["checked", "checked"]]);
  assert.deepEqual(totals(rows), { claims: 2, web: { checked: 1, partly: 0, none: 1 }, apple: { checked: 2, partly: 0, none: 0 } });
});

test("a surface is listed with the claims that name it, and one no claim names is left out", () => {
  const rows = surfaceRows({ claims: [{ id: "x", appliesTo: ["cli", "reins"] }, { id: "y", appliesTo: ["cli"] }] });
  assert.deepEqual(rows.map((row) => [row.id, row.claims]), [["cli", ["x", "y"]], ["reins", ["x"]]]);
});

test("the vendored copies match the hashes provenance.json records, and one changed byte would not", () => {
  const data = load();
  assert.deepEqual(pinProblems(data.provenance), []);
  assert.match(data.provenance.coreTag, /^v\d+\.\d+\.\d+$/);
  assert.deepEqual(pinProblems({ files: { ...data.provenance.files, "parity.json": "0".repeat(64) } }), [`parity.json is ${data.provenance.files["parity.json"]}, and provenance.json says ${"0".repeat(64)}.`]);
});

/** Checks a release against a scripted GitHub, and says what was asked for. */
async function checkRelease({ parity = "{}\n", status = 200, manifestStatus = 200, claims = "c", token = "" } = {}) {
  const files = { "components.claims.json": "c", "actions.claims.json": "a", "parity.json": createHash("sha256").update("{}\n").digest("hex") };
  const requests = [];
  const fetch = async (url, { headers }) => {
    requests.push({ url, headers });
    if (url.endsWith("/dist-manifest.json")) return new globalThis.Response(JSON.stringify({ files: { "dist/hx/components.claims.json": claims, "dist/ax/actions.claims.json": "a" } }), { status: manifestStatus });
    return new globalThis.Response(parity, { status });
  };
  const outcome = await releaseProblems({ coreRepo: "ourostack/ouro-ui-core", coreTag: "v1.16.0", files }, { fetch, token }).catch((error) => error);
  return { outcome, requests };
}

const CORE_PARITY = "https://api.github.com/repos/ourostack/ouro-ui-core/contents/parity.json?ref=v1.16.0";

test("core's parity.json is read once at the recorded tag, from GitHub's API and never the raw host (#7157)", async () => {
  const { outcome, requests } = await checkRelease({ token: "test-token" });
  assert.deepEqual(outcome, []);
  assert.deepEqual(requests, [
    { url: "https://github.com/ourostack/ouro-ui-core/releases/download/v1.16.0/dist-manifest.json", headers: { authorization: "Bearer test-token" } },
    { url: CORE_PARITY, headers: { accept: "application/vnd.github.raw+json", authorization: "Bearer test-token" } },
  ]);
});

test("a changed core file is reported as drift, and a file GitHub does not give stops the check with its address and status", async () => {
  const changed = await checkRelease({ parity: "{ }\n" });
  assert.equal(changed.outcome.length, 1);
  assert.match(changed.outcome[0], /^parity\.json at v1\.16\.0 is [0-9a-f]{64}, provenance\.json says /);
  assert.match((await checkRelease({ claims: "other" })).outcome[0], /^components\.claims\.json: core v1\.16\.0 says other/);
  for (const status of [403, 404, 429, 503]) {
    const { outcome, requests } = await checkRelease({ status });
    assert.equal(outcome.message, `${CORE_PARITY} answered ${status}.`);
    assert.equal(requests.length, 2, "no further request");
  }
  const manifest = await checkRelease({ manifestStatus: 503 });
  assert.match(manifest.outcome.message, /dist-manifest\.json answered 503\.$/);
  assert.equal(manifest.requests.length, 1);
});
