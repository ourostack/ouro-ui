// Preload (`node --import`): every module that imports node:path gets Windows' `relative`, `sep` and, for a path that
// isn't absolute, `join` and `normalize`, so the census's tests check on any system that no backslash reaches a door's id or file. Files
// are still found: their paths are absolute, and this system's own `join` and `resolve` build those.
import { registerHooks } from "node:module";

const source = `import { isAbsolute, join as ownJoin, normalize as ownNormalize, win32 } from "node:path";
export * from "node:path";
export const { relative, sep } = win32;
export const join = (...parts) => (isAbsolute(parts[0]) ? ownJoin(...parts) : win32.join(...parts));
export const normalize = (path) => (isAbsolute(path) ? ownNormalize(path) : win32.normalize(path));`;
const windows = `data:text/javascript,${encodeURIComponent(source)}`;

registerHooks({
  resolve: (specifier, context, next) => (specifier === "node:path" && context.parentURL !== windows ? { url: windows, shortCircuit: true } : next(specifier, context)),
});
