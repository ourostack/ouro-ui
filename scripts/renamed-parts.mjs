// A part's `data-slot` is a name apps style and test against (docs/guides/part-names.md), so one
// that disappears from a component breaks them with no error. The release note check calls this:
// each name a component's source loses must be given, with its new name or as removed, on a line
// the pull request adds to changes/ and on one it adds to UPGRADING.md. A name is compared with the
// same component's own names: another component that keeps a part of the same name doesn't count.
// It reads text, since the check's job installs nothing.

const componentFile = /^registry\/ouro\/components\/ouro\/([^/]+)\/[^/]+\.tsx?$/;
const libFile = /^registry\/ouro\/lib\/ouro\/([^/]+)\.tsx?$/;
const testOrStory = /\.(test|test-d|stories)\.tsx?$/;

/** The component a shipped file belongs to: its folder's name, or a lib file's own; null for any other file. */
export function componentOf(path) {
  if (testOrStory.test(path)) return null;
  return (componentFile.exec(path) ?? libFile.exec(path))?.[1] ?? null;
}

const withoutComments = (text) => text.replace(/^[ \t]*\{?\/\*[\s\S]*?\*\//gm, "").replace(/^[ \t]*\/\/.*$/gm, "");

/** Every part name a file's source writes: a `data-slot` attribute or property, a `dataset`'s `slot`, or a Field owner's `data`. */
export function slotNames(text) {
  const names = new Set();
  const source = withoutComments(text ?? "");
  // `[data-slot="x"]` is a selector, which names nothing.
  for (const [, name] of source.matchAll(/(?<!\[)\bdata-slot"?\s*[=:]\s*"([^"]+)"/g)) names.add(name);
  for (const [, expression] of source.matchAll(/(?<!\[)\bdata-slot"?\s*(?:=\s*\{|:\s)([^{}\n]*)/g)) {
    for (const [, name] of expression.replace(/[=!]==?\s*"[^"]*"/g, "").matchAll(/"([^"]+)"/g)) if (!name.startsWith("data-")) names.add(name);
  }
  for (const [, name] of source.matchAll(/\bdataset(?:\.slot\s*=|,\s*\{[^{}]*?\bslot:)\s*"([^"]+)"/g)) names.add(name);
  for (const [, name] of source.matchAll(/\bname:\s*"[^"]+",\s*data:\s*"([^"]+)"/g)) names.add(name);
  return names;
}

/** The ends of the names a shared layout gives whichever component draws it: `` data-slot={`${slot}-icon`} `` gives `-icon`. */
const sharedEnds = (text) => [...withoutComments(text ?? "").matchAll(/\bdata-slot=\{`\$\{slot\}([^`$]*)`\}/g)].map(([, end]) => end);
/** The starts a component passes to a shared layout: `slot="alert"` gives `alert`. */
const sharedStarts = (text) => [...withoutComments(text ?? "").matchAll(/(?<=\s)slot="([^"]+)"/g)].map(([, start]) => start);

/** The lib/ouro files a component's source imports, by name. */
const libImports = (text) => [...withoutComments(text ?? "").matchAll(/["']@\/registry\/ouro\/lib\/ouro\/([^/"']+)["']/g)].map(([, name]) => name);

/** The names each component lost: `[{ component, lost, now }]`. `files` holds every runtime file of every component, since a shared layout's names belong to the components that draw it. */
export function lostNames(files) {
  const components = new Map();
  for (const side of ["before", "after"]) {
    const ends = files.filter(({ path }) => componentOf(path) !== null).flatMap((file) => sharedEnds(file[side]));
    for (const file of files) {
      const component = componentOf(file.path);
      if (component === null) continue;
      const entry = components.get(component) ?? { before: new Set(), now: new Set() };
      const names = entry[side === "before" ? "before" : "now"];
      for (const name of slotNames(file[side])) names.add(name);
      for (const start of sharedStarts(file[side])) for (const end of ends) names.add(`${start}${end}`);
      components.set(component, entry);
    }
  }
  // A part moved into a lib file the component imports is still on its page.
  for (const file of files) {
    const component = componentOf(file.path);
    if (component === null) continue;
    for (const lib of libImports(file.after)) {
      for (const shared of files) {
        if (libFile.exec(shared.path)?.[1] !== lib || componentOf(shared.path) === component) continue;
        const had = slotNames(shared.before);
        for (const name of slotNames(shared.after)) if (!had.has(name)) components.get(component).now.add(name);
      }
    }
  }
  return [...components]
    .map(([component, { before, now }]) => ({ component, lost: [...before].filter((name) => !now.has(name)).sort(), now }))
    .filter(({ lost }) => lost.length > 0);
}

const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Whether a line names the component and says what became of the name: `` `old` … `new` `` with a name the component has now, or `` `old` `` and "removed". */
function announces(line, component, name, now) {
  if (!plain(line.replace(/`[^`]*`/g, " ")).includes(plain(component))) return false;
  const [, ...after] = line.split(`\`${name}\``);
  return after.some((rest) => {
    const next = /^[^`]{1,40}`([^`]+)`/.exec(rest);
    return (next !== null && now.has(next[1])) || /^(?:,? (?:and )?`[^`]+`)*[^`.]{0,40}\bremoved\b/.test(rest);
  });
}

/** What is wrong, one line for each component and file. `added` is `{ changes, upgrading }`, the lines the pull request adds to each. */
export function renamedPartProblems({ files, added }) {
  const places = [
    ["changes/", added.changes],
    ["UPGRADING.md", added.upgrading],
  ];
  return lostNames(files).flatMap(({ component, lost, now }) =>
    places.flatMap(([place, lines]) => {
      const silent = lost.filter((name) => !lines.some((line) => announces(line, component, name, now)));
      if (silent.length === 0) return [];
      return [
        `${component} no longer has the part name(s) ${silent.join(", ")}, which apps style and test against, and no line added to ${place} says so. Fix: keep the name, or add a "- " line to ${place} that names the component and gives each old name with its new one ("Hero: \`title\` is now \`hero-title\`") or says it was removed ("Hero: \`title\` was removed").`,
      ];
    }),
  );
}
