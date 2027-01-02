import { openDatabase, result } from "@/registry/ouro/lib/ouro/app-database";

export interface CrashReportsOptions {
  /** The app's name, such as `"door"`. Its reports and its off switch are saved under it on this device. */
  app: string;
  /** Your own server's address for reports. They come as a `POST` of JSON. */
  address: string;
  /** The version a person would know, such as `"1.4"`. */
  appVersion: string;
  /** Which build it is, if the version doesn't say. */
  buildNumber?: string;
  /** The name of the saved setting that turns reports off while it's `true`. */
  offSetting?: string;
}

export interface CrashReports {
  /** Keeps a report of an error the app caught itself, such as a start that failed. */
  report: (error: unknown) => void;
  /** Whether the person turned reports off on this device. */
  isOff: () => Promise<boolean>;
  /** Saves the person's choice. Turning them off also deletes what waits. It rejects when the browser can't save. */
  setOff: (off: boolean) => Promise<void>;
  /** Stops listening. */
  stop: () => void;
}

interface Frame { function?: string; file?: string; line?: number; column?: number; offset?: number }

const MOST_FRAMES = 64;
const MOST_LETTERS = 16_000;
const MOST_WAITING = 50;
const MOST_CAUSES = 20;
const waiting = () => IDBKeyRange.bound("crash:", "crash;");

/** What a browser calls a file, a network or a wait that failed, which isn't the code's fault. */
const NOT_OURS = new Set(["AbortError", "NetworkError", "TimeoutError", "QuotaExceededError"]);
/** A failed request is a plain TypeError, and only its words say so. Chrome's, then Firefox's, then Safari's. */
const NO_NETWORK = /^(?:Failed to fetch|network error|NetworkError when attempting|error loading dynamically imported module|Error in input stream|Load failed|Importing a module script failed|The network connection was lost|Could not connect to the server|A server with the specified hostname could not be found|The Internet connection appears to be offline)/;
const EXTENSION = /^(?:[a-z-]+-extension|webkit-masked-url):/;

const BROWSERS: [RegExp, string][] = [
  [/ Edg(?:A|iOS)?\/(\d+)/, "Edge"], [/ OPR\/(\d+)/, "Opera"], [/ SamsungBrowser\/(\d+)/, "Samsung Internet"],
  [/ (?:Firefox|FxiOS)\/(\d+)/, "Firefox"], [/ (?:Chrome|CriOS)\/(\d+)/, "Chrome"], [/ Version\/(\d+)\S* .*Safari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/Android/, "Android"], [/iPhone|iPad/, "iOS"], [/Windows/, "Windows"], [/CrOS/, "ChromeOS"], [/Mac OS X/, "macOS"], [/Linux/, "Linux"],
];

/** Such as "Chrome 140, Android". The whole user agent would say more about the person's device than a fix needs. */
function browser(agent: string): string {
  const [found, name] = BROWSERS.map(([mark, each]) => [mark.exec(agent), each] as const).find(([match]) => match) ?? [null, "Another browser"];
  const system = SYSTEMS.find(([mark]) => mark.test(agent))?.[1];
  return [found ? `${name} ${found[1]}` : name, system].filter(Boolean).join(", ");
}

/** The lines that say where, without the error's message, which can hold lines of its own. */
function steps(error: Error): { name: string | undefined; place: string }[] {
  let stack = error.stack!;
  const message = stack.indexOf(error.message);
  if (error.message && /^.*: $/.test(stack.slice(0, message))) stack = stack.slice(message + error.message.length);
  const lines = stack.trimEnd().split("\n");
  // Chrome's lines begin with "at", and only the last of them are the stack.
  const start = lines.findLastIndex((line) => !/^\s+at /.test(line)) + 1;
  // Chrome begins with the error's name and message even when no step follows. A message can look like a step of Firefox's or Safari's.
  if (start === lines.length && !/^(?!.*: ).*@|^\w+ code$/.test(lines[0]!)) return [];
  const found = start < lines.length
    ? lines.slice(start).map((line) => /at (?:async )?(?:(.+?) \((.*)\)|(.+))$/.exec(line))
    : lines.map((line) => /(.*?)@(.*(?::\d+|:0x[0-9a-f]+|\[\w+ code\]|wasm-function\[\d+\]))$/.exec(line));
  return found.flatMap((match) => match ? [{ name: match[1], place: (match[2] ?? match[3])! }] : []);
}

function frame({ name, place }: { name: string | undefined; place: string }): Frame {
  const at = /^(?:(.+?):)?(?:(\d+):(\d+)|(wasm-function\[\d+\])(?::0x([0-9a-f]+))?)$/.exec(place);
  // Safari calls a WebAssembly function with no name by its number. Chrome adds the key a function was found under, which can be somebody's own word.
  const known = /^\d*$/.test(name ?? "") ? at?.[4] : name!.replace(/ \[as .*/, "").replace(/^Object\..*/, "Object");
  const called = known?.replace(/[/#\r\n\u2028\u2029]|: /g, "_").slice(0, 300);
  // Only a script's own name: a page's address can hold a code, and a script inside the page has the page's address.
  const file = at?.[1] && /[^/]+\.(?:[cm]?[jt]sx?|wasm)$/.exec(at[1].split(/[?#]/, 1)[0]!)?.[0].replace(/[^\w.$+-]/g, "_").slice(0, 200);
  return {
    ...called && { function: called },
    ...file && { file },
    ...at?.[2] && { line: Number(at[2]), column: Number(at[3]) },
    ...at?.[5] && { offset: parseInt(at[5], 16) },
  };
}

/** What kind of error it was and where, or null when nothing in the app's own code stopped. */
function read(error: unknown): { exceptionType: string; frames: Frame[] } | null {
  let first = error;
  for (let count = 0; count < MOST_CAUSES; count += 1) {
    if (first === null || first === undefined) return null;
    const { name, message, cause } = first as Partial<Error>;
    if (NOT_OURS.has(name!) || (name === "TypeError" && NO_NETWORK.test(message!))) return null;
    if (first instanceof AggregateError && first.errors.length > 0 && first.errors.every((each) => read(each) === null)) return null;
    if (!(cause instanceof Error)) break;
    first = cause;
  }
  // Anything can be thrown, and the name of what isn't an error can be a person's.
  const thrown = first instanceof Error ? first : undefined;
  const { constructor } = first as object;
  const exceptionType = [thrown?.name, typeof constructor === "function" && constructor.name].find((each) => typeof each === "string" && /^[\w.$]{1,200}$/.test(each)) || "Error";
  const taken = typeof thrown?.stack === "string" ? steps(thrown) : [];
  // The browser's own steps, such as JSON.parse, have no address.
  if (EXTENSION.test(String(taken.find(({ place }) => place.includes(":"))?.place))) return null;
  return { exceptionType, frames: taken.slice(0, MOST_FRAMES).map(frame) };
}

/** A server can refuse a whole report for one letter, or for an empty text. */
const plain = (text: string | undefined, not: RegExp) => text?.replace(not, "_").slice(0, 80) || undefined;

/**
 * Sends your own server where your web app's code stopped. A report waits on the device and is sent the next time the app opens, unless the person turned reports off. Call it once, before the rest of the app starts.
 *
 * A report leaves out the error's message, which can quote what somebody typed, and the page's address.
 *
 * @group App setup
 * @see https://ui.ouroboros.bot/docs/start-crash-reports
 * @example
 * const crashes = startCrashReports({ app: "door", address: "https://api.example.com/v1/crashes", appVersion: "1.4" });
 * try { await openTheDoor(); } catch (error) { crashes.report(error); }
 */
export function startCrashReports({ app, address, appVersion, buildNumber, offSetting = "crashReportsOff" }: CrashReportsOptions): CrashReports {
  const setting = `setting:${offSetting}`;
  const told = new Set<string>();

  async function change<T>(work: (data: IDBObjectStore) => Promise<T>): Promise<T> {
    const db = await openDatabase(app);
    try {
      const transaction = db.transaction("data", "readwrite", { durability: "strict" });
      const ended = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
      });
      const [value] = await Promise.all([work(transaction.objectStore("data")), ended]);
      return value;
    } finally {
      db.close();
    }
  }

  /** The switch is read where the reports are changed, so a choice made in another tab counts at once. */
  async function ifOn<T>(data: IDBObjectStore, work: () => Promise<T>): Promise<T | undefined> {
    if (await result<unknown>(data.get(setting)) !== true) return work();
    data.delete(waiting());
    return undefined;
  }

  async function keep(found: NonNullable<ReturnType<typeof read>>): Promise<boolean | undefined> {
    const now = new Date();
    const id = crypto.randomUUID();
    const report = {
      kind: "crash", diagnosticId: id, platform: "web",
      // Stryker disable next-line StringLiteral: a build puts the environment's name here, and a test's is never production
      environment: process.env.NODE_ENV === "production" ? "production" : "debug",
      appVersion: plain(appVersion, /[^\w.+-]/g), buildNumber: plain(buildNumber, /[^\w.+-]/g), osVersion: browser(navigator.userAgent),
      timestampEnd: now.toISOString(), ...found,
    };
    while (JSON.stringify(report).length > MOST_LETTERS) report.frames.pop();
    return change((data) => ifOn(data, async () => {
      data.put(JSON.stringify(report), `crash:${String(now.getTime()).padStart(16, "0")}-${id}`);
      const keys = await result(data.getAllKeys(waiting()));
      for (const key of keys.slice(0, -MOST_WAITING)) data.delete(key);
      return true;
    }));
  }

  async function send(): Promise<void> {
    for (;;) {
      const next = await change((data) => ifOn(data, async () => {
        const [[key], [report]] = await Promise.all([result(data.getAllKeys(waiting(), 1)), result<string[]>(data.getAll(waiting(), 1))]);
        return key === undefined ? undefined : { key, report: report! };
      }));
      if (!next) return;
      const { status } = await fetch(address, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: next.report, credentials: "omit", referrerPolicy: "no-referrer",
      });
      // The server may take it later. Any other answer is its last word.
      if (status === 408 || status === 429 || status >= 500) return;
      await change(async (data) => { data.delete(next.key); });
    }
  }

  function report(error: unknown): void {
    let found: ReturnType<typeof read> = { exceptionType: "Error", frames: [] };
    // Even asking what was thrown can throw.
    try { found = read(error); } catch { /* It's still an error. */ }
    if (!found) return;
    const same = JSON.stringify(found);
    if (told.has(same)) return;
    told.add(same);
    // One that can't be kept must not become another error to report.
    const forget = () => { told.delete(same); };
    keep(found).then((kept) => { if (!kept) forget(); }, forget);
  }

  // The browser says some things here that aren't errors, such as a resize it put off, and gives no error with them.
  const failed = (event: ErrorEvent) => report(event.error);
  const refused = (event: PromiseRejectionEvent) => report(event.reason);
  const listening = new AbortController();
  // A page made on a server first, as in Next.js, runs this there too.
  if (typeof indexedDB !== "undefined") {
    window.addEventListener("error", failed, { signal: listening.signal });
    window.addEventListener("unhandledrejection", refused, { signal: listening.signal });
    send().catch(() => {});
  }

  return {
    report,
    isOff: () => change(async (data) => await result<unknown>(data.get(setting)) === true),
    setOff: (off) => change(async (data) => {
      data.put(off, setting);
      data.put((await result<number | undefined>(data.get("revision")) ?? 0) + 1, "revision");
      if (off) data.delete(waiting());
    }),
    stop: () => { listening.abort(); },
  };
}
