import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

/** Stands in for every content hash in a built file, as long as a hash, so a renamed chunk measures the same. */
const PLACEHOLDER = "________";

/**
 * The content hashes in a build's file names (`name-<hash>.js`): Vite's eight characters before the extension. A chunk
 * names the chunks it imports by those file names, so one module's change renames every chunk that imports it.
 */
export function assetHashes(files: Iterable<string>): string[] {
  return [...new Set([...files].flatMap((file) => /-([\w-]{8})\.[a-z0-9]+$/i.exec(file)?.[1] ?? []))];
}

/**
 * A built file's gzip size with every content hash in it replaced by one placeholder. Without that, a module that changes
 * by a few bytes renames itself in each chunk that imports it, and the new names compress differently: noise several times
 * the change's own cost over the voyage's first load (ourostack/ouro-ui#1276), so a ceiling near its limit failed at random. Measured this way, a rename costs nothing and the count moves only with what the code is.
 */
export function stableGzip(source: string, hashes: readonly string[]): number {
  const unversioned = source.replace(RELEASE_TAG, RELEASE_PLACEHOLDER);
  if (hashes.length === 0) return gzipSync(unversioned).byteLength;
  const pattern = new RegExp(hashes.join("|"), "g");
  return gzipSync(unversioned.replace(pattern, PLACEHOLDER)).byteLength;
}

/** A release tag baked into a build (`ouro-base#v1.3.721` in dev.ts), which every release pin changes by digits alone. */
export const RELEASE_TAG = /#v\d+\.\d+\.\d+/g;

/** Stands in for a release tag, so a pin to a new release measures the same as the one before it. */
export const RELEASE_PLACEHOLDER = "#v0.0.0";

/** The hashes of every file the site's build wrote to its `assets` folder. */
export function distHashes(dist = "site/dist"): string[] {
  return assetHashes(readdirSync(resolve(dist, "assets")));
}

/** A file in the site's build, measured with stableGzip. */
export function distGzip(file: string, hashes: readonly string[], dist = "site/dist"): number {
  return stableGzip(readFileSync(resolve(dist, file), "utf8"), hashes);
}

/** A module in the build's manifest (`.vite/manifest.json`). */
export interface BuildEntry {
  file: string;
  src?: string;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
}

/**
 * The JavaScript a page needs before it is interactive: the client entry's static closure and its
 * page module's (site/src/app.tsx loads the module after the first paint, then hydrates).
 */
export function initialFiles(manifest: Record<string, BuildEntry>, kind: "voyage" | "docs"): string[] {
  const entry = Object.entries(manifest).find(([key, value]) => key === "index.html" && value.isEntry);
  if (!entry) throw new Error("No production client entry in the build manifest");
  const files = new Set<string>();
  const visit = (key: string) => {
    const item = manifest[key];
    if (!item) throw new Error(`Missing build manifest dependency: ${key}`);
    if (files.has(item.file)) return;
    files.add(item.file);
    for (const dependency of item.imports ?? []) visit(dependency);
  };
  visit(entry[0]);
  visit(`src/pages/${kind}.tsx`);
  return [...files].sort();
}
