import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase, result } from "./app-database";
import { startCrashReports, type CrashReports, type CrashReportsOptions } from "./crash-reports";

const ADDRESS = "https://api.example.com/v1/crashes";
const CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
type Report = Record<string, unknown> & { frames: Record<string, unknown>[] };

const cleanups: (() => unknown)[] = [];
let app = "";
/** What the server answers, in turn; the last answer repeats. */
let answers: (number | "offline")[] = [];
let posts: { address: unknown; init: RequestInit }[] = [];

beforeEach(() => {
  app = `test-${crypto.randomUUID()}`;
  answers = [503];
  posts = [];
  vi.spyOn(window, "fetch").mockImplementation(async (address, init) => {
    posts.push({ address, init: init! });
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (answer === "offline") throw new TypeError("Failed to fetch");
    return new Response(null, { status: answer });
  });
});
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
  vi.restoreAllMocks();
  indexedDB.deleteDatabase(`ouro-app:${app}`);
});

function start(options: Partial<CrashReportsOptions> = {}): CrashReports {
  const crashes = startCrashReports({ app, address: ADDRESS, appVersion: "1.4", ...options });
  cleanups.push(crashes.stop);
  return crashes;
}
async function saved<T>(work: (data: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase(app);
  try {
    return await result(work(db.transaction("data", "readwrite").objectStore("data")));
  } finally {
    db.close();
  }
}
const waiting = async (): Promise<Report[]> => (await saved((data) => data.getAll(IDBKeyRange.bound("crash:", "crash;")))).map((text: string) => JSON.parse(text) as Report);
const waits = (count: number): Promise<Report[]> => vi.waitFor(async () => {
  const reports = await waiting();
  expect(reports).toHaveLength(count);
  return reports;
}, { timeout: 10_000 });

/** Says an event to the page. Vitest hears it too, logs it, and fails a test for an error that only Vitest hears. */
function fire(event: Event): void {
  const hear = () => {};
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  window.addEventListener(event.type, hear);
  window.dispatchEvent(event);
  window.removeEventListener(event.type, hear);
  log.mockRestore();
}

/** An error with a stack as some browser writes it. */
function broken(stack: string, { name = "Error", message = "" } = {}): Error {
  const error = new Error(message);
  error.name = name;
  error.stack = stack;
  return error;
}
/** The one report an error leaves. */
async function reportOf(error: unknown, options?: Partial<CrashReportsOptions>): Promise<Report> {
  start(options).report(error);
  return (await waits(1))[0]!;
}
/** What was kept after these errors and then one that always is. */
async function keptBeside(...errors: unknown[]): Promise<unknown[]> {
  const crashes = start();
  for (const error of errors) crashes.report(error);
  crashes.report(broken("", { name: "Last" }));
  return vi.waitFor(async () => {
    const types = (await waiting()).map((report) => report.exceptionType);
    expect(types).toContain("Last");
    return types.filter((type) => type !== "Last").sort();
  }, { timeout: 10_000 });
}

describe("a web app's crash reports", () => {
  it("keeps an error nothing caught, and sends it the next time the app opens", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(CHROME);
    const first = start({ buildNumber: "77" });
    const before = Date.now();
    const error = broken("Error: Mum says hi\n    at open (https://app.example.com/assets/door.js?v=2:10:7)", { message: "Mum says hi" });
    fire(new ErrorEvent("error", { error }));
    const [report] = await waits(1);
    expect(report).toEqual({
      kind: "crash", diagnosticId: expect.stringMatching(/^[\w-]{36}$/), platform: "web", environment: "debug", appVersion: "1.4", buildNumber: "77",
      osVersion: "Chrome 140, Android", timestampEnd: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/), exceptionType: "Error",
      frames: [{ function: "open", file: "door.js", line: 10, column: 7 }],
    });
    expect(Date.parse(report!.timestampEnd as string)).toBeGreaterThanOrEqual(before);
    expect(posts).toEqual([]);

    first.stop();
    answers = [202];
    start();
    await waits(0);
    expect(posts).toEqual([{
      address: ADDRESS,
      init: { method: "POST", headers: { "Content-Type": "application/json" }, body: expect.any(String), credentials: "omit", referrerPolicy: "no-referrer" },
    }]);
    expect(JSON.parse(posts[0]!.init.body as string)).toEqual(report);
  });

  it("keeps a promise nothing caught, and hears nothing once it's stopped", async () => {
    const crashes = start();
    const fail = (name: string) => fire(new PromiseRejectionEvent("unhandledrejection", { promise: Promise.resolve(), reason: broken("", { name }) }));
    fail("First");
    await waits(1);
    crashes.stop();
    fail("Second");
    fire(new ErrorEvent("error", { error: broken("", { name: "Third" }) }));
    crashes.report(broken("", { name: "Fourth" }));
    expect((await waits(2)).map((report) => report.exceptionType).sort()).toEqual(["First", "Fourth"]);
  });

  it("keeps the same error once, and another place as another", async () => {
    const crashes = start();
    for (const line of [1, 1, 2]) crashes.report(broken(`f@https://a.example/a.js:${line}:1`));
    expect(await keptBeside()).toHaveLength(2);
    await crashes.isOff();
    crashes.report(broken("f@https://a.example/a.js:1:1"));
    crashes.report(broken("", { name: "Later" }));
    expect((await waits(4)).filter((report) => report.exceptionType === "Error")).toHaveLength(2);
  });

  it("keeps and sends nothing while the person has turned reports off, and deletes what waited", async () => {
    const crashes = start();
    expect(await crashes.isOff()).toBe(false);
    crashes.report(broken("", { name: "Before" }));
    await waits(1);
    await crashes.setOff(true);
    expect(await waiting()).toEqual([]);
    expect(await crashes.isOff()).toBe(true);
    expect(await saved((data) => data.get("setting:crashReportsOff"))).toBe(true);

    // One that another tab was keeping at that moment.
    await saved((data) => data.put("{}", "crash:1"));
    crashes.stop();
    answers = [202];
    const next = start();
    await waits(0);
    await saved((data) => data.put("{}", "crash:2"));
    next.report(broken("", { name: "While off" }));
    await waits(0);
    expect(posts).toEqual([]);

    await next.setOff(false);
    expect(await next.isOff()).toBe(false);
    next.report(broken("", { name: "After" }));
    expect((await waits(1))[0]!.exceptionType).toBe("After");
    await next.setOff(false);
    expect(await waiting()).toHaveLength(1);
    expect(await saved((data) => data.get("revision"))).toBe(3);
  });

  it("keeps an error again that was first seen while reports were off, or couldn't be kept", async () => {
    const crashes = start();
    const again = () => crashes.report(broken("", { name: "Again" }));
    await crashes.setOff(true);
    again();
    await crashes.isOff();
    await crashes.setOff(false);
    const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => { throw new DOMException("no", "UnknownError"); });
    again();
    await vi.waitFor(() => expect(put).toHaveBeenCalled(), { timeout: 10_000 });
    put.mockRestore();
    await crashes.isOff();
    expect(await waiting()).toEqual([]);
    again();
    expect((await waits(1))[0]!.exceptionType).toBe("Again");
  });

  it("does nothing on a server", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const listen = vi.spyOn(window, "addEventListener");
    let crashes: CrashReports;
    try {
      crashes = start();
      crashes.report(broken(""));
      await expect(crashes.isOff()).rejects.toBeDefined();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(listen).not.toHaveBeenCalled();
    crashes.stop();
    expect(await waiting()).toEqual([]);
  });

  it("reads the setting the app names", async () => {
    await saved((data) => data.put(true, "setting:quiet"));
    expect(await start({ offSetting: "quiet" }).isOff()).toBe(true);
    expect(await start().isOff()).toBe(false);
  });

  it("sends nothing when the browser won't open what's saved, and says so only to who asked", async () => {
    const heard = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener("unhandledrejection", heard);
    cleanups.push(() => window.removeEventListener("unhandledrejection", heard));
    const opening = vi.spyOn(indexedDB, "open").mockImplementation(() => { throw new DOMException("no", "UnknownError"); });
    const crashes = start();
    crashes.report(broken(""));
    await expect(crashes.setOff(true)).rejects.toThrow("no");
    await expect(crashes.isOff()).rejects.toThrow("no");
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    opening.mockRestore();
    expect(heard).not.toHaveBeenCalled();
    expect(posts).toEqual([]);
    expect(await waiting()).toEqual([]);
  });

  it("says when a choice wasn't saved", async () => {
    const crashes = start();
    // Its last step, so only the browser says that nothing was saved.
    const last = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore) {
      this.transaction.abort();
      return undefined as unknown as IDBRequest<undefined>;
    });
    await expect(crashes.setOff(true)).rejects.toBeDefined();
    last.mockRestore();
    expect(await crashes.isOff()).toBe(false);
  });

  it("asks the browser to have a choice on the disk before it says it's saved", async () => {
    const opened = vi.spyOn(IDBDatabase.prototype, "transaction");
    await start().setOff(true);
    expect(opened).toHaveBeenLastCalledWith("data", "readwrite", { durability: "strict" });
  });

  it("closes what it opened", async () => {
    const closed = vi.spyOn(IDBDatabase.prototype, "close");
    await start().isOff();
    await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(2), { timeout: 10_000 });
  });

  describe("sending", () => {
    beforeEach(async () => {
      for (const at of [2, 1, 3]) await saved((data) => data.put(`"${at}"`, `crash:${String(at).padStart(16, "0")}`));
      await saved((data) => data.put("other", "crasher"));
      await saved((data) => data.put("other", "apple"));
    });
    const sent = () => posts.map((post) => post.init.body);

    it("sends the oldest first, and never again once the server has answered", async () => {
      answers = [202, 400, 404];
      start();
      await waits(0);
      // Time to send one more, if it did.
      await new Promise((resolve) => { setTimeout(resolve, 50); });
      expect(sent()).toEqual(['"1"', '"2"', '"3"']);
      for (const key of ["apple", "crasher"]) expect(await saved((data) => data.get(key))).toBe("other");
    });

    it.each([408, 429, 500, 503, "offline"] as const)("keeps the rest for later after %s", async (answer) => {
      answers = [202, answer, 202];
      start();
      await vi.waitFor(() => expect(posts).toHaveLength(2), { timeout: 10_000 });
      await new Promise((resolve) => { setTimeout(resolve, 50); });
      expect(sent()).toEqual(['"1"', '"2"']);
      expect(await waiting()).toEqual(["2", "3"]);
    });

    it("stops when reports are turned off while one is being sent", async () => {
      let answer: (response: Response) => void = () => {};
      vi.mocked(window.fetch).mockImplementation((address, init) => {
        posts.push({ address, init: init! });
        return new Promise((resolve) => { answer = resolve; });
      });
      const crashes = start();
      await vi.waitFor(() => expect(posts).toHaveLength(1), { timeout: 10_000 });
      await crashes.setOff(true);
      answer(new Response(null, { status: 202 }));
      await new Promise((resolve) => { setTimeout(resolve, 50); });
      expect(posts).toHaveLength(1);
    });

    it("keeps the newest 50", async () => {
      for (let at = 10; at < 57; at += 1) await saved((data) => data.put(`"${at}"`, `crash:${String(at).padStart(16, "0")}`));
      const crashes = start();
      await vi.waitFor(() => expect(posts).toHaveLength(1), { timeout: 10_000 });
      // 50 wait already, and the one that is kept now makes 51.
      crashes.report(broken("", { name: "Newest" }));
      const kept = await vi.waitFor(async () => {
        const reports = await waiting();
        expect(JSON.stringify(reports)).toContain("Newest");
        return reports;
      }, { timeout: 10_000 });
      expect(kept).toHaveLength(50);
      // Waiting were 1, 2, 3 and 10 to 56.
      expect(kept[0]).toBe("2");
    });
  });

  it("files a report by when it was made", async () => {
    vi.spyOn(Date.prototype, "getTime").mockReturnValue(1_798_880_400_000);
    const report = await reportOf(broken(""));
    expect(await saved((data) => data.getAllKeys(IDBKeyRange.bound("crash:", "crash;")))).toEqual([`crash:0001798880400000-${report.diagnosticId}`]);
  });
});

describe("where the code stopped", () => {
  const V8 = { function: "open", file: "door.js", line: 10, column: 7 };
  it.each<[string, string, Record<string, unknown>[], string?]>([
    ["Chrome's stack", [
      "TypeError: no\n    at open (https://a.example/x/door.js:10:7)",
      "    at async Door.lock [as key] (https://a.example/x/door.js:11:8)",
      "    at new Door (https://a.example/x/door.js:12:9)",
      "    at https://a.example/x/door.js:13:1",
      "    at async https://a.example/x/door.js:14:22",
      "    at Object.Mum (https://a.example/x/door.js:15:2)",
      "    at Object.lock [as Mum] (https://a.example/x/door.js:16:2)",
      "    at MyObject.open (https://a.example/(x)/door.js:17:2)",
      "    at https://a.example/a (b)/door.js:18:2",
      "    at Array.map (<anonymous>)",
      "    at hinge (eval at open (https://a.example/x/door.js:1:2), <anonymous>:3:4)",
      "    at https://a.example/app.wasm:wasm-function[12]:0x1f",
      "    at reply (https://a.example/app.wasm:wasm-function[120]:0xa1b2c)\n",
    ].join("\n"), [
      V8, { function: "Door.lock", file: "door.js", line: 11, column: 8 }, { function: "new Door", file: "door.js", line: 12, column: 9 },
      { file: "door.js", line: 13, column: 1 }, { file: "door.js", line: 14, column: 22 }, { function: "Object", file: "door.js", line: 15, column: 2 }, { function: "Object", file: "door.js", line: 16, column: 2 },
      { function: "MyObject.open", file: "door.js", line: 17, column: 2 }, { file: "door.js", line: 18, column: 2 }, { function: "Array.map" }, { function: "hinge", line: 3, column: 4 },
      { function: "wasm-function[12]", file: "app.wasm", offset: 31 }, { function: "reply", file: "app.wasm", offset: 0xa1b2c },
    ], "no"],
    ["Firefox's stack", "open@https://a.example/door.js:10:7\n@https://a.example/door.js:11:28\nreply@https://a.example/app.wasm:wasm-function[12]:0x1f\nasync*lock@https://a.example/@v/door.js:12:9\n", [
      V8, { file: "door.js", line: 11, column: 28 }, { function: "reply", file: "app.wasm", offset: 31 }, { function: "async*lock", file: "door.js", line: 12, column: 9 },
    ]],
    ["Safari's stack", "open@https://a.example/door.js:10:7\nmap@[native code]\n<?>.wasm-function[reply]@[wasm code]\n@[native code]\nglobal code", [
      V8, { function: "map" }, { function: "<?>.wasm-function[reply]" }, {},
    ]],
    ["Safari's stack that begins outside a function", "global code\nopen@https://a.example/door.js:10:7", [V8]],
    ["Safari's WebAssembly", "0@wasm-function[0]\nreply@door:wasm-function[12]\n34@a.wasm:wasm-function[34]", [
      { function: "wasm-function[0]" }, { function: "reply" }, { function: "wasm-function[34]", file: "a.wasm" },
    ]],
    ["lines in the message that look like a stack", "Error: hi\n    at Mum (https://a.example/mum.js:1:2)\n    at open (https://a.example/door.js:10:7)", [V8], "hi\n    at Mum (https://a.example/mum.js:1:2)"],
    ["a message that has changed since", "Error: call Mum\n    at Mum (https://a.example/mum.js:1:2)\nlook at mum@home.example\n    at open (https://a.example/door.js:10:7)", [V8], "other"],
    ["a changed message with no stack after it", "Error: mail mum@home.example", [], "other"],
    ["a message that looks like a step, with no stack after it", "Error: mail mum@home.example:42", [], "mail mum@home.example:42"],
    ["a changed message that looks like a step", "Error: mail mum@home.example:42", [], "other"],
    ["a changed message whose next line looks like a step", "Error: mail\nmum@home.example:42", [], "other"],
    ["a changed message that ends like a step outside a function", "Error: fix my code\nmum@home.example:42", [], "other"],
    ["a name that begins like a step outside a function", "Door code error: mail\nmum@home.example:42", [], "other"],
    ["a changed message whose words are a function's name", "Error: no\n    at open (https://a.example/door.js:10:7)\n    at zz (https://a.example/door.js:11:8)", [V8, { function: "zz", file: "door.js", line: 11, column: 8 }], "zz"],
    ["a message that is part of a later function's name", "open@https://a.example/door.js:10:7\nset: zz@https://a.example/door.js:11:8", [V8, { function: "set_zz", file: "door.js", line: 11, column: 8 }], "zz"],
    ["an address with no column", "    at f (https://a.example/4:2)", [{ function: "f" }]],
    ["a name of two words", "Lock Error: hi\n    at Mum (https://a.example/mum.js:1:2)\n    at open (https://a.example/door.js:10:7)", [V8], "hi\n    at Mum (https://a.example/mum.js:1:2)"],
    ["a short message that is also in the stack", "open@https://a.example/door.js:10:7", [V8], "a"],
    ["an address with a code in it", "    at a (https://a.example/invite/s3cret:1:2)\n    at b (https://a.example/?next=/s3cret.js:3:4)\n    at c (https://a.example/a.mjs#/s3cret.js:5:6)", [
      { function: "a", line: 1, column: 2 }, { function: "b", line: 3, column: 4 }, { function: "c", file: "a.mjs", line: 5, column: 6 },
    ]],
    ["letters a server refuses", "    at #turn/it#: on (https://a.example/d%20oor+$-.tsx:1:2)", [{ function: "_turn_it__on", file: "d_20oor+$-.tsx", line: 1, column: 2 }]],
    ["every kind of script", ["a.js", "a.cjs", "a.ts", "a.mts", "a.jsx", "a.json", "a.jsp"].map((file, line) => `f@https://a.example/${file}:${line}:1`).join("\n"), [
      ...["a.js", "a.cjs", "a.ts", "a.mts", "a.jsx"].map((file, line) => ({ function: "f", file, line, column: 1 })), { function: "f", line: 5, column: 1 }, { function: "f", line: 6, column: 1 },
    ]],
  ])("reads %s", async (_, stack, frames, message) => {
    const report = await reportOf(broken(stack, { message }));
    expect(report.frames).toEqual(frames);
    expect(JSON.stringify(report)).not.toMatch(/Mum|mum|s3cret/);
  });

  it("finds this browser's own steps, and not its message", async () => {
    let caught: unknown;
    try { (function lockTheDoor() { throw new RangeError("Mum says hi"); })(); } catch (error) { caught = error; }
    const report = await reportOf(caught);
    expect(report.exceptionType).toBe("RangeError");
    expect(report.frames[0]).toMatchObject({ function: "lockTheDoor", file: "crash-reports.test.ts" });
    expect(report.frames.length).toBeGreaterThan(1);
    expect(JSON.stringify(report)).not.toContain("Mum");
  });

  it("says where the error behind it began", async () => {
    const cause = broken("open@https://a.example/door.js:10:7", { name: "RangeError" });
    expect(await reportOf(new Error("outer", { cause: new Error("middle", { cause }) }))).toMatchObject({ exceptionType: "RangeError", frames: [V8] });
  });

  it("isn't caught by errors that name each other as their cause", async () => {
    const [one, other] = [broken("", { name: "One" }), broken("", { name: "Other" })];
    one.cause = other;
    other.cause = one;
    expect((await reportOf(one)).exceptionType).toBe("One");
  });

  it.each<[unknown, string]>([
    ["Mum says hi", "String"],
    [{ name: "Mum says hi" }, "Object"],
    [{ name: "Mum", stack: "Mum@https://a.example/a.js:1:2" }, "Object"],
    [{ constructor: { name: "Mum" } }, "Error"],
    [Object.assign(new Error("x"), { name: "Two words", constructor: undefined, stack: undefined }), "Error"],
    [Object.create(null), "Error"],
    [broken("", { name: "Mum says hi" }), "Error"],
    [broken("", { name: "a".repeat(201) }), "Error"],
    [broken("", { name: "a".repeat(200) }), "a".repeat(200)],
    [Object.assign(new RangeError("x", { cause: "Mum" }), { stack: undefined }), "RangeError"],
  ])("says what kind was thrown, and none of its words: %o", async (thrown, type) => {
    const report = await reportOf(thrown);
    expect(report).toMatchObject({ exceptionType: type, frames: [] });
    expect(JSON.stringify(report)).not.toContain("Mum");
  });

  it("keeps a bare report of something that can't be looked at", async () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(await reportOf(proxy)).toMatchObject({ exceptionType: "Error", frames: [] });
  });

  it("cuts what is too long for a server", async () => {
    const long = `${"f".repeat(301)}@https://a.example/${"d".repeat(300)}.js:1:2`;
    const report = await reportOf(broken(Array(70).fill(long).join("\n")), { appVersion: `1.4 (7)${"0".repeat(80)}`, buildNumber: "7/8 9" });
    expect(report.frames[0]).toEqual({ function: "f".repeat(300), file: "d".repeat(200), line: 1, column: 2 });
    const letters = JSON.stringify(report).length;
    expect(letters).toBeLessThanOrEqual(16_000);
    expect(letters).toBeGreaterThan(15_000);
    expect(report.appVersion).toBe(`1.4__7_${"0".repeat(73)}`);
    expect(report.buildNumber).toBe("7_8_9");
  });

  it("cuts nothing that just fits", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(CHROME);
    const step = (letters: number) => `${"f".repeat(300)}@https://a.example/${"d".repeat(letters)}.js:1:2`;
    const steps = Array<string>(28).fill(step(197));
    const crashes = start();
    crashes.report(broken(steps.join("\n")));
    const room = 16_000 - JSON.stringify((await waits(1))[0]).length;
    const around = JSON.stringify({ function: "f".repeat(300), file: ".js", line: 1, column: 2 }).length + 1;
    crashes.report(broken([...steps, step(room - around)].join("\n")));
    const more = (await waits(2)).find((report) => report.frames.length === 29);
    expect(JSON.stringify(more)).toHaveLength(16_000);
  });

  it("has at most 64 steps", async () => {
    expect((await reportOf(broken(Array(70).fill("f@https://a.example/a.js:1:2").join("\n")))).frames).toHaveLength(64);
  });

  it("leaves out a build number the app didn't give", async () => {
    expect(await reportOf(broken(""))).not.toHaveProperty("buildNumber");
  });

  it("leaves out an empty version, which a server refuses", async () => {
    const report = await reportOf(broken(""), { appVersion: "", buildNumber: "" });
    expect(report).not.toHaveProperty("appVersion");
    expect(report).not.toHaveProperty("buildNumber");
  });
});

describe("what isn't a crash", () => {
  it("passes over an event with no error in it", async () => {
    start();
    fire(new ErrorEvent("error", { message: "ResizeObserver loop completed with undelivered notifications." }));
    fire(new PromiseRejectionEvent("unhandledrejection", { promise: Promise.resolve(), reason: null }));
    expect(await keptBeside()).toEqual([]);
  });

  it.each(["AbortError", "NetworkError", "TimeoutError", "QuotaExceededError"])("passes over %s, from the browser or the network", async (name) => {
    expect(await keptBeside(new DOMException("no", name), new Error("outer", { cause: new DOMException("no", name) }))).toEqual([]);
  });

  it.each([
    "Failed to fetch", "Failed to fetch dynamically imported module: https://a.example/a.js", "network error",
    "NetworkError when attempting to fetch resource.", "error loading dynamically imported module: https://a.example/a.js", "Error in input stream",
    "Load failed", "Importing a module script failed.", "The network connection was lost.", "Could not connect to the server.",
    "A server with the specified hostname could not be found.", "The Internet connection appears to be offline.",
  ])("passes over a request with no network: %s", async (message) => {
    expect(await keptBeside(new TypeError(message), new RangeError(message), new TypeError(`x ${message}`))).toEqual(["RangeError", "TypeError"]);
  });

  it("passes over several errors in one only when none of them is a crash", async () => {
    const offline = new TypeError("Failed to fetch");
    const many = (name: string, errors: unknown[]) => Object.assign(new AggregateError(errors), { name });
    expect(await keptBeside(many("Offline", [offline, new DOMException("no", "AbortError")]), many("Mixed", [offline, new Error("no")]), many("Empty", []))).toEqual(["Empty", "Mixed"]);
  });

  it.each(["JSON.parse (<anonymous>)\n    at f (chrome-extension://abc/a.js:1:2)", "f (<anonymous>)"])("looks for an extension past the browser's own steps: %s", async (rest) => {
    expect(await keptBeside(broken(`SyntaxError: no\n    at ${rest}`, { name: "Found" }))).toEqual(rest.includes("extension") ? [] : ["Found"]);
  });

  it.each(["chrome-extension://abc/a.js", "moz-extension://abc/a.js", "safari-web-extension://abc/a.js", "webkit-masked-url://hidden/"])("passes over a browser extension's own error at %s", async (place) => {
    const own = "f@https://a.example/chrome-extension:/a.js:1:2";
    expect(await keptBeside(broken(`f@${place}:1:2\n${own}`, { name: "Theirs" }), broken(`${own}\nf@${place}:1:2`, { name: "Ours" }))).toEqual(["Ours"]);
  });
});

describe("the browser a report names", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
  const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0";
  it.each([
    [CHROME, "Chrome 140, Android"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Safari/537.36 Edg/139.0.0.0`, "Edge 139, Windows"],
    [`Mozilla/5.0 (Linux; Android 10; K) ${chrome} Mobile Safari/537.36 EdgA/138.0.0.0`, "Edge 138, Android"],
    [`${iPhone} Version/18.0 EdgiOS/137.0.0.0 Mobile/15E148 Safari/604.1`, "Edge 137, iOS"],
    [`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${chrome} Safari/537.36 OPR/120.0.0.0`, "Opera 120, ChromeOS"],
    [`Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`, "Samsung Internet 28, Android"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0", "Firefox 143, Linux"],
    [`${iPhone} FxiOS/142.0 Mobile/15E148 Safari/605.1.15`, "Firefox 142, iOS"],
    [`${iPhone} CriOS/141.0.0.0 Mobile/15E148 Safari/604.1`, "Chrome 141, iOS"],
    [`${mac} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15`, "Safari 18, macOS"],
    ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1", "Safari 17, iOS"],
    ["Mozilla/5.0 (PlayStation 5)", "Another browser"],
  ])("reads %s", async (agent, name) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
    expect((await reportOf(broken(""))).osVersion).toBe(name);
  });
});
