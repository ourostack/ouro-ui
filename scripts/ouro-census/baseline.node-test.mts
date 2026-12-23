import { test } from "node:test";
import { deepEqual, equal, ok } from "node:assert/strict";
import { checkBaseline, checkSources, droppedApprovals, checkWalkers } from "./baseline.mts";

const kinds = ["mcp"];
const noBase = { baseline: ["mcp:ask"], hasConfig: true };

test("a gap on the baseline passes", () => {
  deepEqual(checkBaseline({ gaps: ["mcp:ask"], baseline: ["mcp:ask"], base: noBase, kinds }), []);
});

test("a new gap fails and says how to fix it", () => {
  deepEqual(checkBaseline({ gaps: ["mcp:ask", "mcp:new"], baseline: ["mcp:ask"], base: noBase, kinds }), [
    "mcp:new: a door with no valid card, not on the baseline. Fix: give it an ax card in this pull request.",
  ]);
});

test("a baseline entry now declared or gone fails", () => {
  deepEqual(checkBaseline({ gaps: [], baseline: ["mcp:ask"], base: noBase, kinds }), [
    "mcp:ask: on the baseline but no longer a gap. Fix: take it off ax/census.baseline.json.",
  ]);
});

test("growing the baseline against the base fails", () => {
  const problems = checkBaseline({ gaps: ["mcp:ask", "mcp:new"], baseline: ["mcp:ask", "mcp:new"], base: { baseline: ["mcp:ask"], hasConfig: true }, kinds });
  ok(problems.includes("mcp:new: added to the baseline. Fix: declare the door instead; the baseline only shrinks."), problems.join("\n"));
});

test("the first census may bring its baseline", () => {
  deepEqual(checkBaseline({ gaps: ["mcp:ask"], baseline: ["mcp:ask"], base: { baseline: null, hasConfig: false }, kinds }), []);
});

test("a baseline appearing where a census already ran fails", () => {
  const problems = checkBaseline({ gaps: ["mcp:ask"], baseline: ["mcp:ask"], base: { baseline: null, hasConfig: true }, kinds });
  ok(problems.includes("ax/census.baseline.json: missing on the base branch, which already runs the census. Fix: restore it from the base."), problems.join("\n"));
});

test("duplicate ids fail", () => {
  const problems = checkBaseline({ gaps: ["mcp:ask"], baseline: ["mcp:ask", "mcp:ask"], base: noBase, kinds });
  ok(problems.includes("mcp:ask: listed twice on the baseline."), problems.join("\n"));
});

test("an id of a kind the census doesn't walk fails", () => {
  const problems = checkBaseline({ gaps: [], baseline: ["cli:up"], base: { baseline: ["cli:up"], hasConfig: true }, kinds });
  ok(problems.includes("cli:up: the census doesn't walk cli doors yet, so it can't be on the baseline."), problems.join("\n"));
});

test("order doesn't matter", () => {
  const gaps = ["mcp:ask", "mcp:catchup", "mcp:status"];
  deepEqual(checkBaseline({ gaps, baseline: [...gaps].reverse(), base: { baseline: gaps, hasConfig: true }, kinds }), []);
});

test("outside a pull request the growth check is skipped", () => {
  deepEqual(checkBaseline({ gaps: ["mcp:ask", "mcp:new"], baseline: ["mcp:ask", "mcp:new"], base: null, kinds }), []);
});

test("walker sources may be added but not removed", () => {
  const mcp = { walker: "mcp-schemas", module: "dist/a.js", source: "src/a.ts" };
  const other = { walker: "mcp-schemas", module: "dist/b.js", source: "src/b.ts" };
  deepEqual(checkSources([mcp, other], [mcp]), []);
  deepEqual(checkSources([mcp], null), []);
  deepEqual(checkSources([other], [mcp]), [
    "mcp-schemas dist/a.js src/a.ts: a walker source on the base branch is missing here. Fix: restore it in ax/census.config.json; removing a source makes its doors vanish from the count.",
  ]);
});

test("a CLI source's parser, kinds and claims are part of what can't be removed", () => {
  const parser = { walker: "ts-parser", module: "dist/p.js", source: "src/p.ts", parser: "parse", kinds: "src/t.ts#T" };
  const entries = { walker: "argv-entries", module: "dist", source: "src", claims: [{ entry: "src/e.ts", parser: "src/p.ts" }] };
  deepEqual(checkSources([parser, entries], [parser, entries]), []);
  // A new claim hides an entry's doors, so it counts as narrowing the source.
  const more = { ...entries, claims: [...entries.claims, { entry: "src/f.ts", parser: "src/p.ts" }] };
  deepEqual(checkSources([parser, more], [parser, entries]).length, 1);
  deepEqual(checkSources([{ ...parser, kinds: "src/t.ts#U" }, entries], [parser, entries]).length, 1);
});

test("a declared-tools source's server is part of what can't be removed, since it names every door", () => {
  const declared = { walker: "declared-tools", module: "mcp/shop.cjs", source: "mcp/tools.json", server: "shop" };
  deepEqual(checkSources([declared], [declared]), []);
  deepEqual(checkSources([{ ...declared, server: "store" }], [declared]), [
    "declared-tools mcp/shop.cjs mcp/tools.json server shop: a walker source on the base branch is missing here. Fix: restore it in ax/census.config.json; removing a source makes its doors vanish from the count.",
  ]);
});

test("a kind the base branch doesn't walk yet may join the baseline; a kind it walks may not grow", () => {
  const gaps = ["mcp:ask", "cli:up", "cli:down"];
  const base = { baseline: ["mcp:ask"], hasConfig: true, kinds: ["mcp"] };
  deepEqual(checkBaseline({ gaps, baseline: gaps, base, kinds: ["mcp", "cli"] }), []);
  deepEqual(checkBaseline({ gaps: [...gaps, "mcp:new"], baseline: [...gaps, "mcp:new"], base, kinds: ["mcp", "cli"] }), [
    "mcp:new: added to the baseline. Fix: declare the door instead; the baseline only shrinks.",
  ]);
  // Once the base walks cli, cli entries are ratcheted too.
  deepEqual(checkBaseline({ gaps, baseline: gaps, base: { ...base, kinds: ["mcp", "cli"] }, kinds: ["mcp", "cli"] }), [
    "cli:up: added to the baseline. Fix: declare the door instead; the baseline only shrinks.",
    "cli:down: added to the baseline. Fix: declare the door instead; the baseline only shrinks.",
  ]);
});

test("a tool source's passthrough and approvals are part of what can't be removed", () => {
  const tools = { walker: "tool-schemas", module: "dist", source: "src", passthrough: ["src/m.ts#schema"], approvals: ["src/t.ts#classify"] };
  deepEqual(checkSources([tools], [tools]), []);
  // A new passthrough hides tools; a dropped resolver hides prompts.
  deepEqual(checkSources([{ ...tools, passthrough: [...tools.passthrough, "src/n.ts#more"] }], [tools]).length, 1);
  deepEqual(checkSources([{ ...tools, approvals: [] }], [tools]), [
    "tool-schemas dist src passthrough src/m.ts#schema approvals src/t.ts#classify: a walker source on the base branch is missing here. Fix: restore it in ax/census.config.json; removing a source makes its doors vanish from the count.",
  ]);
});

test("an approvals resolver may be dropped only with proof it names no tool; nothing else about the source loosens", () => {
  const tools = { walker: "tool-schemas", module: "dist", source: "src", handlers: ["src/d.ts"], cards: "src/cards.ts", passthrough: ["src/m.ts#schema"], approvals: ["src/t.ts#classify", "src/t.ts#other"] };
  const other = { walker: "mcp-schemas", module: "dist/a.js", source: "src/a.ts" };
  const dropped = { ...tools, approvals: ["src/t.ts#other"] };
  const missing = "tool-schemas dist src cards src/cards.ts passthrough src/m.ts#schema approvals src/t.ts#classify approvals src/t.ts#other: a walker source on the base branch is missing here. Fix: restore it in ax/census.config.json; removing a source makes its doors vanish from the count.";
  deepEqual(droppedApprovals([other, dropped], [tools, other]), [{ source: 1, specs: ["src/t.ts#classify"] }]);
  deepEqual(droppedApprovals([dropped], null), []);
  deepEqual(droppedApprovals([tools], [tools]), []);
  const proof = (reason: string | null, source = 0) => [{ source, spec: "src/t.ts#classify", reason }];
  deepEqual(checkSources([dropped], [tools], proof(null)), []);
  deepEqual(checkSources([dropped], [tools]), [missing]);
  // A proof made for another source's walk says nothing about this one.
  deepEqual(checkSources([dropped], [tools], proof(null, 1)), [missing]);
  deepEqual(checkSources([dropped], [tools], proof("it names the tool shell")), [
    `${missing} approvals src/t.ts#classify can't be dropped: it names the tool shell. The census lets one go only when it can read, in this branch's code, that the function is still there and names no tool.`,
  ]);
  // Every dropped resolver needs its own proof.
  deepEqual(checkSources([{ ...tools, approvals: [] }], [tools], proof(null)), [missing]);
  // The rest of the source is still held to the base.
  for (const change of [{ source: "src/a" }, { cards: "src/b.ts" }, { passthrough: ["src/m.ts#other"] }, { reshape: ["src/r.ts#flat"] }, { approvals: ["src/t.ts#new"] }]) {
    const mine = { ...dropped, ...change };
    deepEqual(droppedApprovals([mine], [tools]), [], JSON.stringify(change));
    deepEqual(checkSources([mine], [tools], proof(null)), [missing], JSON.stringify(change));
  }
  equal(checkSources([{ ...dropped, handlers: ["src/d.ts", "src/all.ts"] }], [tools], proof(null)).length, 1);
  // Only a tool-schemas resolver finds doors by the names it compares; a declared-tools gate stays.
  const declared = { walker: "declared-tools", module: "mcp/shop.cjs", source: "mcp/tools.json", server: "shop", approvals: ["src/g.ts#gate"] };
  deepEqual(droppedApprovals([{ ...declared, approvals: [] }], [declared]), []);
  equal(checkSources([{ ...declared, approvals: [] }], [declared]).length, 1);
});

test("declaring a passthrough's sources tightens it, so the base's passthrough is kept; adding a source loosens it (#6071)", () => {
  const tools = { walker: "tool-schemas", module: "dist", source: "src", passthrough: ["src/m.ts#schema"], approvals: ["src/t.ts#classify"] };
  const sourced = (...sources: string[]) => ({ ...tools, passthrough: [["src/m.ts#schema", ...sources].join("#")] });
  // Sources only add checks on the calls, so declaring them, or dropping one, or narrowing one to a property read from it, keeps the base's.
  deepEqual(checkSources([sourced("view", "entry")], [tools]), []);
  deepEqual(checkSources([sourced("view")], [sourced("view", "entry")]), []);
  deepEqual(checkSources([sourced("view.entries")], [sourced("view")]), []);
  // Taking the sources away, adding one or widening one lets calls through that the base checked.
  const missing = (base: typeof tools) => [
    `tool-schemas dist src passthrough ${base.passthrough[0]} approvals src/t.ts#classify: a walker source on the base branch is missing here. Fix: restore it in ax/census.config.json; removing a source makes its doors vanish from the count.`,
  ];
  deepEqual(checkSources([tools], [sourced("view")]), missing(sourced("view")));
  deepEqual(checkSources([sourced("view", "harness")], [sourced("view")]), missing(sourced("view")));
  deepEqual(checkSources([sourced("view")], [sourced("view.entries")]), missing(sourced("view.entries")));
  // Sources on another function are no tightening of this one.
  deepEqual(checkSources([{ ...tools, passthrough: ["src/m.ts#other#view"] }], [tools]), missing(tools));
});

test("a source's re-encodings are part of its key", () => {
  const tools = { walker: "tool-schemas", module: "dist", source: "src", handlers: ["src/d.ts"], reshape: ["src/s.ts#flat"] };
  deepEqual(checkSources([{ ...tools, reshape: [...tools.reshape, "src/r.ts#more"] }], [tools]).length, 1);
});

test("a source with no cards on the base matches a branch source that gained cards, a handlers file or both", () => {
  const tools = { walker: "tool-schemas", module: "dist", source: "src", handlers: ["src/d.ts"], reshape: ["src/s.ts#flat"] };
  deepEqual(checkSources([{ ...tools, cards: "src/cards.ts" }], [tools]), []);
  deepEqual(checkSources([{ ...tools, cards: "src/cards.ts", handlers: [...tools.handlers, "src/all-codes.ts"] }], [tools]), []);
  deepEqual(checkSources([{ ...tools, handlers: ["src/d.ts", "src/all-codes.ts"] }], [tools]), []);
  deepEqual(checkSources([{ ...tools, handlers: [] }], [tools]), []);
  // A kind narrowed alongside the new cards still hides doors, so the match still fails.
  deepEqual(checkSources([{ ...tools, cards: "src/cards.ts", kinds: "src/t.ts#narrow" }], [tools]).length, 1);
});

test("a source with cards on the base keeps its cards, and may drop a handlers file but not add one", () => {
  const carded = { walker: "tool-schemas", module: "dist", source: "src", cards: "src/cards.ts", handlers: ["src/d.ts"] };
  deepEqual(checkSources([carded], [carded]), []);
  deepEqual(checkSources([{ ...carded, cards: "src/other-cards.ts" }], [carded]).length, 1);
  deepEqual(checkSources([{ ...carded, handlers: [] }], [carded]), []);
  // A handlers file full of codes would make every card's errors count as raised.
  deepEqual(checkSources([{ ...carded, handlers: ["src/d.ts", "src/all-codes.ts"] }], [carded]), [
    "tool-schemas dist src cards src/cards.ts: handlers src/all-codes.ts is new here. Fix: raise each code where the door handles it; a new handlers file can make any card's codes count as raised.",
  ]);
});

test("product walkers may be added but not dropped, moved or narrowed", () => {
  const skills = { module: "ax/skills.mts", kinds: ["skill"] };
  deepEqual(checkWalkers({ skills }, null), []);
  deepEqual(checkWalkers({ skills, hooks: { module: "ax/hooks.mts", kinds: ["hook"] } }, { skills }), []);
  deepEqual(checkWalkers({ skills: { ...skills, kinds: ["skill", "agent"] } }, { skills }), []);
  deepEqual(checkWalkers({}, { skills }), [
    "skills: a product walker on the base branch is missing here. Fix: restore it in ax/census.config.json; removing a walker makes its doors vanish from the count.",
  ]);
  deepEqual(checkWalkers({ skills: { ...skills, module: "ax/other.mts" } }, { skills }), [
    "skills: the product walker moved from ax/skills.mts to ax/other.mts. Fix: keep its module path; a new module can drop doors the old one found.",
  ]);
  deepEqual(checkWalkers({ skills: { module: "ax/skills.mts", kinds: ["agent"] } }, { skills }), [
    "skills: the product walker no longer declares skill. Fix: keep every kind it walked on the base branch.",
  ]);
});
