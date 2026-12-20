import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * The properties beyond transform and opacity each component may animate, by its `data-ouro` name. Each file
 * scripts/layout-animation-allowed.json lists keeps the properties its entries name; a component gets them when its
 * runtime files import that file, directly or through another registry file. The source rules hold each kept class to
 * its file, so Feel and the source rules read one list.
 */
export function layoutAllowances(root: string): Record<string, string[]> {
  const list: Record<string, Record<string, string>> = JSON.parse(readFileSync(join(root, "scripts/layout-animation-allowed.json"), "utf8"));
  const camel = (word: string) => word.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  // `transition-[a,b]`, `[transition:a_duration_easing,b_…]`, or `style.transition:a` and `animate():a`.
  const properties = (entry: string) => {
    const list = /transition-\[([^\]]+)\]/.exec(entry)?.[1] ?? /\[transition:([^\]]+)\]/.exec(entry)?.[1] ?? /:([a-z-]+)$/.exec(entry)?.[1];
    if (!list) throw new Error(`scripts/layout-animation-allowed.json: "${entry}" names no transition Feel can read. Fix: write it as transition-[property], [transition:property_…] or <where>:property.`);
    return list.split(",").map((part) => camel(part.split("_")[0]!));
  };
  const kept = new Map(Object.entries(list).map(([file, entries]) => [resolve(root, file), Object.keys(entries).flatMap(properties)]));
  const isFile = (path: string) => { try { return statSync(path).isFile(); } catch { return false; } };
  const imports = new Map<string, string[]>();
  const importsOf = (file: string): string[] => {
    let found = imports.get(file);
    if (found) return found;
    found = [];
    imports.set(file, found);
    // A type-only import (`import type`, or braces of `type` names only) brings in no runtime code, and so no animation.
    for (const [, kind, names, path] of readFileSync(file, "utf8").matchAll(/^\s*(?:import|export)\s+(type\s+)?([^;]*?)\s*from\s+["']@\/(registry\/ouro\/[^"']+)["']/gm)) {
      if (kind || /^\{[^}]*\}$/.test(names!) && names!.slice(1, -1).split(",").map((name) => name.trim()).filter(Boolean).every((name) => name.startsWith("type "))) continue;
      const target = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"].map((suffix) => resolve(root, path + suffix)).find(isFile);
      if (target) found.push(target);
    }
    return found;
  };
  const reach = (start: string[]) => {
    const seen = new Set<string>();
    const queue = [...start];
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...importsOf(file));
    }
    return seen;
  };
  const components = join(root, "registry/ouro/components/ouro");
  const allowed: Record<string, string[]> = {};
  const reached = new Set<string>();
  for (const folder of readdirSync(components, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
    const dir = join(components, folder.name);
    const runtime = readdirSync(dir).filter((file) => /\.tsx?$/.test(file) && !/\.(test|test-d|stories|spec)\.tsx?$/.test(file) && !/\.[a-z]+\.test\.tsx?$/.test(file)).map((file) => join(dir, file));
    const files = [...reach(runtime)].filter((file) => kept.has(file));
    const properties = new Set(files.flatMap((file) => kept.get(file)!));
    if (!properties.size) continue;
    const names = new Set(runtime.flatMap((file) => [...readFileSync(file, "utf8").matchAll(/data-ouro"?\s*[=:]\s*"([a-z][a-z0-9-]*)"/g)].map(([, name]) => name!)));
    for (const name of names) allowed[name] = [...new Set([...(allowed[name] ?? []), ...properties])];
    if (names.size) for (const file of files) reached.add(file);
  }
  for (const file of kept.keys()) {
    const path = file.slice(resolve(root).length + 1);
    if (!reached.has(file)) throw new Error(`scripts/layout-animation-allowed.json: ${path} keeps an animation no component's data-ouro root reaches, so Feel would judge it nowhere. Fix: remove the entry, or name the component's root with data-ouro.`);
  }
  return allowed;
}
