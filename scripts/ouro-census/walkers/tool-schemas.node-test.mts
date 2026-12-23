import { test } from "node:test";
import { deepEqual, equal, ok } from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { walkToolSchemas } from "./tool-schemas.mts";
import type { WalkerOptions } from "../types.mts";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");
const root = join(fixtures, "tools");
// The real-harness tests run against an ourostack/ouroboros checkout named by OURO_CENSUS_HARNESS, built with npm run build.
const repo = resolve(process.env.OURO_CENSUS_HARNESS ?? join(here, "no-harness"));

function walk(extra: Partial<WalkerOptions> = {}, at = root) {
  return walkToolSchemas({ product: "harness", module: "built", source: "src", root: at, handlers: ["src/dispatch.ts"], ...extra });
}

function lineOf(file: string, text: string, at = root): number {
  return readFileSync(join(at, file), "utf8").split("\n").findIndex((l) => l.includes(text)) + 1;
}

test("every tool schema outside tests is a door at its name, through as const, a const name and a factory's literal calls", async () => {
  const { doors, errors } = await walk();
  deepEqual(errors, []);
  const tools = doors.filter((d) => d.kind === "tool").map((d) => [d.id, d.file, d.line]);
  deepEqual(tools, [
    ["tool:restart_box", "src/approval.ts", lineOf("src/approval.ts", '"restart_box", description')],
    ["tool:list_contacts", "src/approval.ts", lineOf("src/approval.ts", '"list_contacts"')],
    ["tool:resume_queue", "src/approval.ts", lineOf("src/approval.ts", '"resume_queue"')],
    ["tool:send_mail", "src/approval.ts", lineOf("src/approval.ts", '"send_mail"')],
    ["tool:hidden_policy", "src/approval.ts", lineOf("src/approval.ts", '"hidden_policy"')],
    ["tool:rest", "src/engine.ts", lineOf("src/engine.ts", '"rest"')],
    ["tool:list_rows", "src/factory.ts", lineOf("src/factory.ts", '"list_rows"')],
    ["tool:drop_rows", "src/factory.ts", lineOf("src/factory.ts", '"drop_rows"')],
    // A template over a literal list makes one door per item.
    ["tool:queue_pause", "src/factory.ts", lineOf("src/factory.ts", "queue_${action}")],
    ["tool:queue_resume", "src/factory.ts", lineOf("src/factory.ts", "queue_${action}")],
    ["tool:local_tool", "src/nested/passthrough.ts", lineOf("src/nested/passthrough.ts", '"local_tool"')],
    ["tool:read_note", "src/notes.ts", lineOf("src/notes.ts", '"read_note", description')],
    ["tool:save_note", "src/notes.ts", lineOf("src/notes.ts", '"save_note"')],
    ["tool:ping", "src/notes.ts", lineOf("src/notes.ts", "name: PING")],
  ]);
  // Tests and the tool call records are not doors.
  ok(!doors.some((d) => d.name.startsWith("test_only")));
  equal(doors.filter((d) => d.name === "read_note").length, 1);
});

test("a name the census can't read to a literal is unwalked at its place, with the reason", async () => {
  const { unwalked = [] } = await walk();
  deepEqual(unwalked.map((g) => [g.id, g.line, g.reasons]).sort(), [
    ["tool:src/factory.ts#define(dynamicName)", lineOf("src/factory.ts", "define(dynamicName"), ["name: define is called with a name that isn't a literal"]],
    ...["deep_${action}", "two_${a}_${b}", "key_${obj.k}", "free_${free}", "each_${action}"].map((t) => [`tool:src/factory.ts#define(\`${t}\`)`, lineOf("src/factory.ts", t), ["name: define is called with a name that isn't a literal"]]),
    ["tool:src/factory.ts#label", lineOf("src/factory.ts", "orphan ="), ["name: the parameter label of orphan, which is never called in this file with a literal"]],
    ["tool:src/factory.ts#function: makeFunction()", lineOf("src/factory.ts", "opaque ="), ["function: not an object literal the census can read"]],
    ["tool:src/nested/passthrough.ts#`mcp__${entry.server}__${tool.name}`", lineOf("src/nested/passthrough.ts", "mcp__"), ["name: not a literal, a const holding one, or a factory parameter called with one"]],
    ["tool:src/nested/passthrough.ts#`${PREFIX}${tool.name}`", lineOf("src/nested/passthrough.ts", "${PREFIX}"), ["name: not a literal, a const holding one, or a factory parameter called with one"]],
  ].sort());
  for (const gap of unwalked) equal(gap.kind, "tool");
});

test("a passthrough schema built only from its function's parameters is excluded, with its place", async () => {
  const { unwalked = [], excluded, errors } = await walk({ passthrough: ["src/nested/passthrough.ts#serverSchema", "src/nested/passthrough.ts#leakySchema"] });
  deepEqual(excluded, [{ hit: `src/nested/passthrough.ts:${lineOf("src/nested/passthrough.ts", "mcp__")}`, category: "third-party-passthrough" }]);
  deepEqual(unwalked.find((g) => g.id.includes("PREFIX"))!.reasons, ["name: in passthrough src/nested/passthrough.ts#leakySchema, but it reads PREFIX, so it isn't only what a connected server lists"]);
  deepEqual(errors, ["tool-schemas: passthrough src/nested/passthrough.ts#leakySchema holds no schema built only from its parameters. Fix: remove it from the config."]);
});

test("a stale or malformed passthrough or approvals entry is a census error", async () => {
  const { errors } = await walk({
    passthrough: [
      "src/nested/passthrough.ts#gone",
      "src/missing.ts#serverSchema",
      "no-hash",
      "src/nested/passthrough.ts#noSchema",
      "src/nested/passthrough.ts#serverSchema#",
      "src/nested/passthrough.ts##serverTools",
      "src/nested/passthrough.ts#serverSchema#serverTools##list",
    ],
    approvals: ["src/approval.ts#gone", "src/approval.ts#decidesNothing", "trailing#"],
  });
  deepEqual(errors, [
    "tool-schemas: passthrough no-hash: give it as <file>#<function>.",
    "tool-schemas: passthrough src/nested/passthrough.ts#serverSchema#: give it as <file>#<function>, optionally with declared sources as <file>#<function>#<source>, each after a #.",
    "tool-schemas: passthrough src/nested/passthrough.ts##serverTools: give it as <file>#<function>, optionally with declared sources as <file>#<function>#<source>, each after a #.",
    "tool-schemas: passthrough src/nested/passthrough.ts#serverSchema#serverTools##list: give it as <file>#<function>, optionally with declared sources as <file>#<function>#<source>, each after a #.",
    "tool-schemas: approvals trailing#: give it as <file>#<function>.",
    "tool-schemas: passthrough src/nested/passthrough.ts#gone names no function. Fix: remove it from the config.",
    "tool-schemas: passthrough src/missing.ts#serverSchema names no function. Fix: remove it from the config.",
    "tool-schemas: passthrough src/nested/passthrough.ts#noSchema holds no schema built only from its parameters. Fix: remove it from the config.",
    "tool-schemas: approvals src/approval.ts#gone names no function. Fix: remove it from the config.",
    "tool-schemas: approvals src/approval.ts#decidesNothing compares no tool name. Fix: remove it from the config.",
  ]);
});

test("cards come from the built definitions or a toolCards sidecar, with evidence from the risk profile and raised codes", async () => {
  const { doors } = await walk();
  const byId = new Map(doors.map((d) => [d.id, d]));
  const read = byId.get("tool:read_note")!;
  equal(read.card!.effect, "read");
  equal(read.description, "Read one note.");
  deepEqual(read.evidence, { approval: false, mutates: "none", raises: ["note-missing"] });
  equal(byId.get("tool:save_note")!.card, null);
  deepEqual(byId.get("tool:save_note")!.evidence, { approval: false });
  deepEqual(byId.get("tool:ping")!.evidence, { approval: false, mutates: "depends on arguments", raises: ["invalid-arguments"] });
  deepEqual(byId.get("tool:list_rows")!.evidence, { approval: false, mutates: "durable_state_write", raises: ["invalid-arguments"] });
  equal(byId.get("tool:rest")!.card!.id, "tool:rest");
  equal(byId.get("tool:rest")!.description, "End the turn.");
  deepEqual(byId.get("tool:restart_box")!.evidence, { approval: true, mutates: "external_side_effect", raises: ["box-unreachable"] });
});

test("approval prompts are found from code: a policy that asks, a built policy the literal hides, and a resolver's comparisons", async () => {
  const { doors } = await walk({ approvals: ["src/approval.ts#classify"] });
  const approvals = doors.filter((d) => d.kind === "approval");
  deepEqual(approvals.map((d) => [d.id, d.line, d.declaredBy]), [
    ["approval:restart_box", lineOf("src/approval.ts", 'kind: "required", policyId'), "tool:restart_box"],
    ["approval:resume_queue", lineOf("src/approval.ts", "approvalPolicy: sharedPolicy"), "tool:resume_queue"],
    ["approval:hidden_policy", lineOf("src/approval.ts", '"hidden_policy"'), "tool:hidden_policy"],
    ["approval:restart_box via classify", lineOf("src/approval.ts", 'name !== "restart_box"'), "tool:restart_box"],
  ]);
  // A prompt is declared by its tool's card.
  equal(approvals[0]!.card, doors.find((d) => d.id === "tool:restart_box")!.card);
  equal(approvals[2]!.card, null);
  ok(!doors.some((d) => d.id === "approval:list_contacts"));
});

test("a name defined twice is a census error naming both places", async () => {
  const { doors, errors, unwalked = [] } = await walk({ handlers: [] }, join(fixtures, "tools-dup"));
  deepEqual(errors, ["tool:twice: defined twice, at src/a.ts:1 and src/b.ts:1"]);
  equal(doors.length, 1);
  // A schema with no name at all is unwalked.
  deepEqual(unwalked[0]!.reasons, ["name: missing"]);
});

test("a module that isn't built, or throws on load, is a census error, and its doors have no cards", async () => {
  const { doors, errors } = await walk({ handlers: [] }, join(fixtures, "tools-broken"));
  deepEqual(errors, ["tool-schemas: built/throws.js can't be loaded: boom on load", "tool-schemas: built/unbuilt.js is missing; build the product before the census runs."]);
  deepEqual(doors.map((d) => [d.id, d.card]), [["tool:throws_on_load", null], ["tool:not_built", null]]);
});

test("the real harness: every in-turn tool is found, the MCP passthrough is excluded, and the approval prompts are doors", { skip: existsSync(join(repo, "dist", "repertoire", "tools.js")) ? false : "build the harness first" }, async () => {
  const config = JSON.parse(readFileSync(join(repo, "ax", "census.config.json"), "utf8"));
  const source = config.sources.find((s: { walker: string }) => s.walker === "tool-schemas");
  const { doors, errors, unwalked, excluded = [] } = await walkToolSchemas({ ...source, product: "harness", root: repo });
  deepEqual(errors, []);
  deepEqual(unwalked, []);
  deepEqual(excluded.map((e) => e.category), ["third-party-passthrough", "re-encoding", "re-encoding"]);
  const tools = doors.filter((d) => d.kind === "tool");
  ok(tools.length > 200, `${tools.length} tools`);
  for (const name of ["complete_adoption", "list_directory", "find_tools", "sanctuary_host_execute", "voice_join_local_audio", "list_sessions_and_chats", "shepherd_correct", "unraid_list_containers", "ponder"]) {
    ok(tools.some((d) => d.name === name), name);
  }
  deepEqual(doors.filter((d) => d.kind === "approval").map((d) => d.id).sort(), [
    "approval:sanctuary_host_execute", "approval:sanctuary_resume_download_queue", "approval:shell", "approval:unraid_restart_container", "approval:unraid_restart_container via classifyApprovalForInvocation",
  ]);
});

const tricks = join(fixtures, "tools-tricks");
const walkTricks = (extra: Partial<WalkerOptions> = {}) =>
  walk({
    handlers: [],
    passthrough: ["src/a.ts#mcpSchema", "src/a.ts#mcpTwice", "src/a.ts#mcpOk"],
    approvals: ["src/a.ts#resolver"],
    reshape: ["src/a.ts#reencode", "src/a.ts#leakyReencode"],
    ...extra,
  }, tricks);

test("a tool is counted however its schema is spelled: a const type, a spread type, a computed key, the flat shape, a factory called from another file", async () => {
  const { doors } = await walkTricks();
  deepEqual(doors.filter((d) => d.kind === "tool").map((d) => [d.name, d.file, d.line]), [
    ["direct_one", "src/a.ts", lineOf("src/a.ts", 'readDef("direct_one")', tricks)],
    ["helper_policy", "src/a.ts", lineOf("src/a.ts", '"helper_policy"', tricks)],
    ["never_asks", "src/a.ts", lineOf("src/a.ts", '"never_asks"', tricks)],
    ["flat_tool", "src/a.ts", lineOf("src/a.ts", '"flat_tool"', tricks)],
    ["const_type_tool", "src/a.ts", lineOf("src/a.ts", '"const_type_tool"', tricks)],
    ["spread_tool", "src/a.ts", lineOf("src/a.ts", '"spread_tool", description', tricks)],
    ["computed_tool", "src/a.ts", lineOf("src/a.ts", '"computed_tool" }', tricks)],
    ["cross_file_tool", "src/b.ts", lineOf("src/b.ts", '"cross_file_tool"', tricks)],
    // Exported by a later `export { }` and imported with its built extension.
    ["listed_tool", "src/c.ts", lineOf("src/c.ts", '"listed_tool"', tricks)],
  ]);
});

test("what the census can't follow is unwalked: a factory passed by value, a passthrough name with a literal or called with one, a leaky re-encoding, a built export with no schema", async () => {
  const { unwalked = [], errors } = await walkTricks();
  deepEqual(unwalked.map((g) => [g.id, g.reasons]).sort(), [
    ["tool:src/a.ts#`${FN}_${t.function.name}`", ["name: in re-encoding src/a.ts#leakyReencode, but it reads FN, so it isn't only a tool the census already counts"]],
    ["tool:src/a.ts#built_only", ["name: the built module exports built_only, but the census found no schema for it in the source"]],
    ["tool:src/a.ts#mapped_ref", ["name: the built module exports mapped_ref, but the census found no schema for it in the source"]],
    ["tool:src/a.ts#mcpOk({ server: \"shell2\" }, { name: \"\" })", ["name: passthrough src/a.ts#mcpOk is called here with a literal, so its name may not come from a connected server"]],
    ["tool:src/a.ts#readDef", ["name: the factory readDef is passed as a value, so the census can't see the names it is called with"]],
    ["tool:src/a.ts#tool.name || \"shell\"", ["name: in passthrough src/a.ts#mcpSchema, but it holds a literal, so it isn't only what a connected server lists"]],
    ["tool:src/a.ts#label", ["name: the parameter label of an unnamed function, which is never called with a literal"]],
  ].sort());
  deepEqual(errors, [
    "tool-schemas: passthrough src/a.ts#mcpSchema holds no schema built only from its parameters. Fix: remove it from the config.",
    "tool-schemas: passthrough src/a.ts#mcpTwice holds 2 schemas; a passthrough function builds one. Fix: split it, or count the others.",
    "tool-schemas: reshape src/a.ts#leakyReencode holds no flat schema built only from its own names. Fix: remove it from the config.",
  ]);
});

test("a re-encoding of counted tools and a proved passthrough are excluded, each with its place", async () => {
  const { excluded = [] } = await walkTricks();
  deepEqual(excluded, [
    { hit: `src/a.ts:${lineOf("src/a.ts", "mcp__", tricks)}`, category: "third-party-passthrough" },
    { hit: `src/a.ts:${lineOf("src/a.ts", "name: t.function.name", tricks)}`, category: "re-encoding" },
  ]);
  const { errors } = await walkTricks({ reshape: ["src/a.ts#readDef", "src/a.ts#gone"] });
  ok(errors.includes("tool-schemas: reshape src/a.ts#readDef holds no flat schema built only from its own names. Fix: remove it from the config."), errors.join("\n"));
  ok(errors.includes("tool-schemas: reshape src/a.ts#gone names no function. Fix: remove it from the config."), errors.join("\n"));
});

test("a policy asks unless every answer it can give is a plain not_required; a resolver's case labels and lists count", async () => {
  const { doors } = await walkTricks();
  deepEqual(doors.filter((d) => d.kind === "approval").map((d) => d.id), [
    "approval:helper_policy",
    "approval:direct_one via resolver",
    "approval:spread_tool via resolver",
    "approval:computed_tool via resolver",
  ]);
  // A tool a resolver gates asks for approval, so its own door says so too.
  equal(doors.find((d) => d.id === "tool:direct_one")!.evidence!.approval, true);
  equal(doors.find((d) => d.id === "tool:never_asks")!.evidence!.approval, false);
});

test("a tool the census can't name that asks for approval is unwalked under both kinds", async () => {
  const dir = join(fixtures, "tools-dup");
  const { unwalked = [] } = await walk({ handlers: [] }, dir);
  deepEqual(unwalked.map((g) => [g.id, g.kind]), [["tool:src/b.ts#no name", "tool"], ["approval:src/b.ts#no name", "approval"]]);
});

const resolvers = join(fixtures, "tools-resolvers");
const dropReason = async (fn: string) => (await walk({ handlers: [], droppedApprovals: [`src/a.ts#${fn}`] }, resolvers)).approvalDrops![0]!.reason;

test("a dropped approvals resolver is proved to name no tool when only each tool's own definition decides", async () => {
  const { approvalDrops, errors, doors } = await walk({ handlers: [], droppedApprovals: ["generic", "always", "loops"].map((fn) => `src/a.ts#${fn}`) }, resolvers);
  deepEqual(errors, []);
  deepEqual(approvalDrops, ["generic", "always", "loops"].map((fn) => ({ spec: `src/a.ts#${fn}`, reason: null })));
  // The tool's own prompt is still a door.
  deepEqual(doors.filter((d) => d.kind === "approval").map((d) => d.id), ["approval:restart_box"]);
  equal((await walk({}, root)).approvalDrops, undefined);
});

test("a dropped approvals resolver that names a tool, is gone or holds what the census can't read isn't proved", async () => {
  const reasons: Record<string, string> = {
    direct: 'it names the tool restart_box',
    secondParameter: 'it names the tool restart_box',
    throughHelper: 'it names the tool restart_box',
    constant: "it uses the tool's name other than to find its definition: name === RESTART",
    alias: "it uses the tool's name other than to find its definition: n = name",
    loose: "it uses the tool's name other than to find its definition: name == \"restart_\" + \"box\"",
    prefix: "it passes a literal to name.startsWith",
    regex: "the census can't read /^restart_/",
    template: "it uses the tool's name other than to find its definition: name",
    importedList: "it uses the tool's name other than to find its definition: IMPORTED.has(name)",
    importedHelper: "the census can't follow helper, which isn't one function in the same file",
    importedCheck: "the census can't follow helper, which isn't one function in the same file",
    table: "the census can't read ctx[name]",
    runtimeList: "it uses the tool's name other than to find its definition: ctx.granted.has(name)",
    literalToMethod: "it passes a literal to ctx.granted.has",
    definitionName: "it reads a definition's name: find(name)?.tool.function.name",
    destructuredName: "it reads a definition's name: name: n",
    spreadCall: "the census can't read its parameter ...names: string[]",
    spreadArgument: "the census can't read ...rest",
    destructured: "the census can't tell which parameter is the tool's name",
    noParameters: "the census can't tell which parameter is the tool's name",
    inlineCall: "the census can't follow (a: unknown) => a, which isn't one function in the same file",
    membership: "it looks the tool up without reading its approvalPolicy",
    twoLists: "it looks the tool up in more than one list",
    pickedTool: "the census can't read the list [tools[0]!]",
    shadowed: "it reads RESTART, which isn't its own",
    twice: "more than one function in the file has that name",
    gone: "no function has that name now",
  };
  deepEqual(Object.fromEntries(await Promise.all(Object.keys(reasons).map(async (fn) => [fn, await dropReason(fn)]))), reasons);
  const { approvalDrops } = await walk({ handlers: [], droppedApprovals: ["src/gone.ts#classify", "no-hash"] }, resolvers);
  deepEqual(approvalDrops, [{ spec: "src/gone.ts#classify", reason: "no function has that name now" }, { spec: "no-hash", reason: "it isn't <file>#<function>" }]);
});

const tricks2 = join(fixtures, "tools-tricks2");
const walkTricks2 = () =>
  walk({ handlers: [], passthrough: ["src/a.ts#mcpSchema"], reshape: ["src/a.ts#reshapeIt", "src/a.ts#reshapeLoop"], approvals: ["src/a.ts#resolver"] }, tricks2);

test("a second round of hiding: an unreadable type, a namespace import, a re-export, a lonely built export, impure passthrough and re-encoding names", async () => {
  const { doors, unwalked = [], excluded = [], errors } = await walkTricks2();
  deepEqual(doors.filter((d) => d.kind === "tool").map((d) => [d.name, d.file]), [["direct_one", "src/a.ts"], ["namespace_tool", "src/b.ts"]]);
  deepEqual(unwalked.map((g) => [g.id, g.reasons]).sort(), [
    ["tool:src/a.ts#d.function.name || sneaky", ["name: in re-encoding src/a.ts#reshapeIt, but it reads sneaky, a local that isn't only the tools it re-encodes, so it isn't only a tool the census already counts"]],
    ["tool:src/a.ts#mcpSchema({ server: entry() }, SHELL)", ["name: passthrough src/a.ts#mcpSchema is called here with what isn't only the caller's parameters, so its name may not come from a connected server"]],
    ["tool:src/a.ts#type: K.fn", ["type: not a literal the census can read"]],
    ["tool:src/b.ts#m({ server: \"s\" }, { name: \"alias_lit\" })", ["name: passthrough src/a.ts#mcpSchema is called here with a literal, so its name may not come from a connected server"]],
    ["tool:src/b.ts#readDef", ["name: the factory readDef is re-exported here, and the census follows only direct imports"]],
    ["tool:src/d.ts#lonely_hidden", ["name: the built module exports lonely_hidden, but the census found no schema for it in the source"]],
  ].sort());
  // The re-encoding in a loop over a parameter is proved; an entry point is never loaded (it would exit).
  deepEqual(excluded.map((e) => e.category), ["third-party-passthrough", "re-encoding"]);
  deepEqual(errors, [
    "tool-schemas: reshape src/a.ts#reshapeIt holds no flat schema built only from its own names. Fix: remove it from the config.",
    "tool-schemas: approvals src/a.ts#resolver checks the name against imported, which the census can't read. Fix: check it against a literal list in the same file.",
    "tool-schemas: approvals src/a.ts#resolver looks the name up in GRANTS, which the census can't read. Fix: check it against a literal list in the same file.",
  ]);
});

const sourceCalls = join(fixtures, "tools-source-calls");

test("a passthrough with several declared sources traces callbacks, indexes and every argument of a call (#6071)", async () => {
  const { unwalked = [], excluded = [], errors } = await walk({ handlers: [], passthrough: ["src/a.ts#mcpSchema#view#entry#closingTools#tools#scrub", "src/a.ts#restSchema#entry"] }, sourceCalls);
  deepEqual(errors, []);
  deepEqual(excluded, [
    { hit: `src/a.ts:${lineOf("src/a.ts", "forwarded", sourceCalls)}`, category: "third-party-passthrough" },
    { hit: `src/a.ts:${lineOf("src/a.ts", "description: \"rest\"", sourceCalls)}`, category: "third-party-passthrough" },
  ]);
  const why = "name: passthrough src/a.ts#mcpSchema#view#entry#closingTools#tools#scrub is called here with what isn't traced to one of the declared sources view, entry, closingTools, tools, scrub, so its name may not come from a connected server";
  // Each is a gap at its own call: a harness tool list mapped through a callback (the failing case #6071 names), a harness
  // tool beside a declared entry or by index, a callback's index, a callback handed to something other than a list
  // method, an object literal with a method or a harness value, `this`, a destructured parameter, a local with no
  // initializer, and two locals read from each other.
  deepEqual(unwalked.map((g) => [g.line, g.id, g.reasons]).sort((a, b) => (a[0] as number) - (b[0] as number)), [
    ["harnessTools.map((tool) => mcpSchema({ server", "mcpSchema({ server: tool.name }, tool)"],
    ["harnessTools.map((tool) => mcpSchema(entry", "mcpSchema(entry, tool)"],
    ["harnessTools[0]!);", "mcpSchema(entry, harnessTools[0]!)"],
    ["renamed.map((made) => mcpSchema(", "mcpSchema({ server: tools[0]!.name }, made)"],
    ["own_tool", "mcpSchema(entry, made)"],
    ["(blocked) => mcpSchema(", "mcpSchema({ server: tools[0]!.name }, blocked)"],
    ["(named) => mcpSchema(", "mcpSchema({ server: tools[0]!.name }, named)"],
    ["lookup(entry, \"harness\")", "mcpSchema(entry, lookup(entry, \"harness\"))"],
    ["lookup(entry, \"harness\")", "mcpSchema(entry, entry.tools[\"own\" as never])"],
    ["index.toFixed()", "mcpSchema(entry, { name: index.toFixed() })"],
    ["mcpSchema(entry, heard)", "mcpSchema(entry, heard)"],
    ["get server()", "mcpSchema({ get server() { return entry.server; } }, entry.tools[0]!)"],
    ["harnessTools[0]!.name", "mcpSchema({ server: harnessTools[0]!.name }, entry.tools[0]!)"],
    ["this.entry", "mcpSchema(this.entry, entry.tools[0]!)"],
    ["mcpSchema(entry, given)", "mcpSchema(entry, given)"],
    ["mcpSchema(entry, unset)", "mcpSchema(entry, unset)"],
    ["mcpSchema(entry, second)", "mcpSchema(entry, second)"],
  ].map(([at, call]) => [lineOf("src/a.ts", at!, sourceCalls), `tool:src/a.ts#${call}`, [why]]).concat([[
    lineOf("src/a.ts", "restSchema({ get name()", sourceCalls),
    "tool:src/a.ts#restSchema({ get name() { return entry.server; } })",
    ["name: passthrough src/a.ts#restSchema#entry is called here with what isn't traced to the declared source entry, so its name may not come from a connected server"],
  ]]).sort((a, b) => (a[0] as number) - (b[0] as number)));
});

const source = join(fixtures, "tools-source");
const walkSource = () =>
  walk({
    handlers: [],
    passthrough: [
      "src/a.ts#mcpFromTool#serverTools",
      "src/a.ts#mcpFromBody#req.body.tools",
      "src/a.ts#mcpFromServerCall#listTools",
      "src/a.ts#mcpFromConst#SERVER_TOOLS",
    ],
  }, source);

test("a passthrough's declared source: a call, or the list a harness tool call is mapped through, must trace back to it (#3279)", async () => {
  const { unwalked = [], excluded = [], errors } = await walkSource();
  deepEqual(errors, []);
  deepEqual(excluded, [
    { hit: `src/a.ts:${lineOf("src/a.ts", "forwarded from tool", source)}`, category: "third-party-passthrough" },
    { hit: `src/a.ts:${lineOf("src/a.ts", "forwarded from body", source)}`, category: "third-party-passthrough" },
    { hit: `src/a.ts:${lineOf("src/a.ts", "forwarded from server call", source)}`, category: "third-party-passthrough" },
    { hit: `src/a.ts:${lineOf("src/a.ts", "forwarded from const", source)}`, category: "third-party-passthrough" },
  ]);
  deepEqual(unwalked.map((g) => [g.id, g.line, g.reasons]).sort(), [
    [
      "tool:src/a.ts#mcpFromTool(hostTool)",
      lineOf("src/a.ts", "mcpFromTool(hostTool)", source),
      ["name: passthrough src/a.ts#mcpFromTool#serverTools is called here with what isn't traced to the declared source serverTools, so its name may not come from a connected server"],
    ],
    [
      // The bug reported in #3279: the harness's own tool list, not the declared source, mapped through a passthrough.
      "tool:src/a.ts#ownTools.map(mcpFromTool)",
      lineOf("src/a.ts", "ownTools.map(mcpFromTool)", source),
      ["name: passthrough src/a.ts#mcpFromTool#serverTools is passed to .map here over what isn't traced to the declared source serverTools, so its name may not come from a connected server"],
    ],
    [
      "tool:src/a.ts#[{ name: \"literal_tool\" }].map(mcpFromTool)",
      lineOf("src/a.ts", "literal_tool", source),
      ["name: passthrough src/a.ts#mcpFromTool#serverTools is passed to .map here over what isn't traced to the declared source serverTools, so its name may not come from a connected server"],
    ],
    [
      "tool:src/a.ts#req.other.tools.map(mcpFromBody)",
      lineOf("src/a.ts", "req.other.tools.map(mcpFromBody)", source),
      ["name: passthrough src/a.ts#mcpFromBody#req.body.tools is passed to .map here over what isn't traced to the declared source req.body.tools, so its name may not come from a connected server"],
    ],
    [
      "tool:src/a.ts#otherTools().map(mcpFromServerCall)",
      lineOf("src/a.ts", "otherTools().map(mcpFromServerCall)", source),
      ["name: passthrough src/a.ts#mcpFromServerCall#listTools is passed to .map here over what isn't traced to the declared source listTools, so its name may not come from a connected server"],
    ],
    [
      "tool:src/a.ts#OTHER_TOOLS.map(mcpFromConst)",
      lineOf("src/a.ts", "OTHER_TOOLS.map(mcpFromConst)", source),
      ["name: passthrough src/a.ts#mcpFromConst#SERVER_TOOLS is passed to .map here over what isn't traced to the declared source SERVER_TOOLS, so its name may not come from a connected server"],
    ],
  ].sort());
  // Traced calls and value-usages -- a matching parameter, a local alias, a for-of loop, a dotted path, a call, and a
  // module-scope const -- make no gap at all.
  const untracedIds = new Set(unwalked.map((g) => g.id));
  for (const traced of [
    "mcpFromTool(serverTools)",
    "serverTools.map(mcpFromTool)",
    "list.map(mcpFromTool)",
    "mcpFromTool(tool)",
    "req.body.tools.map(mcpFromBody)",
    "listTools().map(mcpFromServerCall)",
    "SERVER_TOOLS.map(mcpFromConst)",
  ]) {
    ok(![...untracedIds].some((id) => id.includes(traced)), traced);
  }
});

test("a skipped folder's tools are another product's doors: left out, and reported as excluded", async () => {
  const { doors: all } = await walk();
  ok(all.some((d) => d.file.startsWith("src/nested/")));
  const { doors, errors, excluded = [] } = await walk({ skip: ["src/nested"] });
  deepEqual(errors, []);
  ok(!doors.some((d) => d.file.startsWith("src/nested/")));
  deepEqual(excluded, [{ hit: "src/nested", category: "vendored" }]);
});
