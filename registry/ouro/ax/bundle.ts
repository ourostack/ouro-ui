export { bundleText, tailLines, writeBundle };
export type { BundleOptions, BundleParts };

// The export list comes first because the shadcn CLI drops comments before a file's
// first statement, which would take the JSDoc below with it.

import { isPersonKey, isSecretKey, leaks, redactEntries, redactLine, redactText, type RedactOptions } from "./redact.ts";

/**
 * A diagnostics bundle: one JSON file a doctor writes for an agent to read or attach, the agent's version of a desktop
 * app's "get logs" menu item. Every string in it is redacted first (ax-redact), and the whole text is checked for
 * anything shaped like a token, an id or an address. A bundle that still holds one says so first, under `notRedacted`,
 * and its file's name ends in `not-fully-redacted`, for whoever would send it on.
 *
 * @claim "Every string in it is redacted first" registry/ouro/ax/bundle.test.mts verify:testExists(registry/ouro/ax/bundle.test.mts::bundleText redacts the facts and every log line, and keeps the tool's own words)
 * @claim "A bundle that still holds one says so first" registry/ouro/ax/bundle.test.mts verify:testExists(registry/ouro/ax/bundle.test.mts::a bundle that still holds a secret's shape after redaction is written, and says so first and in its name)
 * @example
 * const file = writeBundle(
 *   { facts: { tool: "notes doctor", verdict: report.verdict, rows: report.rows }, logs: { service: tailLines(logFile, 300) } },
 *   { dir: logsDir, prefix: "notes-doctor", at: Date.now(), home: os.homedir() },
 * );
 */
interface BundleParts {
  /**
   * The tool's own facts, as plain JSON: its strings and keys go through `redactText`, a secret key's value becomes
   * `[redacted]` and a person's (`name`, `email`, `account` and the like) `[text]`.
   */
  facts: Record<string, unknown>;
  /** Log lines by source ("service", "engine"), which go through `redactLine`. */
  logs: Record<string, readonly string[]>;
}

/** The parts of Node's `fs` and `path` a bundle uses, typed here so the file typechecks in an app without Node's types. */
interface NodeFiles {
  fs: {
    mkdirSync(path: string, options: { recursive: true; mode: number }): unknown;
    writeFileSync(path: string, data: string, options: { mode: number; flag: "wx" }): void;
    openSync(path: string, flags: "r"): number;
    fstatSync(fd: number): { size: number };
    readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number;
    closeSync(fd: number): void;
  };
  join(...parts: string[]): string;
}

/** Node's own modules, read when a bundle is written rather than imported, so a web app can install this item. */
function node(): NodeFiles {
  const proc = (globalThis as unknown as { process: { getBuiltinModule(id: string): unknown } }).process;
  return { fs: proc.getBuiltinModule("node:fs") as NodeFiles["fs"], join: (proc.getBuiltinModule("node:path") as { join: NodeFiles["join"] }).join };
}

/** `home` becomes `~`, and `rules` are the app's own shapes (ax-redact). */
type BundleOptions = RedactOptions;

/** Strings and keys redacted as text, a secret key's value as "[redacted]" and a person's as "[text]". */
function textDeep(v: unknown, opts: BundleOptions, key: string): unknown {
  if (typeof v === "string") return isSecretKey(key) ? "[redacted]" : isPersonKey(key) ? "[text]" : redactText(v, opts);
  if (Array.isArray(v)) return v.map((x) => textDeep(x, opts, key));
  if (v && typeof v === "object") return redactEntries(v, (x, k) => textDeep(x, opts, k), opts);
  return v;
}

/** The keys and strings in a JSON value, unescaped, for `leaks` to read as they are. */
function stringsOf(v: unknown): string[] {
  if (typeof v === "string") return [v];
  return Object.entries(v ?? {}).flatMap(([k, x]) => [k, ...stringsOf(x)]);
}

/**
 * The bundle's text, redacted. When anything shaped like a secret is left, `notRedacted` comes first and names the shapes;
 * a rule for that shape in `rules` takes it out.
 *
 * @claim "`notRedacted` comes first and names the shapes" registry/ouro/ax/bundle.test.mts verify:testExists(registry/ouro/ax/bundle.test.mts::a bundle that still holds a secret's shape after redaction is written, and says so first and in its name)
 * @example
 * const text = bundleText({ facts: { verdict: "failed" }, logs: { service: ["signed in as jordan@contoso.com"] } });
 * // logs.service is ["signed in as [email]"]
 */
function bundleText(parts: BundleParts, opts: BundleOptions = {}): string {
  return redactBundle(parts, opts).text;
}

/** The bundle's text, and whether anything shaped like a secret is left in it. */
function redactBundle(parts: BundleParts, opts: BundleOptions): { text: string; left: boolean } {
  const facts = redactEntries(parts.facts, (x, k) => textDeep(x, opts, k), opts);
  const logs = Object.fromEntries(Object.entries(parts.logs).map(([source, lines]) => [source, lines.map((line) => redactLine(line, opts))]));
  // Each part is read unescaped: in the JSON text a Windows path's backslashes are doubled, and no rule would see it.
  const left = [["the facts", stringsOf(facts)] as const, ...Object.entries(logs).map(([source, lines]) => [`the ${source} log`, lines.flatMap((line) => stringsOf(tryJson(line)))] as const)]
    .map(([part, strings]) => [part, leaks(strings.join("\n"), opts)] as const)
    .filter(([, shapes]) => shapes.length);
  const said = left.map(([part, shapes]) => `${part}: ${shapes.join(", ")}`).join("; ");
  const note = left.length ? { notRedacted: `Still here, shaped like a secret: ${said}. Take it out before you send this file on.` } : {};
  return { text: `${JSON.stringify({ ...note, ...facts, ...note, logs }, null, 2)}\n`, left: left.length > 0 };
}

/** A JSON line as its value, so its strings are read unescaped; any other line as it is. */
function tryJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return line;
  }
}

/**
 * Writes the bundle into `dir` as `<prefix>-<time>.json`, or `<prefix>-<time>-not-fully-redacted.json`, readable by
 * this user only, never over an existing file, and returns its path for the tool to print.
 *
 * @claim "readable by this user only, never over an existing file" registry/ouro/ax/bundle.test.mts verify:testExists(registry/ouro/ax/bundle.test.mts::writeBundle writes a redacted file only this user can read, named by its time, and never over another)
 * @example
 * const file = writeBundle(parts, { dir: logsDir, prefix: "notes-doctor", at: Date.now(), home: os.homedir() });
 * stdout.write(`Bundle, for an agent to read or attach:\n  ${file}\n`);
 */
function writeBundle(parts: BundleParts, { dir, prefix, at, ...opts }: BundleOptions & { dir: string; prefix: string; at: number }): string {
  const { text, left } = redactBundle(parts, opts);
  const { fs, join } = node();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `${prefix}-${new Date(at).toISOString().replace(/[:.]/g, "-")}${left ? "-not-fully-redacted" : ""}.json`);
  fs.writeFileSync(file, text, { mode: 0o600, flag: "wx" });
  return file;
}

/**
 * The last `n` lines of a file, reading at most `maxBytes` from its end, without blank lines; none when it isn't there.
 *
 * @claim "reading at most `maxBytes` from its end" registry/ouro/ax/bundle.test.mts verify:testExists(registry/ouro/ax/bundle.test.mts::tailLines reads the last lines from the end of a file, drops a line cut in half, and gives none for a missing file)
 * @example
 * tailLines(`${logsDir}/service.log`, 300); // the service log's last 300 lines
 */
function tailLines(file: string, n: number, maxBytes = 256 * 1024): string[] {
  if (n <= 0) return [];
  const { fs } = node();
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return [];
  }
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, maxBytes);
    const buf = new Uint8Array(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = new TextDecoder().decode(buf).split(/\r?\n/);
    // A first line cut by maxBytes is part of a line: dropped.
    if (len < size) lines.shift();
    return lines.filter((line) => line.trim()).slice(-n);
  } finally {
    fs.closeSync(fd);
  }
}
