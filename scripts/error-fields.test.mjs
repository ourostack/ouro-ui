import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { treeFiles } from "./tree.mjs";

// A floating Toolbar knows a field by the `group/field` class on its root, and test/field-contract.test.tsx checks it on each entry of its
// `fields`. This finds the components and parts that take an `error`, from their types, so a new one can't be left out there.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const folder = "registry/ouro/components/ouro/";

/** Components that take an `error` and are no field, each with why it is none. */
const notFields = {};

/** Made-up components, each `true` when it takes an `error`. */
const madeUp = {
  Inline: ["export function Inline(props: { label?: string; error?: string }) { return <p>{props.error}</p>; }", true],
  Destructured: ["export function Destructured({ error, ...rest }: { error?: ReactNode; id?: string }) { return <p {...rest}>{error}</p>; }", true],
  Required: ["export function Required(props: {\n      error:\n        | string\n        | undefined;\n}) { return <p>{props.error}</p>; }", true],
  Inherited: ["export function Inherited(props: Extended) { return <p>{props.error}</p>; }", true],
  Picked: ['export function Picked(props: Pick<Base, "error">) { return <p>{props.error}</p>; }', true],
  Omitted: ['export function Omitted(props: Omit<Extended, "label"> & { size?: number }) { return <p>{props.error}</p>; }', true],
  Mapped: ['export function Mapped(props: Partial<Record<"error" | "note", string>>) { return <p>{props.error}</p>; }', true],
  OneMode: ["export function OneMode(props: Modes) { return <p>{props.mode}</p>; }", true],
  Generic: ["export function Generic<Props extends Base>(props: Props) { return <p>{props.error}</p>; }", true],
  GenericMode: ['export function GenericMode<Props extends { mode: "a"; error?: string } | { mode: "b" }>(props: Props) { return <p>{props.mode}</p>; }', true],
  GenericPart: ['export function GenericPart<Props extends { mode: "a"; error?: string } | { mode: "b" }>(props: Props & { size?: number }) { return <p>{props.size}</p>; }', true],
  GenericHint: ['export function GenericHint<Props extends { mode: "a"; error?: { "Use failed": never } } | { mode: "b" }>(props: Props) { return <p>{props.mode}</p>; }', false],
  Arrow: ["export const Arrow = (props: Base) => <p>{props.error}</p>;", true],
  Memoed: ["export const Memoed = memo(function Memoed(props: Base) { return <p>{props.error}</p>; });", true],
  Forwarded: ["export const Forwarded = forwardRef<HTMLParagraphElement, Base>(function Forwarded(props, ref) { return <p ref={ref}>{props.error}</p>; });", true],
  Classed: ["export class Classed extends Component<Base> { override render() { return <p>{this.props.error}</p>; } }", true],
  Listed: ["function Listed(props: Base) { return <p>{props.error}</p>; }\nexport { Listed };", true],
  Hinted: ['export function Hinted(props: { failed?: boolean; error?: { "Use failed": never } }) { return <p>{String(props.failed)}</p>; }', false],
  Never: ["export function Never(props: { failed?: boolean; error?: never }) { return <p>{String(props.failed)}</p>; }", false],
  Dropped: ['export function Dropped(props: Omit<Base, "error">) { return <p>{props.label}</p>; }', false],
  Named: ["export function Named(props: { errorText?: string; onError?: () => void }) { return <p>{props.errorText}</p>; }", false],
  Nested: ["export function Nested(props: { labels?: { error?: string } }) { return <p>{props.labels?.error}</p>; }", false],
  Hidden: ["function Hidden(props: Base) { return <p>{props.error}</p>; }\nexport const useHidden = () => <Hidden />;", false],
};
const madeUpHead = `import { Component, forwardRef, memo, type ReactNode } from "react";
interface Base { label?: string; error?: string | string[] | undefined }
interface Extended extends Base { name?: string }
type Modes = { mode: "a"; error?: ReactNode } | { mode: "b"; error?: { "Use mode a": never } };
`;
const inMadeUp = (name) => join(root, folder, `made-up/${name}.tsx`);
const madeUpFile = inMadeUp("made-up-parts");

/** Made-up default exports, one to a file, each with the names it is found by: its own, or else its file's. */
const madeUpDefaults = {
  "named-default": ["export default function Defaulted(props: Base) { return <p>{props.error}</p>; }", ["Defaulted"]],
  "memo-default": ["export default memo(function Inner(props: Base) { return <p>{props.error}</p>; });", ["MemoDefault"]],
  "ref-default": ["export default forwardRef<HTMLParagraphElement, Base>((props, ref) => <p ref={ref}>{props.error}</p>);", ["RefDefault"]],
  "arrow-default": ["export default (props: Base) => <p>{props.error}</p>;", ["ArrowDefault"]],
  "function-default": ["export default function (props: Base) { return <p>{props.error}</p>; }", ["FunctionDefault"]],
  "class-default": ["export default class extends Component<Base> { override render() { return <p>{this.props.error}</p>; } }", ["ClassDefault"]],
  "const-default": ["const Held = memo((props: Base) => <p>{props.error}</p>);\nexport default Held;", ["Held"]],
  "memo-plain": ["export default memo(function Inner(props: { label?: string }) { return <p>{props.label}</p>; });", []],
  "ref-plain": ["export default forwardRef<HTMLParagraphElement, { label?: string }>((props, ref) => <p ref={ref}>{props.label}</p>);", []],
  "arrow-plain": ["export default (props: { label?: string }) => <p>{props.label}</p>;", []],
  "function-plain": ["export default function (props: { label?: string }) { return <p>{props.label}</p>; }", []],
  "class-plain": ["export default class extends Component<{ label?: string }> { override render() { return <p>{this.props.label}</p>; } }", []],
  "use-named": ["export default function useNamed(options: Base) { return options.error; }", []],
  "use-unnamed": ["export default (options: Base) => options.error;", []],
};
const madeUpSources = new Map([
  [madeUpFile, madeUpHead + Object.values(madeUp).map(([source]) => source).join("\n")],
  ...Object.entries(madeUpDefaults).map(([name, [source]]) => [inMadeUp(name), madeUpHead + source]),
]);

const files = treeFiles(join(root, folder)).filter((file) => file.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(file)).map((file) => join(root, folder, file));

const config = ts.getParsedCommandLineOfConfigFile(join(root, "tsconfig.json"), {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic: ({ messageText }) => assert.fail(ts.flattenDiagnosticMessageText(messageText, "\n")),
});
const host = ts.createCompilerHost(config.options);
const { getSourceFile, fileExists, readFile } = host;
host.fileExists = (path) => madeUpSources.has(path) || fileExists.call(host, path);
host.readFile = (path) => madeUpSources.get(path) ?? readFile.call(host, path);
host.getSourceFile = (path, target, ...rest) =>
  madeUpSources.has(path) ? ts.createSourceFile(path, madeUpSources.get(path), target, true) : getSourceFile.call(host, path, target, ...rest);
const program = ts.createProgram([...files, ...madeUpSources.keys()], config.options, host);
const checker = program.getTypeChecker();

/** A type nothing can be assigned to: `never`, or a hint whose only properties are `never` (`{ "Use failed": never }`). */
const isHint = (type) => {
  if (type.flags & ts.TypeFlags.Never) return true;
  const properties = type.flags & ts.TypeFlags.Object ? checker.getPropertiesOfType(type) : [];
  return properties.length > 0 && properties.every((property) => checker.getTypeOfSymbol(property).flags & ts.TypeFlags.Never);
};
/** Whether any mode of the props has an `error` that can be passed. Generic props are read as the type they are limited to. */
const takesError = (props) => {
  const limit = checker.getBaseConstraintOfType(props) ?? props;
  return (limit.isUnion() ? limit.types : [limit]).some((mode) => {
    const error = checker.getPropertyOfType(checker.getApparentType(mode), "error");
    return error !== undefined && !isHint(checker.getNonNullableType(checker.getTypeOfSymbol(error)));
  });
};
/** What to call a default export with no name of its own: `rating.tsx` holds Rating, and `use-rating.tsx` the hook useRating. */
const nameOf = (file) => {
  const name = basename(file, ".tsx").replace(/(?:^|-)([a-z])/g, (_, letter) => letter.toUpperCase());
  return name.replace(/^Use(?=[A-Z])/, "use");
};

/** The components `file` exports, parts included, whose props have an `error` that can be passed. */
function takingError(file) {
  const source = program.getSourceFile(file);
  const exported = checker.getSymbolAtLocation(source);
  return (exported ? checker.getExportsOfModule(exported) : []).flatMap((entry) => {
    const symbol = entry.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(entry) : entry;
    const name = entry.name === "default" ? (symbol.valueDeclaration?.name?.text ?? nameOf(file)) : entry.name;
    if (!(symbol.flags & ts.SymbolFlags.Value) || /^[a-z]/.test(name)) return [];
    const type = checker.getTypeOfSymbolAtLocation(symbol, source);
    const props = [
      ...type.getCallSignatures().map(({ parameters }) => parameters[0]),
      ...type.getConstructSignatures().map((signature) => checker.getPropertyOfType(signature.getReturnType(), "props")),
    ].filter(Boolean);
    return props.some((prop) => takesError(checker.getTypeOfSymbol(prop))) ? [name] : [];
  });
}

test("a component or part that takes an error is found however it is written and exported, one by one in a file, and a hint isn't a prop", () => {
  const expected = Object.keys(madeUp).filter((name) => madeUp[name][1]);
  assert.deepEqual(takingError(madeUpFile).sort(), expected.sort());
  assert.deepEqual(Object.fromEntries(Object.keys(madeUpDefaults).map((name) => [name, takingError(inMadeUp(name))])),
    Object.fromEntries(Object.entries(madeUpDefaults).map(([name, [, found]]) => [name, found])));
});

test("every component that takes an error has the mark on its root checked as a field's, or says why it is no field", () => {
  const contract = "test/field-contract.test.tsx";
  let fields;
  ts.createSourceFile(contract, readFileSync(join(root, contract), "utf8"), ts.ScriptTarget.Latest).forEachChild((statement) => {
    if (!ts.isVariableStatement(statement)) return;
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (name.text === "fields" && ts.isObjectLiteralExpression(initializer)) fields = initializer.properties.map((property) => property.name.text);
    }
  });
  assert.ok(files.length > 100);
  assert.deepEqual(Object.keys(notFields).filter((name) => !notFields[name].trim()), [], "say why it is no field");
  assert.deepEqual([...new Set(files.flatMap(takingError))].sort(), [...fields, ...Object.keys(notFields)].sort(), `add it to fields in ${contract}, or to notFields here with why`);
});
