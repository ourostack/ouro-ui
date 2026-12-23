// Approval resolvers a branch may or may not stop naming in its config: the first few decide by each tool's own policy,
// and the census can prove it; every other one names a tool, or holds something the census can't read.
import { helper, IMPORTED, moreTools } from "./b"

type Definition = { tool: { function: { name: string } }; approvalPolicy?: (args: unknown) => { kind: string }; standingGrant?: (args: unknown) => Promise<boolean>; [key: string]: unknown }
type Context = { tools?: { ordinary: Definition[] }; special?: string; granted: Set<string> }
type Decision = { kind: string }

export const tools = [
  {
    tool: { type: "function", function: { name: "restart_box", description: "Restart the box.", parameters: {} } },
    handler: () => "",
    approvalPolicy: () => ({ kind: "required" }),
  },
  { tool: { type: "function", function: { name: "list_box", description: "List the box.", parameters: {} } }, handler: () => "" },
]
const RESTART = "restart_box"
const extraTools = (): Definition[] => []

export function find(toolName: string, picked?: { ordinary: Definition[] }): Definition | undefined {
  return (picked?.ordinary ?? [...tools, ...moreTools, ...extraTools()]).find((d) => d.tool.function.name === toolName)
}

// Provable: the tool's own definition decides.
export async function generic(name: string, args: { box?: string }, ctx?: Context): Promise<{ policy: Decision; granted?: boolean }> {
  const definition = find(name, ctx?.tools)
  const fallback: Decision = definition?.approvalPolicy?.(args) ?? { kind: "not_required" }
  if (!definition?.standingGrant || fallback.kind !== "required" || args.box === "none") return { policy: fallback }
  const { granted } = { granted: await definition.standingGrant(args) }
  return granted ? { policy: { kind: "not_required" }, granted } : { policy: fallback }
}
export const always = (_name: string): Decision => ({ kind: "required" })
export function loops(name: string, seen: number): Decision {
  if (seen > 3) return { kind: "required" }
  return loops(name, seen + 1)
}

// Names a tool.
export const direct = (name: string) => name === "restart_box"
export const secondParameter = (ctx: Context, name: string) => ctx.granted.size > 0 && name !== "restart_box"
export const throughHelper = (name: string) => direct(name)

// Holds something the census can't read.
export const constant = (name: string) => name === RESTART
export const alias = (name: string) => { const n = name; return n === RESTART }
export const loose = (name: string) => name == "restart_" + "box"
export const prefix = (name: string) => name.startsWith("restart_")
export const regex = (_name: string, args: { box: string }) => /^restart_/.test(args.box)
export const template = (name: string, box: { kind: string }) => ({ name, key: `restart_${box.kind}` })
export const importedList = (name: string) => IMPORTED.has(name)
export const importedHelper = (name: string) => helper(name)
export const importedCheck = (_name: string) => helper("restart_")
export const table = (name: string, ctx: Record<string, unknown>) => ctx[name]
export const runtimeList = (name: string, ctx: Context) => ctx.granted.has(name)
export const literalToMethod = (_name: string, ctx: Context) => ctx.granted.has("restart_")
export const definitionName = (name: string) => find(name)?.tool.function.name.length
export const destructuredName = (name: string) => { const { name: n } = find(name)!.tool.function; return n === "restart_" }
export const spreadCall = (...names: string[]) => names.length
export const spreadArgument = (name: string, rest: [string]) => find(...rest)?.approvalPolicy ?? name
export const destructured = ({ name }: { name: string }) => name
export const noParameters = () => ({ kind: "required" })
export const inlineCall = (_name: string, args: unknown) => ((a: unknown) => a)(args)
export const membership = (name: string) => (find(name) ? "ask" : "run")
export function twoLists(name: string): string | undefined {
  if (moreTools.find((d) => d.tool.function.name === name)) return "run"
  return find(name)?.approvalPolicy?.({}).kind
}
export const pickedTool = (name: string) => [tools[0]!].find((d) => d.tool.function.name === name)?.approvalPolicy
export const shadowed = (name: string) => { { const RESTART = 1; if (RESTART) find(name)?.approvalPolicy } return RESTART }
export const nested = { twice: (name: string) => name }
export function twice(_name: string) { return "" }
export function outer() { function twice(name: string) { return name === RESTART } return twice }
