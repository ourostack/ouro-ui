import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { treeFiles } from "./tree.mjs";

// A floating Toolbar knows a field by the mark on its root, and test/field-contract.test.tsx checks the mark on each entry of its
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
const madeUpFile = join(root, folder, "made-up/made-up-parts.tsx");
const madeUpSource = `import { Component, forwardRef, memo, type ReactNode } from "react";
interface Base { label?: string; error?: string | string[] | undefined }
interface Extended extends Base { name?: string }
type Modes = { mode: "a"; error?: ReactNode } | { mode: "b"; error?: { "Use mode a": never } };
${Object.values(madeUp).map(([source]) => source).join("\n")}
export default function Defaulted(props: Base) { return <p>{props.error}</p>; }
`;

const files = treeFiles(join(root, folder)).filter((file) => file.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(file)).map((file) => join(root, folder, file));

const config = ts.getParsedCommandLineOfConfigFile(join(root, "tsconfig.json"), {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic: ({ messageText }) => assert.fail(ts.flattenDiagnosticMessageText(messageText, "\n")),
});
const host = ts.createCompilerHost(config.options);
const { getSourceFile, fileExists, readFile } = host;
host.fileExists = (path) => path === madeUpFile || fileExists.call(host, path);
host.readFile = (path) => (path === madeUpFile ? madeUpSource : readFile.call(host, path));
host.getSourceFile = (path, target, ...rest) => (path === madeUpFile ? ts.createSourceFile(path, madeUpSource, target, true) : getSourceFile.call(host, path, target, ...rest));
const program = ts.createProgram([...files, madeUpFile], config.options, host);
const checker = program.getTypeChecker();

/** A type nothing can be assigned to: `never`, or a hint whose only properties are `never` (`{ "Use failed": never }`). */
const isHint = (type) => {
  if (type.flags & ts.TypeFlags.Never) return true;
  const properties = type.flags & ts.TypeFlags.Object ? checker.getPropertiesOfType(type) : [];
  return properties.length > 0 && properties.every((property) => checker.getTypeOfSymbol(property).flags & ts.TypeFlags.Never);
};
const takesError = (props) =>
  (props.isUnion() ? props.types : [props]).some((mode) => {
    const error = checker.getPropertyOfType(checker.getApparentType(mode), "error");
    return error !== undefined && !isHint(checker.getNonNullableType(checker.getTypeOfSymbol(error)));
  });

/** The components `file` exports, parts included, whose props have an `error` that can be passed. */
function takingError(file) {
  const source = program.getSourceFile(file);
  const exported = checker.getSymbolAtLocation(source);
  return (exported ? checker.getExportsOfModule(exported) : []).flatMap((entry) => {
    const symbol = entry.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(entry) : entry;
    const name = entry.name === "default" ? (symbol.valueDeclaration?.name?.text ?? "default") : entry.name;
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
  assert.deepEqual(takingError(madeUpFile).sort(), [...expected, "Defaulted"].sort());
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
  assert.deepEqual([...new Set(files.flatMap(takingError))].sort(), [...fields, ...Object.keys(notFields)].sort(), `add it to fields in ${contract}, or to notFields here with why`);
});
