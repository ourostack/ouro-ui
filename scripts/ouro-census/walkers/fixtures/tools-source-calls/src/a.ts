// A passthrough whose name reads both its arguments, as a harness's MCP passthrough does, with declared sources (#6071).
interface Tool {
  name: string;
}
interface Entry {
  server: string;
  tools: Tool[];
  cachedTools: Tool[];
}

export function mcpSchema(entry: { server: string }, tool: Tool) {
  return { type: "function" as const, function: { name: `${entry.server}__${tool.name}`, description: "forwarded" } };
}

// Traced: a connected server's entries, each entry's tools mapped through callbacks (source "view").
export function fromView(view: { entries: Entry[] }) {
  return view.entries.flatMap((entry) => entry.tools.flatMap((tool) => mcpSchema(entry, tool)));
}

// Traced: an object literal of the entry's fields and one tool of its filtered cache, by index (source "entry").
export function fromCache(entry: Entry, rawName: string) {
  const tools = entry.cachedTools.filter((tool) => tool.name === rawName);
  return mcpSchema({ server: entry.server }, tools[0]!);
}

// Traced: tools another function lists, mapped through a callback (source "closingTools").
declare function closingTools(): Tool[];
export function fromClosing() {
  return closingTools().map((closing) => mcpSchema({ server: closing.name }, closing));
}

// Not traced: the harness's own tools mapped through a callback into the passthrough.
declare const harnessTools: Tool[];
export function fromHarness() {
  return harnessTools.map((tool) => mcpSchema({ server: tool.name }, tool));
}

// Not traced: a declared entry, but a harness tool beside it.
export function fromMixed(view: { entries: Entry[] }) {
  return view.entries.flatMap((entry) => harnessTools.map((tool) => mcpSchema(entry, tool)));
}

// Not traced: one of the harness's own tools, by index.
export function fromHarnessIndex(entry: Entry) {
  return mcpSchema(entry, harnessTools[0]!);
}

// Traced: a spread of a declared entry, and a list a declared source's call returns, read after the call.
export function fromSpread(entry: Entry) {
  return mcpSchema({ ...entry }, closingTools().at(0)!);
}

// Traced: a shorthand property holding a local read from a declared entry.
export function fromShorthand(entry: Entry) {
  const server = entry.server;
  return mcpSchema({ server }, entry.tools[0]!);
}

// Traced: what the name reads, the tool's name, comes from a declared list through a .map whose callback fills in a
// description with a literal, which the name never reads (source "tools").
export function fromWire(tools: { name: string; description?: string }[]) {
  const infos = tools.map((tool) => ({ name: tool.name, description: tool.description ?? "" }));
  return infos.map((info) => mcpSchema({ server: info.name }, info));
}

// Traced: a literal the name doesn't read, beside the name it does, and the server read from a filtered declared list.
export function fromDescribed(tools: Tool[]) {
  return mcpSchema({ server: tools.filter((t) => t.name !== "")[0]!.name }, { name: tools[0]!.name, description: "described" } as Tool);
}

// Not traced: a .map whose callback makes the name from a literal.
export function fromRenamed(tools: Tool[]) {
  const renamed = tools.map((tool) => ({ name: `own_${tool.name}` }));
  return renamed.map((made) => mcpSchema({ server: tools[0]!.name }, made));
}

// Not traced: an array literal of a tool named by a literal.
export function fromArrayLiteral(entry: Entry) {
  return [{ name: "own_tool" }].map((made) => mcpSchema(entry, made));
}

// Traced: an array literal of a declared entry's tools, one by index and the rest spread.
export function fromListed(entry: Entry) {
  return [entry.tools[0]!, ...entry.tools].map((listed) => mcpSchema(entry, listed));
}

// Traced: a .map callback with a block that returns the tool's name.
export function fromBoxed(tools: Tool[]) {
  return tools.map((tool) => { return { name: tool.name }; }).map((boxed) => mcpSchema({ server: boxed.name }, boxed));
}

// Not traced: a .map callback with more than a return, and a .map given a function by name.
declare function rename(tool: Tool): Tool;
export function fromBlock(tools: Tool[]) {
  return tools.map((tool) => { const own = tool.name; return { name: own }; }).map((blocked) => mcpSchema({ server: tools[0]!.name }, blocked));
}
export function fromNamed(tools: Tool[]) {
  return tools.map(rename).map((named) => mcpSchema({ server: tools[0]!.name }, named));
}

// A passthrough with a rest parameter: what its name reads can't be told apart by position, so each argument is
// checked whole. Traced: an object literal of a declared entry's server. Not traced: one with a getter.
export function restSchema(...parts: Tool[]) {
  return { type: "function" as const, function: { name: parts[0]!.name, description: "rest" } };
}
export function fromRest(entry: Entry) {
  return [restSchema({ name: entry.server }), restSchema({ get name() { return entry.server; } })];
}

// Traced: a shorthand name read from a declared entry's tool, and, checked whole, a shorthand and a spread of a declared entry.
export function fromShorthandName(entry: Entry) {
  const name = entry.tools[0]!.name;
  const server = entry.server;
  return [mcpSchema(entry, { name }), restSchema({ ...entry.tools[0]!, name: server }), restSchema({ name })];
}

// Not traced: a call given a literal, and a list read by a literal key.
declare function lookup(entry: Entry, key: string): Tool;
export function fromLookup(entry: Entry) {
  return [mcpSchema(entry, lookup(entry, "harness")), mcpSchema(entry, entry.tools["own" as never])];
}

// Traced: names a local function makes from a declared list's tools, called by its own name (source "scrub").
export function fromScrubbed(tools: Tool[], product: string) {
  const scrub = (text: string) => text.replace(product, "");
  const scrubbed = tools.map((tool) => ({ name: scrub(tool.name) }));
  return scrubbed.map((clean) => mcpSchema({ server: clean.name }, clean));
}

// Not traced: a callback's index, not its element.
export function fromIndex(entry: Entry) {
  return entry.tools.map((_tool, index) => mcpSchema(entry, { name: index.toFixed() }));
}

// Not traced: a callback handed to something other than a list method.
declare function onTool(callback: (tool: Tool) => void): void;
export function fromListener(entry: Entry) {
  onTool((heard) => mcpSchema(entry, heard));
}

// Not traced: an object literal with a method, or with a value from the harness.
export function fromMethod(entry: Entry) {
  return mcpSchema({ get server() { return entry.server; } }, entry.tools[0]!);
}
export function fromHarnessValue(entry: Entry) {
  return mcpSchema({ server: harnessTools[0]!.name }, entry.tools[0]!);
}

// Not traced: what `this` holds, a destructured parameter, a local with no initializer, and two locals read from each other.
export class Holder {
  entry: Entry = { server: "", tools: [], cachedTools: [] };
  schema(entry: Entry) {
    return mcpSchema(this.entry, entry.tools[0]!);
  }
}
export function fromDestructured({ entry, given }: { entry: Entry; given: Tool }) {
  return mcpSchema(entry, given);
}
export function fromUnset(entry: Entry) {
  let unset: Tool;
  unset = harnessTools[0]!;
  return mcpSchema(entry, unset);
}
export function fromCycle(entry: Entry) {
  var first: Tool = second;
  var second: Tool = first;
  return mcpSchema(entry, second);
}
