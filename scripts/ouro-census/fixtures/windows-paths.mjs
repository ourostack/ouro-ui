// Preload (`node --import`): every module that imports node:path gets Windows' `relative` and `sep`, so the walkers'
// tests check on any system that no backslash reaches a door's id or file. Files are still found with this system's
// own `join` and `resolve`.
import { registerHooks } from "node:module";

const windows = `data:text/javascript,${encodeURIComponent('import { win32 } from "node:path"; export * from "node:path"; export const relative = win32.relative; export const sep = win32.sep;')}`;

registerHooks({
  resolve: (specifier, context, next) => (specifier === "node:path" && context.parentURL !== windows ? { url: windows, shortCircuit: true } : next(specifier, context)),
});
