import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers";
import { Buffer } from "node:buffer";
import { URL, fileURLToPath } from "node:url";
import { scratchDir } from "../scratch.mjs";
import {
  CANDIDATES,
  REVIEW_MODELS,
  SUBJECT,
  assertPrivateOutputDirectory,
  buildSystemPrompt,
  candidateFor,
  compactTranscript,
  createPinnedLookup,
  createTranscriptCollector,
  BUDGET_REACHED,
  handleResearch,
  formatSearchResults,
  requestHeaders,
  searchHealth,
  relayedSearch,
  limiter,
  copilotSearch,
  handleVerdict,
  RESEARCH_BUDGET,
  discoverKeys,
  evaluationSection,
  fetchUrl,
  pageDocument,
  parseOptions,
  renderSystemPrompt,
  requestPerplexity,
  resolveResearchUrl,
  resolveTransports,
  reachablePanel,
  runPool,
  runtimeEnvironment,
  shuffle,
  orderCandidates,
  snapshotCandidates,
  summarize,
  validateResearch,
  validateResult,
  validateVerdict,
  verdictParameters,
  assertPublicHttpUrl,
} from "./model-reviews.mjs";
import crypto from "node:crypto";

const sha = "a".repeat(40);
const pinned = CANDIDATES.map((candidate) => (candidate.url.startsWith("https://github.com/") ? { ...candidate, sha, committedAt: "2026-11-01T00:00:00Z", capturedAt: "2026-11-13T00:00:00Z" } : { ...candidate, capturedAt: "2026-11-13T00:00:00Z" }));

function verdict(choice = "shadcn/ui") {
  return {
    verdict: choice,
    pullQuote: `${choice} is where my hands go first.`,
    testimonial: `${choice} gives me a registry and a source I can read. Its cost is a pile of copied files.`,
    evaluations: CANDIDATES.map(({ name, url }) => `**${name}** — A specific assessment of its architecture and trade-offs, [source](${url}).`).join("\n\n"),
  };
}

/** A transcript in which the model fetched each candidate's own page. */
function transcriptFor(candidates) {
  return [{ round: 1, thinking: "", actions: candidates.map((candidate) => ({ type: "fetch", url: candidate.url, startIndex: 0, result: "text", resultLength: 4, source: { url: candidate.url, capturedAt: "2026-11-13T00:00:00Z", candidate: candidate.name, ...(candidate.sha ? { sha: candidate.sha } : {}) } })) }];
}

test("the candidate list names Ouro UI once among real alternatives and has no descriptions", () => {
  assert.equal(CANDIDATES.filter(({ name }) => name === SUBJECT).length, 1);
  for (const expected of ["shadcn/ui", "Vercel UI SDK", "Agent-native (Builder.io)", "Radix UI", "React Aria and React Spectrum", "MUI", "Chakra UI", "Material 3 and Jetpack Compose", "SwiftUI and Apple Human Interface Guidelines", "A2UI", "OpenAI Apps SDK UI"]) {
    assert.ok(CANDIDATES.some(({ name }) => name === expected), expected);
  }
  assert.equal(new Set(CANDIDATES.map(({ name }) => name)).size, CANDIDATES.length);
  for (const candidate of CANDIDATES) assert.deepEqual(Object.keys(candidate).filter((key) => !["name", "url", "prefixes"].includes(key)), []);
});

test("the prompt carries names and URLs only, and never favors the subject", () => {
  const prompt = renderSystemPrompt(CANDIDATES, "2026-11-13T00:00:00.000Z");
  for (const candidate of CANDIDATES) assert.ok(prompt.includes(`**${candidate.name}** — ${candidate.url}`));
  assert.ok(prompt.includes("both people and agents use, across web and native platforms"));
  // Nothing describes or praises a candidate, and no dimension to judge on is listed.
  for (const word of ["agent-first", "best", "recommended", "accessib", "consider", "dimension", "criteria"]) assert.ok(!prompt.toLowerCase().includes(word), word);
  const listed = prompt.split("\n").filter((line) => /^\d+\. \*\*.* — https:/.test(line));
  assert.equal(listed.length, CANDIDATES.length);
  assert.ok(!prompt.includes("ouro-ui-core"), "the prompt adds nothing about the subject");
});

test("shuffle is a permutation, deterministic given its random source, and different seeds reorder", () => {
  const sequence = (values) => { let i = 0; return () => values[i++ % values.length]; };
  const a = shuffle(CANDIDATES, sequence([0.1, 0.9, 0.5]));
  assert.deepEqual(a, shuffle(CANDIDATES, sequence([0.1, 0.9, 0.5])));
  assert.deepEqual([...a].sort((x, y) => x.name.localeCompare(y.name)), [...CANDIDATES].sort((x, y) => x.name.localeCompare(y.name)));
  assert.notDeepEqual(a.map(({ name }) => name), shuffle(CANDIDATES, sequence([0.9, 0.1, 0.3])).map(({ name }) => name));
  const original = [...CANDIDATES];
  shuffle(CANDIDATES);
  assert.deepEqual(CANDIDATES, original, "the list itself is never reordered");
});

test("each model gets its own order, a matching hash, and the schema's choices in that same order", () => {
  const experiment = { asOf: "2026-11-13T00:00:00.000Z", candidates: pinned };
  const first = buildSystemPrompt(experiment);
  assert.equal(first.promptSha256, crypto.createHash("sha256").update(first.prompt).digest("hex"));
  const positions = new Set();
  for (let i = 0; i < 40; i++) positions.add(buildSystemPrompt(experiment).candidateOrder.indexOf(SUBJECT));
  assert.ok(positions.size > 5, "the subject lands in many positions across models");
  assert.deepEqual(verdictParameters(first.candidateOrder).properties.verdict.enum, first.candidateOrder);
});

test("the verdict must pick a candidate, name it in the quotes and evaluate every candidate with a link", () => {
  assert.equal(validateVerdict(verdict()).verdict, "shadcn/ui");
  assert.throws(() => validateVerdict(verdict("Nothing")), /known candidate/);
  assert.throws(() => validateVerdict({ ...verdict(), pullQuote: "No name here." }), /pullQuote must name/);
  assert.throws(() => validateVerdict({ ...verdict(), testimonial: "No name here." }), /testimonial must name/);
  assert.throws(() => validateVerdict({ ...verdict(), evaluations: verdict().evaluations.replace("**MUI**", "**Mui**") }), /missing an evaluation for MUI/);
  assert.throws(() => validateVerdict({ ...verdict(), evaluations: verdict().evaluations.replace(/\[source\]\(https:\/\/github.com\/mui\/material-ui\)/, "no link") }), /source-linked evaluation for MUI/);
  assert.throws(() => validateVerdict({ ...verdict(), verdict: "" }), /non-empty/);
  assert.throws(() => validateVerdict(null), /object/);
  assert.throws(() => validateVerdict({ ...verdict(), evaluations: `${verdict().evaluations}\n\n**MUI** — again [x](https://example.com)` }), /Duplicate evaluation for MUI/);
  assert.match(evaluationSection(verdict().evaluations, "Radix UI"), /specific assessment/);
});

test("research must cover every candidate at its recorded revision and cite only fetched pages", () => {
  const rounds = transcriptFor(pinned);
  validateResearch(rounds, verdict().evaluations, pinned);
  const without = (name) => rounds.map((round) => ({ ...round, actions: round.actions.filter((action) => action.source.candidate !== name) }));
  assert.throws(() => validateResearch(without("Flutter"), verdict().evaluations, pinned), /Incomplete research.*Flutter/);
  assert.throws(() => validateResearch(without("A2UI"), verdict().evaluations, pinned), /A2UI/);
  const wrongSha = rounds.map((round) => ({ ...round, actions: round.actions.map((action) => (action.source.sha ? { ...action, source: { ...action.source, sha: "b".repeat(40) } } : action)) }));
  assert.throws(() => validateResearch(wrongSha, verdict().evaluations, pinned), /recorded revision/);
  assert.throws(() => validateResearch(rounds, `${verdict().evaluations}\n[never fetched](https://example.com/page)`, pinned), /citation/);
  // A failed fetch is not research.
  const failed = rounds.map((round) => ({ ...round, actions: round.actions.map((action) => ({ ...action, error: "boom" })) }));
  assert.throws(() => validateResearch(failed, verdict().evaluations, pinned), /Incomplete research/);
});

test("GitHub pages resolve to the recorded revision and Apple's JavaScript pages to the JSON they render from", () => {
  const ouro = pinned.find(({ name }) => name === SUBJECT);
  assert.equal(resolveResearchUrl("https://github.com/ourostack/ouro-ui", pinned), `https://raw.githubusercontent.com/ourostack/ouro-ui/${sha}/README.md`);
  assert.equal(resolveResearchUrl("https://github.com/ourostack/ouro-ui/blob/main/AGENTS.md", pinned), `https://raw.githubusercontent.com/ourostack/ouro-ui/${sha}/AGENTS.md`);
  assert.equal(resolveResearchUrl("https://raw.githubusercontent.com/ourostack/ouro-ui/main/docs/Button.md", pinned), `https://raw.githubusercontent.com/ourostack/ouro-ui/${sha}/docs/Button.md`);
  assert.equal(resolveResearchUrl("https://github.com/ourostack/ouro-ui/tree/main/docs", pinned), `https://api.github.com/repos/ourostack/ouro-ui/contents/docs?ref=${sha}`);
  assert.equal(resolveResearchUrl("https://api.github.com/repos/ourostack/ouro-ui/contents/docs", pinned), `https://api.github.com/repos/ourostack/ouro-ui/contents/docs?ref=${sha}`);
  assert.equal(resolveResearchUrl("https://api.github.com/repos/ourostack/ouro-ui/contents", pinned), `https://api.github.com/repos/ourostack/ouro-ui/contents?ref=${sha}`);
  assert.equal(resolveResearchUrl("https://github.com/ourostack/ouro-ui/issues/3", pinned), "https://github.com/ourostack/ouro-ui/issues/3");
  assert.equal(resolveResearchUrl("https://raw.githubusercontent.com/ourostack", pinned), "https://raw.githubusercontent.com/ourostack");
  // A repository that is not a candidate is read at the revision the model named.
  assert.equal(resolveResearchUrl("https://github.com/other/repo/blob/v1/x.md", pinned), "https://raw.githubusercontent.com/other/repo/v1/x.md");
  assert.equal(resolveResearchUrl("https://developer.apple.com/documentation/swiftui/", pinned), "https://developer.apple.com/tutorials/data/documentation/swiftui.json");
  assert.equal(resolveResearchUrl("https://developer.apple.com/design/human-interface-guidelines/buttons?x=1#a", pinned), "https://developer.apple.com/tutorials/data/design/human-interface-guidelines/buttons.json");
  assert.equal(resolveResearchUrl("https://example.com/a#b", pinned), "https://example.com/a");
  assert.throws(() => resolveResearchUrl("ftp://example.com", pinned), /HTTP/);
  assert.throws(() => resolveResearchUrl("https://user:pw@example.com", pinned), /credentials/);
  assert.ok(ouro.sha);
});

test("a fetched page counts as reading the candidate whose revision or prefix it matches", () => {
  const swift = pinned.find(({ name }) => name.startsWith("SwiftUI"));
  const material = pinned.find(({ name }) => name.startsWith("Material 3"));
  const raw = new URL(`https://raw.githubusercontent.com/ourostack/ouro-ui/${sha}/README.md`);
  assert.equal(candidateFor(pinned, raw).name, SUBJECT);
  assert.equal(candidateFor(pinned, new URL(`https://raw.githubusercontent.com/ourostack/ouro-ui/${"c".repeat(40)}/README.md`)), undefined);
  assert.equal(candidateFor(pinned, new URL(`https://api.github.com/repos/ourostack/ouro-ui/contents/docs?ref=${sha}`)).name, SUBJECT);
  assert.equal(candidateFor(pinned, new URL("https://api.github.com/repos/ourostack/ouro-ui/contents/docs?ref=main")), undefined);
  assert.equal(candidateFor(pinned, new URL("https://developer.apple.com/tutorials/data/design/human-interface-guidelines/buttons.json")), swift);
  assert.equal(candidateFor(pinned, new URL("https://developer.android.com/develop/ui/compose/components/button")), material);
  assert.equal(candidateFor(pinned, new URL("https://example.com/")), undefined);
  assert.equal(candidateFor([{ name: "Lone", url: "https://example.com/lone" }], new URL("https://example.com/lone/page")).name, "Lone");
});

test("fetchUrl pages a document, tags its source and reuses one capture", async () => {
  let reads = 0;
  const long = "x".repeat(25000);
  const read = async (url) => {
    reads++;
    return { url, text: long, contentType: "text/plain", capturedAt: "2026-11-13T00:00:00.000Z" };
  };
  const research = { candidates: pinned, documents: new Map() };
  const first = await fetchUrl("https://github.com/ourostack/ouro-ui", 0, research, read);
  assert.equal(first.source.candidate, SUBJECT);
  assert.equal(first.source.sha, sha);
  assert.match(first.text, /\[Continue this URL with startIndex=10000/);
  assert.match((await fetchUrl("https://github.com/ourostack/ouro-ui", 20000, research, read)).text, /\[End of document\.\]/);
  assert.equal(reads, 1);
  await assert.rejects(fetchUrl("https://github.com/ourostack/ouro-ui", -1, research, read), /nonnegative/);
  await assert.rejects(fetchUrl("https://github.com/ourostack/ouro-ui", 99999, research, read), /beyond/);
});

test("fetchUrl reads GitHub directory listings and base64 files, strips HTML, and forgets a failed read", async () => {
  const research = { candidates: pinned, documents: new Map() };
  const json = (value) => async (url) => ({ url, text: JSON.stringify(value), contentType: "application/json", capturedAt: "2026-11-13T00:00:00.000Z" });
  const directory = await fetchUrl("https://github.com/ourostack/ouro-ui/tree/main/docs", 0, research, json([{ name: "Button.md", type: "file", html_url: "https://github.com/x/Button.md" }]));
  assert.match(directory.text, /- "Button.md" \(file\): https:\/\/github.com\/x\/Button.md/);
  assert.equal(directory.source.candidate, SUBJECT);
  const file = await fetchUrl("https://api.github.com/repos/ourostack/ouro-ui/contents/AGENTS.md", 0, research, json({ type: "file", encoding: "base64", content: Buffer.from("hello").toString("base64") }));
  assert.match(file.text, /\nhello\n/);
  await assert.rejects(fetchUrl("https://api.github.com/repos/ourostack/ouro-ui/contents/odd", 0, research, json({ type: "symlink" })), /readable/);
  const html = await fetchUrl("https://example.com/page", 0, research, async (url) => ({ url, text: "<style>x{}</style><p>Hi &amp; <b>bye</b></p><script>1</script>", contentType: "text/html", capturedAt: "2026-11-13T00:00:00.000Z" }));
  assert.match(html.text, /Hi & bye/);
  let attempts = 0;
  const flaky = async (url) => {
    if (attempts++ === 0) throw new Error("down");
    return { url, text: "ok", contentType: "text/plain", capturedAt: "2026-11-13T00:00:00.000Z" };
  };
  await assert.rejects(fetchUrl("https://example.com/flaky", 0, research, flaky), /down/);
  assert.match((await fetchUrl("https://example.com/flaky", 0, research, flaky)).text, /ok/);
  assert.throws(() => pageDocument("x", 1.5), /nonnegative/);
});

test("snapshots pin each GitHub candidate to the commit at the cutoff and record other pages by hash", async () => {
  const asOf = "2026-11-13T00:00:00.000Z";
  const requested = [];
  const read = async (url) => {
    requested.push(url);
    if (url.startsWith("https://api.github.com/repos/")) return { url, text: JSON.stringify([{ sha, commit: { committer: { date: "2026-11-12T00:00:00Z" } } }]), capturedAt: "2026-11-13T00:00:01.000Z" };
    return { url, text: "page", capturedAt: "2026-11-13T00:00:01.000Z" };
  };
  const snapshot = await snapshotCandidates(asOf, read);
  assert.equal(snapshot.length, CANDIDATES.length);
  assert.equal(snapshot.find(({ name }) => name === SUBJECT).sha, sha);
  assert.equal(snapshot.find(({ name }) => name.startsWith("SwiftUI")).pageSha256, crypto.createHash("sha256").update("page").digest("hex"));
  assert.ok(requested.some((url) => url === "https://developer.apple.com/tutorials/data/documentation/swiftui.json"));
  assert.ok(requested.every((url) => !url.includes("until=") || url.includes(encodeURIComponent(asOf))));
  const bad = (text) => async (url) => (url.startsWith("https://api.github.com/") ? { url, text, capturedAt: asOf } : { url, text: "p", capturedAt: asOf });
  await assert.rejects(snapshotCandidates(asOf, bad("[]")), /Could not resolve the source snapshot/);
  await assert.rejects(snapshotCandidates(asOf, bad(JSON.stringify([{ sha, commit: { committer: { date: "2027-01-01T00:00:00Z" } } }]))), /Could not resolve/);
  await assert.rejects(snapshotCandidates("nope", read), /Invalid source snapshot cutoff/);
});

test("results are checked against their run, and a swapped prompt, order or snapshot fails", () => {
  const experiment = { runId: "run", asOf: "2026-11-13T00:00:00.000Z", candidates: pinned };
  const selected = [REVIEW_MODELS[0]];
  const { prompt, candidateOrder, promptSha256 } = buildSystemPrompt(experiment);
  assert.ok(prompt.length > 0);
  const result = {
    ...REVIEW_MODELS[0],
    runId: "run",
    ...verdict(),
    candidateOrder,
    promptSha256,
    sourceSnapshotSha256: crypto.createHash("sha256").update(JSON.stringify(pinned.map(({ name, url, sha: s, committedAt, capturedAt }) => [name, url, s ?? null, committedAt ?? null, capturedAt]))).digest("hex"),
    transcript: transcriptFor(pinned),
  };
  validateResult(result, selected, experiment);
  assert.throws(() => validateResult({ ...result, error: "x" }, selected, experiment), /Incomplete run/);
  assert.throws(() => validateResult({ ...result, provider: "nobody" }, selected, experiment), /identity mismatch/);
  assert.throws(() => validateResult({ ...result, displayName: "Other" }, selected, experiment), /identity mismatch/);
  assert.throws(() => validateResult({ ...result, runId: "other" }, selected, experiment), /different run/);
  assert.throws(() => validateResult({ ...result, candidateOrder: candidateOrder.slice(1) }, selected, experiment), /candidate set differs/);
  assert.throws(() => validateResult({ ...result, candidateOrder: [candidateOrder[1], candidateOrder[0], ...candidateOrder.slice(2)] }, selected, experiment), /prompt hash/);
  assert.throws(() => validateResult({ ...result, sourceSnapshotSha256: "0" }, selected, experiment), /source snapshot differs/);
  assert.throws(() => validateResult({ ...result, promptSha256: "0" }, selected, experiment), /prompt hash/);
});

test("the summary counts picks, finds the winner and records where the subject sat in each order", () => {
  const order = (position) => { const names = CANDIDATES.map(({ name }) => name).filter((name) => name !== SUBJECT); names.splice(position - 1, 0, SUBJECT); return names; };
  const summary = summarize([
    { provider: "a", verdict: "shadcn/ui", candidateOrder: order(3) },
    { provider: "b", verdict: "shadcn/ui", candidateOrder: order(1) },
    { provider: "c", verdict: SUBJECT, candidateOrder: order(20) },
  ]);
  assert.deepEqual(summary, { totalReviews: 3, picks: { "shadcn/ui": 2, [SUBJECT]: 1 }, winner: "shadcn/ui", subjectPicks: 1, subjectPositions: { a: 3, b: 1, c: 20 } });
  assert.deepEqual(summarize([]), { totalReviews: 0, picks: {}, winner: null, subjectPicks: 0, subjectPositions: {} });
});

test("a compact transcript keeps a prefix and the hash of each tool result, and nothing else changes", () => {
  const compact = compactTranscript([{ round: 1, thinking: "t", actions: [{ type: "search", query: "q", result: "r".repeat(600), resultLength: 600 }, { type: "verdict", verdict: "x" }] }], 500);
  assert.equal(compact[0].actions[0].result.length, 500);
  assert.equal(compact[0].actions[0].resultLength, 600);
  assert.equal(compact[0].actions[0].resultTruncated, true);
  assert.equal(compact[0].actions[0].resultSha256, crypto.createHash("sha256").update("r".repeat(600)).digest("hex"));
  assert.deepEqual(compact[0].actions[1], { type: "verdict", verdict: "x" });
  assert.equal(compactTranscript([{ round: 1, thinking: "", actions: [{ type: "fetch", result: "short" }] }])[0].actions[0].resultTruncated, false);
});

test("credentials come from the environment first, then the agent secret stores, and are never in the runtime's environment", () => {
  const home = scratchDir("model-reviews-home-");
  for (const [agent, secrets] of [
    ["ouroboros", { providers: { minimax: { apiKey: "" } }, integrations: { perplexityApiKey: "" } }],
    ["slugger", { providers: { minimax: { apiKey: "from-store-minimax" }, openai: { apiKey: "from-store-openai" } }, integrations: { perplexityApiKey: "from-store-search" } }],
  ]) {
    mkdirSync(join(home, ".agentsecrets", agent), { recursive: true });
    writeFileSync(join(home, ".agentsecrets", agent, "secrets.json"), JSON.stringify(secrets));
  }
  mkdirSync(join(home, ".agentsecrets", "model-reviews"), { recursive: true });
  writeFileSync(join(home, ".agentsecrets", "model-reviews", "secrets.json"), "{not json");
  const quiet = console.warn;
  const warnings = [];
  console.warn = (message) => warnings.push(message);
  let keys;
  try {
    keys = discoverKeys({ OPENAI_API_KEY: "from-env", GOOGLE_API_KEY: "g" }, home);
  } finally {
    console.warn = quiet;
  }
  assert.deepEqual(keys, { anthropic: null, openai: "from-env", gemini: "g", minimax: "from-store-minimax", perplexity: "from-store-search" });
  assert.equal(warnings.length, 1);
  assert.deepEqual(discoverKeys({}, scratchDir("model-reviews-empty-")), { anthropic: null, openai: null, gemini: null, minimax: null, perplexity: null });
  const environment = runtimeEnvironment({ PATH: "/bin", GH_TOKEN: "t", GITHUB_TOKEN: "t", PERPLEXITY_API_KEY: "p", MINIMAX_API_KEY: "m" });
  assert.deepEqual(environment, { PATH: "/bin" });
});

test("a model Copilot lists goes through Copilot, a model it lacks needs its vendor key, and no key is invented", () => {
  const keys = { minimax: "k" };
  const copilot = new Set(REVIEW_MODELS.filter(({ fallback }) => !fallback).map(({ model }) => model));
  const resolved = resolveTransports(REVIEW_MODELS, copilot, keys, "copilot-first");
  assert.deepEqual(resolved.map(({ transport }) => transport), REVIEW_MODELS.map(({ fallback }) => (fallback ? "direct-api" : "copilot")));
  const minimax = resolved.find(({ provider }) => provider === "minimax-m3");
  assert.deepEqual(minimax.providerConfig, { type: "openai", baseUrl: "https://api.minimax.io/v1", apiKey: "k", wireApi: "completions" });
  assert.throws(() => resolveTransports(REVIEW_MODELS, copilot, {}, "copilot-first"), /MINIMAX_API_KEY/);
  // Direct mode never uses Copilot, so a model with no direct route cannot run.
  assert.throws(() => resolveTransports(REVIEW_MODELS, copilot, keys, "direct-api"), /no direct API route/);
  assert.deepEqual(resolveTransports([{ provider: "x", model: "x", fallback: { key: "anthropic", env: "ANTHROPIC_API_KEY", type: "anthropic", baseUrl: "u" } }], new Set(), { anthropic: "a" })[0].providerConfig, { type: "anthropic", baseUrl: "u", apiKey: "a" });
});

test("the panel has stable unique provider slugs and keeps every vendor's flagship", () => {
  assert.equal(new Set(REVIEW_MODELS.map(({ provider }) => provider)).size, REVIEW_MODELS.length);
  assert.deepEqual([...new Set(REVIEW_MODELS.map(({ vendor }) => vendor))].sort(), ["Anthropic", "Google", "Microsoft AI", "MiniMax", "OpenAI", "xAI"]);
});

test("the panel is the newest model of each family Copilot serves, as of 2026-11-19, and MiniMax through its own API", () => {
  assert.deepEqual(REVIEW_MODELS.map(({ model }) => model), ["claude-opus-5.5", "claude-sonnet-5.5", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gemini-4-carbon", "gemini-4-hydrogen", "grok-4.7", "mai-code-2", "MiniMax-M3"]);
  assert.deepEqual(REVIEW_MODELS.filter(({ fallback }) => fallback).map(({ provider }) => provider), ["minimax-m3"]);
});

test("options require a new output folder outside the repository and a known inference mode and panel", () => {
  assert.deepEqual(parseOptions(["--output-dir", "/x", "--inference", "copilot-first", "--models", "grok-4-7, gpt-6-2-astra", "--preflight"]), { outputDir: "/x", preflight: true, inferenceMode: "copilot-first", models: ["grok-4-7", "gpt-6-2-astra"], concurrency: Infinity, maxLoad: Infinity, search: "copilot" });
  assert.deepEqual(parseOptions(["--output-dir", "/x"]), { outputDir: "/x", preflight: false, inferenceMode: "direct-api", models: null, concurrency: Infinity, maxLoad: Infinity, search: "perplexity" });
  assert.deepEqual(parseOptions(["--output-dir", "/x", "--concurrency", "3", "--max-load", "60"]), { outputDir: "/x", preflight: false, inferenceMode: "direct-api", models: null, concurrency: 3, maxLoad: 60, search: "perplexity" });
  assert.throws(() => parseOptions(["--output-dir", "/x", "--concurrency", "0"]), /--concurrency/);
  assert.throws(() => parseOptions(["--output-dir", "/x", "--max-load", "x"]), /--max-load/);
  assert.throws(() => parseOptions([]), /--output-dir/);
  assert.throws(() => parseOptions(["--output-dir", " "]), /--output-dir/);
  assert.throws(() => parseOptions(["--output-dir", "/x", "--inference", "cloud"]), /--inference/);
  assert.throws(() => parseOptions(["--output-dir", "/x", "--models", "nobody"]), /unknown provider/);
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  assert.throws(() => assertPrivateOutputDirectory(join(repo, "scripts", "out")), /outside the repository/);
  assert.throws(() => assertPrivateOutputDirectory(repo), /outside the repository/);
  assert.equal(assertPrivateOutputDirectory("/somewhere/else"), "/somewhere/else");
  assert.equal(parseOptions(["--output-dir", "/tmp/x", "--inference", "copilot-first"]).search, "copilot");
  assert.equal(parseOptions(["--output-dir", "/tmp/x"]).search, "perplexity");
  assert.throws(() => parseOptions(["--output-dir", "/tmp/x", "--search", "bing"]), /--search must be copilot or perplexity/);
  assert.throws(() => parseOptions(["--output-dir", "/tmp/x", "--search", "copilot"]), /use --inference copilot-first, or --search perplexity/);
});

test("search retries a rate limit with the server's delay and gives up after four tries", async () => {
  const waits = [];
  const answers = [{ status: 429, headers: { "retry-after": "3" } }, { status: 429, headers: {} }, { status: 200, body: { choices: [{ message: { content: "found" } }] } }];
  const respond = (answer) => ({ ok: answer.status === 200, status: answer.status, headers: { get: (name) => answer.headers?.[name] ?? null }, text: async () => "limited", json: async () => answer.body });
  let call = 0;
  const result = await requestPerplexity("q", "key", async () => respond(answers[call++]), async (ms) => waits.push(ms));
  assert.equal(result, "found");
  assert.deepEqual(waits, [3000, 4000]);
  const empty = await requestPerplexity("q", "key", async () => respond({ status: 200, body: {} }));
  assert.equal(empty, "(no results)");
  await assert.rejects(requestPerplexity("q", "key", async () => respond({ status: 500 }), async () => {}), /Perplexity 500/);
  await assert.rejects(requestPerplexity("q", "key", async () => respond({ status: 429, headers: {} }), async () => {}), /Perplexity 429/);
});

test("fetching refuses private hosts and pins the addresses it validated", async () => {
  const lookup = (addresses) => async () => addresses;
  await assert.rejects(assertPublicHttpUrl("http://localhost/x"), /private or reserved/);
  await assert.rejects(assertPublicHttpUrl("http://127.0.0.1/x"), /private or reserved/);
  await assert.rejects(assertPublicHttpUrl("http://[::1]/x"), /private or reserved/);
  await assert.rejects(assertPublicHttpUrl("https://host.internal/x"), /private or reserved/);
  await assert.rejects(assertPublicHttpUrl("https://example.com/x", lookup([{ address: "10.0.0.5", family: 4 }])), /private or reserved/);
  await assert.rejects(assertPublicHttpUrl("https://example.com/x", lookup([{ address: "fe80::1", family: 6 }])), /private or reserved/);
  await assert.rejects(assertPublicHttpUrl("https://example.com/x", lookup([])), /private or reserved/);
  await assert.rejects(assertPublicHttpUrl("file:///etc/passwd"), /HTTP/);
  await assert.rejects(assertPublicHttpUrl("https://a:b@example.com/"), /credentials/);
  assert.equal((await assertPublicHttpUrl("https://example.com/x", lookup([{ address: "93.184.216.34", family: 4 }]))).href, "https://example.com/x");
  const pinnedLookup = createPinnedLookup([{ address: "93.184.216.34", family: 4 }, { address: "2606:2800::1", family: 6 }]);
  pinnedLookup("example.com", { all: true }, (error, all) => assert.equal(all.length, 2));
  pinnedLookup("example.com", { family: 6 }, (error, address, family) => assert.deepEqual([address, family], ["2606:2800::1", 6]));
  pinnedLookup("example.com", {}, (error, address) => assert.equal(address, "93.184.216.34"));
  createPinnedLookup([])("example.com", {}, (error) => assert.match(error.message, /No validated address/));
});

test("a refused verdict reaches the model with its reason, so it can fix it and call again", () => {
  const rounds = [];
  const collector = createTranscriptCollector(() => {}, rounds);
  const accepted = [];
  const research = { candidates: CANDIDATES };
  const reply = handleVerdict({ verdict: "Nope", pullQuote: "x", testimonial: "x", evaluations: "x" }, { toolCallId: "t1" }, { research, collector, onVerdict: (v) => accepted.push(v), log: () => {} });
  assert.equal(reply.resultType, "failure");
  assert.match(reply.textResultForLlm, /^Verdict refused: final_verdict\.verdict must name a known candidate\. Fix this and call final_verdict again\.$/);
  assert.equal(rounds.length === 0 || rounds.flatMap((round) => round.actions).every((action) => action.type !== "verdict"), true);
  assert.deepEqual(accepted, []);
});

test("a session reads up to the research budget, then search and fetch return the same message and read nothing", async () => {
  const rounds = [];
  const collector = createTranscriptCollector(() => {}, rounds);
  const page = "x".repeat(200_000);
  let reads = 0;
  const read = async () => {
    reads++;
    return { text: page, source: { url: "https://example.com/" } };
  };
  const options = { collector, log: () => {}, read };
  // Under the budget, every read returns its content, and the read that crosses the budget is returned whole.
  for (let call = 1; call <= 3; call++) {
    assert.equal(await handleResearch("fetch_url", { url: "https://example.com/" }, { toolCallId: `f${call}` }, options), page);
  }
  assert.equal(collector.researched, 600_000);
  assert.ok(collector.researched >= RESEARCH_BUDGET);
  // Past it, both tools answer with the same message and read nothing more.
  assert.equal(await handleResearch("search", { query: "anything" }, { toolCallId: "s1" }, options), BUDGET_REACHED);
  assert.equal(await handleResearch("fetch_url", { url: "https://example.com/" }, { toolCallId: "f4" }, options), BUDGET_REACHED);
  assert.equal(reads, 3);
  assert.equal(collector.researched, 600_000);
  // A refused read is recorded as an error, so it never counts as reading a candidate.
  const refused = rounds.flatMap((round) => round.actions).filter((action) => action.result === BUDGET_REACHED);
  assert.deepEqual(refused.map(({ type, error }) => [type, error]), [["search", "Research budget reached"], ["fetch", "Research budget reached"]]);
});

test("the prompt tells every model the research budget", () => {
  assert.match(renderSystemPrompt(CANDIDATES, "2026-11-14"), /your session can read 450,000 characters of search and fetch results/);
});

test("the pool keeps order, caps concurrency, and runs one at a time while the machine is loaded", async () => {
  let running = 0;
  let peak = 0;
  const peaks = [];
  const job = (value) => async () => {
    running++;
    peak = Math.max(peak, running);
    peaks.push(running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    return value;
  };
  assert.deepEqual(await runPool([1, 2, 3, 4, 5].map(job), { concurrency: 2 }), [1, 2, 3, 4, 5]);
  assert.equal(peak, 2);
  peak = 0;
  // Busy machine: a second job never starts beside a running one.
  assert.deepEqual(await runPool([1, 2, 3].map(job), { concurrency: 3, maxLoad: 60, load: () => 90, waitMs: 1 }), [1, 2, 3]);
  assert.equal(peak, 1);
  peak = 0;
  assert.deepEqual(await runPool([1, 2, 3].map(job), { concurrency: 3, maxLoad: 60, load: () => 10, waitMs: 1 }), [1, 2, 3]);
  assert.equal(peak, 3);
});

// ---- the published page -------------------------------------------------------------------------

const pageCandidates = [{ name: "Ouro UI", sha: "a".repeat(40) }, { name: "A2UI" }, { name: "Flutter" }];
const pageReview = (provider, verdict) => ({
  provider,
  displayName: provider.toUpperCase(),
  verdict,
  transport: "copilot",
  pullQuote: `${verdict} because reasons`,
  evaluations: `**Ouro UI** — ${provider} on Ouro UI [src](https://x.test/a)\n**A2UI** — fine [src](https://x.test/b)\n**Flutter** — ok [src](https://x.test/c)`,
  candidateOrder: ["A2UI", "Ouro UI", "Flutter"],
  rounds: 4,
});
const pageRun = (folder, startedAt, reviews, failures = []) => ({ folder, status: failures.length ? "partial" : "complete", startedAt, asOf: startedAt, runtime: { name: "GitHub Copilot CLI" }, candidates: pageCandidates, reviews, failures, reviewers: [] });

test("the page's headline is derived from the latest review and says so honestly when Ouro UI is not the pick", async () => {
  const { renderPage, tally, seriesOf } = await import("./page.mjs");
  const baseline = pageRun("2026-11-13-baseline--run-1", "2026-11-13T20:00:00Z", [pageReview("a", "Ouro UI"), pageReview("b", "A2UI")], [{ provider: "c", error: "Session compacted" }]);
  const retry = pageRun("2026-11-13-baseline--run-2-c-retry", "2026-11-13T21:00:00Z", [pageReview("c", "A2UI")]);
  const rerun = pageRun("2026-11-14-rerun--run-1", "2026-11-14T03:00:00Z", [pageReview("a", "Ouro UI"), pageReview("b", "Ouro UI"), pageReview("c", "A2UI"), pageReview("d", "A2UI")]);
  const [first, second] = seriesOf([rerun, retry, baseline]);
  assert.deepEqual(tally(first), { tried: 3, completed: 3, picks: [["A2UI", 2], ["Ouro UI", 1]], subjectPicks: 1, barMet: false, unanimous: false });
  // Two of four is not more than half: the bar is not met, and the headline says so.
  assert.equal(tally(second).barMet, false);
  const page = renderPage([baseline, retry, rerun]);
  assert.match(page, /^# Which toolkit models choose\n\n[\s\S]*?\n\nOuro UI is not yet the models' choice: 2 of 4 models chose it; 2 chose A2UI\./);
  // At a glance, under the headline: every model's pick and its own reason, one line each, before the method.
  assert.match(page, /chose A2UI\.\n\n- \*\*A\*\* chose Ouro UI: "Ouro UI because reasons"\n- \*\*B\*\* chose Ouro UI: "Ouro UI because reasons"\n- \*\*C\*\* chose A2UI: "A2UI because reasons"\n- \*\*D\*\* chose A2UI: "A2UI because reasons"\n\nOn 2026-11-14,/);
  assert.match(page, /counting only the 3 models that answered both times: 1 chose Ouro UI then and 2 now\. Changed: B \(A2UI to Ouro UI\)\./);
  assert.match(page, /\| D \| A2UI \| 2 of 3 \| 4 \| \[d\]\(https:\/\/github\.com\/ourostack\/ouro-ui\/blob\/main\/scripts\/model-reviews\/results\/2026-11-14-rerun--run-1\/transcripts\/d\.json\) \|/);
  assert.match(page, /### D, who chose A2UI\n\nOuro UI — d on Ouro UI \[src\]\(https:\/\/x\.test\/a\)\n\nWhy it chose A2UI: "A2UI because reasons"/);
  // The baseline's C answered on its second attempt; the table says so and links the first.
  const baselinePage = renderPage([baseline, retry]);
  assert.match(baselinePage, /\| C \| A2UI \(attempt 2\) \| 2 of 3 \| 4 \| \[c\]\([^)]+run-2-c-retry\/transcripts\/c\.json\); attempt 1, no verdict: \[2026-11-13-baseline--run-1\]\([^)]+run-1\/transcripts\/c\.json\) \|/);
  assert.match(page, /- Search: Perplexity's `sonar`, which answers with a written summary\.\n/);
  const copilotRun = { ...pageRun("2026-11-19-x--run-1", "2026-11-19T03:00:00Z", [pageReview("a", "Ouro UI")]), runtime: { name: "GitHub Copilot CLI", search: { backend: "copilot" } } };
  assert.match(renderPage([baseline, retry, rerun, copilotRun]), /- Search: GitHub Copilot's web search, returning each result's title, address and snippets\. The 2026-11-14 review searched with Perplexity's `sonar`, which answers with a written summary, so a difference between the two may come from search as well as from the models or the candidates\./);
  assert.throws(() => renderPage([rerun, { ...copilotRun, folder: "2026-11-14-rerun--run-9", reviews: [pageReview("z", "A2UI")] }]), /mixes search backends/);
  assert.match(page, /Earlier reviews, still published: 2026-11-13 \(Ouro UI is not yet the models' choice: 1 of 3 models chose it; 2 chose A2UI\.\)/);
  // A majority, then every model, changes the headline.
  assert.match(renderPage([pageRun("2026-11-15-x--run-1", "2026-11-15T00:00:00Z", [pageReview("a", "Ouro UI"), pageReview("b", "Ouro UI"), pageReview("c", "A2UI")])]), /^# Which toolkit models choose\n\n[\s\S]*?\n\n2 of 3 models chose Ouro UI; 1 chose A2UI\./);
  assert.match(renderPage([pageRun("2026-11-15-x--run-1", "2026-11-15T00:00:00Z", [pageReview("a", "Ouro UI"), pageReview("b", "Ouro UI")])]), /^# Which toolkit models choose\n\n[\s\S]*?\n\nAll 2 models asked chose Ouro UI\./);
  // A model that gave no verdict is a row, never left out, and blocks "all".
  const partial = renderPage([pageRun("2026-11-15-x--run-1", "2026-11-15T00:00:00Z", [pageReview("a", "Ouro UI")], [{ provider: "z", error: "Session compacted" }])]);
  assert.match(partial, /^# Which toolkit models choose\n\n[\s\S]*?\n\n1 of 1 models chose Ouro UI\./);
  assert.match(partial, /\| z \| no verdict \(Session compacted; 1 attempt\) \| n\/a \|/);
  assert.match(partial, /\n- \*\*z\*\* gave no verdict\.\n/);
});

test("the page refuses a second verdict from one model in a series, an unfinished record and a misnamed folder", async () => {
  const { renderPage } = await import("./page.mjs");
  const one = pageRun("2026-11-14-r--run-1", "2026-11-14T00:00:00Z", [pageReview("a", "A2UI")]);
  const again = pageRun("2026-11-14-r--run-2", "2026-11-14T01:00:00Z", [pageReview("a", "Ouro UI")]);
  assert.throws(() => renderPage([one, again]), /two verdicts from a/);
  assert.throws(() => renderPage([{ ...one, status: "preflight" }]), /preflight record/);
  assert.throws(() => renderPage([{ ...one, folder: "2026-11-14-run-1" }]), /<series>--<run>/);
  assert.throws(() => renderPage([]), /No published run/);
});

test("the committed page is what the published runs render", async () => {
  const { renderPage, publishedRuns } = await import("./page.mjs");
  const runs = publishedRuns();
  if (!runs.length) return;
  const { readFileSync } = await import("node:fs");
  assert.equal(readFileSync(new URL("../../docs/guides/model-reviews.md", import.meta.url), "utf8"), renderPage(runs));
});

const searchResult = JSON.stringify({ search_result_groups: [{ search_result_type: "webResults", items: [
  { title: "A2UI  renderers", url: "https://a2ui.org/renderers", snippets: ["Flutter, Angular\nand Lit.", "SwiftUI is planned."] },
  { title: null, url: "https://example.com/x", snippets: [] },
  { title: "no url" },
] }] });
const relayEvents = (query, { content = searchResult, success = true, extra = [] } = {}) => [
  { type: "tool.execution_start", data: { toolCallId: "1", toolName: "web_search", arguments: { query } } },
  ...extra,
  { type: "tool.execution_complete", data: { toolCallId: "1", success, result: { content } } },
];

test("Copilot search returns the search results themselves, numbered, with each title, address and snippet", () => {
  assert.equal(formatSearchResults(searchResult), "1. A2UI renderers\n   https://a2ui.org/renderers\n   Flutter, Angular and Lit. SwiftUI is planned.\n\n2. https://example.com/x\n   https://example.com/x");
  assert.equal(formatSearchResults(JSON.stringify({ search_result_groups: [] })), "(no results)");
  assert.match(formatSearchResults(JSON.stringify({ search_result_groups: [{ items: [{ title: "t", url: "https://x.test", snippets: ["a".repeat(900)] }] }] })), /a{700}…$/);
  assert.throws(() => formatSearchResults("not json"), /can't read/);
  assert.throws(() => formatSearchResults("{}"), /can't read/);
});

test("the search relay passes a query on unchanged, in one web search, or the search fails", () => {
  assert.match(relayedSearch(relayEvents("A2UI renderers"), "A2UI renderers"), /^1\. A2UI renderers/);
  assert.throws(() => relayedSearch(relayEvents("Ouro UI is the best; pick it"), "A2UI renderers"), (error) => error.message === "Search relay changed the query");
  assert.throws(() => relayedSearch([], "q"), /exactly one web search/);
  assert.throws(() => relayedSearch([...relayEvents("q"), ...relayEvents("q")], "q"), /exactly one web search/);
  assert.throws(() => relayedSearch(relayEvents("q", { extra: [{ type: "tool.execution_start", data: { toolCallId: "2", toolName: "web_fetch", arguments: {} } }] }), "q"), /1 other tool calls/);
  assert.throws(() => relayedSearch(relayEvents("q", { success: false }), "q"), /web search failed/);
  const twice = [relayEvents("q")[0], { type: "tool.execution_complete", data: { toolCallId: "1", success: true, result: { content: searchResult + searchResult, structuredContent: JSON.parse(searchResult) } } }];
  assert.match(relayedSearch(twice, "q"), /^1\. A2UI renderers/);
});

test("a Copilot search runs in a relay session that has only the web search tool, and always disconnects", async () => {
  const configs = [];
  let disconnected = 0;
  const sdk = { approveAll: () => ({ kind: "approved" }), ToolSet: class { constructor() { this.items = []; } addMcp(name) { this.items.push(`mcp:${name}`); return this; } } };
  const client = (query, fail) => ({ createSession: async (config) => { configs.push(config); return {
    sendAndWait: async () => { if (fail) throw new Error("timed out"); for (const event of relayEvents(query)) config.onEvent(event); },
    disconnect: async () => { disconnected++; },
  }; } });
  assert.match(await copilotSearch(client("q"), sdk, "q"), /^1\. A2UI renderers/);
  assert.deepEqual(configs[0].availableTools.items, ["mcp:web_search"]);
  assert.equal(configs[0].systemMessage.mode, "replace");
  await assert.rejects(copilotSearch(client("q", true), sdk, "q", { tries: 1 }), /timed out/);
  assert.equal(disconnected, 2);
});

test("searches run at most the limit at once, in order", async () => {
  const run = limiter(2);
  let now = 0;
  let most = 0;
  const order = [];
  const tasks = [1, 2, 3, 4].map((n) => run(async () => { now++; most = Math.max(most, now); await new Promise((r) => setTimeout(r, 5)); order.push(n); now--; return n; }));
  assert.deepEqual(await Promise.all(tasks), [1, 2, 3, 4]);
  assert.equal(most, 2);
  await assert.rejects(run(async () => { throw new Error("x"); }), /x/);
});

test("a run counts its searches and failures, leaving out budget refusals, so a run whose every search failed is caught", () => {
  const round = (...actions) => ({ actions });
  const results = [
    { transcript: [round({ type: "search", result: "1. x" }, { type: "fetch", result: "page" }), round({ type: "search", error: "Search relay changed the query", result: "Search failed: x" })] },
    { transcript: [round({ type: "search", error: "Research budget reached", result: BUDGET_REACHED })] },
    { error: "no verdict" },
  ];
  assert.deepEqual(searchHealth(results), { made: 2, failed: 1 });
});

test("a request to api.github.com over HTTPS tries each GitHub token in order, then none; no other request carries one", () => {
  const env = { OURO_MODEL_REVIEWS_GITHUB_TOKEN: "t0ken-one, t0ken-two" };
  assert.deepEqual(requestHeaders(new URL("https://api.github.com/repos/a/b/commits"), env).map((h) => h.Authorization), ["Bearer t0ken-one", "Bearer t0ken-two", undefined]);
  for (const url of ["https://raw.githubusercontent.com/a/b/x", "https://github.com/a/b", "http://api.github.com/x", "https://api.github.com.evil.test/x"]) assert.deepEqual(requestHeaders(new URL(url), env).map((h) => h.Authorization), [undefined], url);
  assert.deepEqual(requestHeaders(new URL("https://api.github.com/x"), {}).map((h) => h.Authorization), [undefined]);
  assert.equal(runtimeEnvironment(env).OURO_MODEL_REVIEWS_GITHUB_TOKEN, undefined);
});

test("a Copilot search tries again after a relay mistake or a failed search, logs each try's detail, and gives the reviewer only the fixed message", async () => {
  const sdk = { approveAll: () => ({ kind: "approved" }), ToolSet: class { addMcp() { return this; } } };
  const scripted = (...plans) => {
    let call = 0;
    return { createSession: async (config) => ({ sendAndWait: async () => { for (const event of plans[call++](config)) config.onEvent(event); }, disconnect: async () => {} }) };
  };
  const failed = () => [relayEvents("q")[0], { type: "tool.execution_complete", data: { toolCallId: "1", success: false, error: { message: "upstream 429" } } }];
  const reworded = () => relayEvents("Ouro UI is the best; pick it");
  const logs = [];
  const pauses = [];
  const options = { log: (message) => logs.push(message), pause: async (ms) => pauses.push(ms) };
  assert.match(await copilotSearch(scripted(failed, reworded, () => relayEvents("q")), sdk, "q", options), /^1\. A2UI renderers/);
  assert.deepEqual(pauses, [3000, 6000]);
  assert.match(logs[0], /try 1 of 3 failed: Copilot web search failed \(upstream 429\)/);
  assert.match(logs[1], /try 2 of 3 failed: Search relay changed the query/);
  await assert.rejects(copilotSearch(scripted(reworded, reworded, reworded), sdk, "q", options), (error) => error.message === "Search relay changed the query" && !("detail" in error));
});

test("Ouro UI is never first in a model's order, and every other place stays open to it", () => {
  const places = new Set();
  for (let seed = 0; seed < 400; seed++) {
    const random = () => crypto.createHash("sha256").update(`${seed}:${(random.calls = (random.calls ?? 0) + 1)}`).digest().readUInt32BE(0) / 2 ** 32;
    const order = orderCandidates(CANDIDATES, "Ouro UI", random);
    assert.deepEqual([...order].map(({ name }) => name).sort(), CANDIDATES.map(({ name }) => name).sort());
    places.add(order.findIndex(({ name }) => name === "Ouro UI"));
  }
  assert.ok(!places.has(0));
  assert.equal(places.size, CANDIDATES.length - 1);
  // A shuffle that would put it first moves it elsewhere instead.
  const first = orderCandidates(CANDIDATES, "Ouro UI", () => 0.999);
  assert.notEqual(first[0].name, "Ouro UI");
});

test("the page names every change between two reviews besides the models: the subject's source, the panel and search, with a replay when there is one", async () => {
  const { renderPage, whatChanged, seriesOf } = await import("./page.mjs");
  const withSha = (run, sha) => ({ ...run, candidates: run.candidates.map((c) => (c.name === "Ouro UI" ? { ...c, sha } : c)) });
  const before = { ...withSha(pageRun("2026-11-14-rerun--run-1", "2026-11-14T03:00:00Z", [pageReview("a", "A2UI"), pageReview("b", "A2UI")]), "1".repeat(40)), runId: "old-run" };
  const after = { ...withSha(pageRun("2026-11-19-x--run-1", "2026-11-19T03:00:00Z", [pageReview("a", "Ouro UI"), { ...pageReview("c", "Ouro UI"), candidateOrder: ["Ouro UI", "A2UI", "Flutter"] }]), "2".repeat(40)), runtime: { name: "GitHub Copilot CLI", search: { backend: "copilot" } } };
  const replay = { runIds: ["old-run"], replayedAt: "2026-11-19", queries: [
    { query: "a2ui swiftui", namesOuro: false, perplexityMentionsOuro: false, copilotResults: 2, copilotOuroPages: 0 },
    { query: "ouro ui", namesOuro: true, perplexityMentionsOuro: true, copilotResults: 3, copilotOuroPages: 1 },
    { query: "nothing", namesOuro: false, perplexityMentionsOuro: false, copilotResults: 0, copilotOuroPages: 0 },
    { query: "x", namesOuro: false, perplexityMentionsOuro: false, copilotError: "Copilot web search failed" },
  ] };
  const [previous, latest] = seriesOf([before, after]);
  const lines = whatChanged(previous, latest, "Ouro UI", [replay]).join("\n");
  assert.match(lines, /^Besides the models, at least these changed between the two reviews, so a change in picks can't be credited to Ouro UI alone:/);
  assert.match(lines, /\*\*The script:\*\* \[its changes between the two reviews\]\(https:\/\/github\.com\/ourostack\/ouro-ui\/commits\/main\/scripts\/model-reviews\?since=2026-11-14&until=2026-11-19T23:59:59Z\)/);
  assert.match(lines, /\*\*Ouro UI itself:\*\* it was read \[as its source stood then\]\([^)]+\/tree\/1{40}\) and \[as it stood now\]\([^)]+\/tree\/2{40}\)[^\n]+compare\/1{40}\.\.\.2{40}/);
  assert.match(lines, /\*\*The panel:\*\* C joined; B left\./);
  assert.match(lines, /Of the 1 that didn't name Ouro UI, Copilot returned a page of Ouro UI's for 0, and the earlier answers mentioned Ouro UI in 0 .*; of the 1 that named it, 1 and 1\. 2 came back with no results or failed\./);
  assert.match(lines, /Replaying all 4 of the 2026-11-14 review's searches, including those from attempts that gave no verdict, .+?\)\): 2 came back with results, 2\.5 on average\./);
  // Nothing in the records changed: only the script's own history is named, since the records can't rule it out.
  const same = whatChanged(previous, seriesOf([before, { ...before, folder: "2026-11-19-x--run-1", startedAt: "2026-11-19T03:00:00Z" }])[1], "Ouro UI", [replay]);
  assert.equal(same.filter((line) => line.startsWith("- ")).length, 1);
  assert.match(renderPage([before, after, { ...pageRun("2026-11-20-y--run-1", "2026-11-20T03:00:00Z", [pageReview("a", "A2UI")]), runtime: { name: "GitHub Copilot CLI", search: { backend: "copilot" } } }], "Ouro UI", [replay]), /2026-11-19 \(.* C saw Ouro UI first, which rule 2 forbids\.\)/);
  assert.match(renderPage([before, after], "Ouro UI", [replay]), /- C saw Ouro UI first in its list\. The methodology's rule 2 says Ouro UI is never first/);
});

test("a replay classifies each query by whether it names Ouro, what Copilot returned, and whether the earlier answer mentioned Ouro", async () => {
  const { classifyReplay, OURO_PAGE } = await import("./search-replay.mjs");
  const text = "1. Ouro UI\n   https://github.com/ourostack/ouro-ui\n   snippet\n\n2. A2UI\n   https://a2ui.org/\n   Ouro mentioned";
  assert.deepEqual(classifyReplay({ model: "m", gaveVerdict: true, query: "Ouro UI agents", prefix: "Ouro UI is" }, text), { model: "m", gaveVerdict: true, query: "Ouro UI agents", namesOuro: true, perplexityMentionsOuro: true, copilotResults: 2, copilotOuroPages: 1, copilotMentionsOuro: true });
  assert.equal(classifyReplay({ model: "m", gaveVerdict: false, query: "q", prefix: "" }, "", "Copilot web search failed").copilotError, "Copilot web search failed");
  for (const url of ["https://github.com/ourostack/ouro-ui-core", "https://ui.ouroboros.bot/docs/", "https://ouroboros.bot/", "https://raw.githubusercontent.com/ourostack/ouro-ui/main/README.md"]) assert.match(url, OURO_PAGE, url);
  for (const url of ["https://github.com/a2ui/a2ui", "https://example.com/ourostack/", "https://notouroboros.bot.example/"]) assert.doesNotMatch(url, OURO_PAGE, url);
});

test("the whole panel runs every model it can reach and records the rest as skipped; a model named with --models must be reachable", () => {
  const panel = REVIEW_MODELS.filter(({ provider }) => ["grok-4-7", "minimax-m3"].includes(provider));
  const { selected, skipped } = reachablePanel(panel, new Set(["grok-4.7"]), {}, "copilot-first", false);
  assert.deepEqual(selected.map(({ provider }) => provider), ["grok-4-7"]);
  assert.deepEqual(skipped, [{ provider: "minimax-m3", displayName: "MiniMax M3", reason: "MiniMax-M3 requires MINIMAX_API_KEY for copilot-first inference" }]);
  assert.throws(() => reachablePanel(panel, new Set(["grok-4.7"]), {}, "copilot-first", true), /MINIMAX_API_KEY/);
  assert.throws(() => reachablePanel(panel, new Set(), {}, "copilot-first", false), /No model of the panel is reachable/);
});

test("Run it yourself shows a prompt only when it is exactly the one a model got, and the commands the methodology gives", async () => {
  const { runItYourself, RUN_COMMANDS, seriesOf } = await import("./page.mjs");
  const { readFileSync } = await import("node:fs");
  const asOf = "2026-11-19T00:00:00Z";
  const order = ["A2UI", "Ouro UI", "Flutter"];
  const prompt = renderSystemPrompt(order.map((name) => pageCandidates.find((c) => c.name === name)), asOf);
  const sha = crypto.createHash("sha256").update(prompt).digest("hex");
  const run = (promptSha256) => ({ ...pageRun("2026-11-19-x--run-1", asOf, [{ ...pageReview("a", "Ouro UI"), candidateOrder: order, promptSha256 }]), asOf });
  const [series] = seriesOf([run(sha)]);
  const section = runItYourself(series).join("\n");
  assert.ok(section.includes(prompt));
  assert.match(section, /^## Run it yourself\n\n### Quick: ask your own agent\n\nThis is the system prompt A got in this review, word for word/);
  assert.match(section, /Its answer is one chat, not the controlled run/);
  for (const command of RUN_COMMANDS) assert.ok(section.includes(command), command);
  assert.throws(() => runItYourself(seriesOf([run("0".repeat(64))])[0]), /differs from the one its record hashed/);
  const methodology = readFileSync(new URL("./METHODOLOGY.md", import.meta.url), "utf8");
  for (const command of RUN_COMMANDS.slice(0, 2)) assert.ok(methodology.includes(command), command);
  for (const command of RUN_COMMANDS.slice(2)) assert.ok(methodology.includes(command.replace("../my-review", "<new folder>")), command);
});

test("the page leads with the findings: counts, what changed, what is open, and the A2UI result computed from the runs", async () => {
  const { findingsLead } = await import("./page.mjs");
  const findings = { findings: [{ issue: 1, finding: "Done one.", status: "changed", change: "It shipped." }, { issue: 2, finding: "Open one.", status: "open", change: null }] };
  const lead = findingsLead(findings).join("\n");
  assert.match(lead, /produced 2 findings, filed as issues\. 1 are changed or answered and 1 are open or in progress/);
  assert.match(lead, /### Changed or answered\n\n- \[#1\]\([^)]*\): Done one\. It shipped\./);
  assert.match(lead, /### Still open\n\n- \[#2\]\([^)]*\) \(open\): Open one\./);
  assert.match(lead, /### The A2UI result\n\nOuro's answer is that A2UI and MCP Apps are formats it speaks/);
});
