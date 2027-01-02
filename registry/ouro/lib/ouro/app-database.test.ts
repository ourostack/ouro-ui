import { afterEach, describe, expect, it, vi } from "vitest";
import { openDatabase, result } from "./app-database";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const fakeTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

/** An opening that the test ends. */
function heldOpening() {
  const close = vi.fn();
  const request = { result: { close }, error: new DOMException("no room", "UnknownError") } as unknown as IDBOpenDBRequest;
  vi.spyOn(indexedDB, "open").mockReturnValueOnce(request);
  return { request, close };
}

describe("the store an app keeps its own data in", () => {
  it("has what was saved in it when it's opened again, under the app's own name", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const first = await openDatabase(name);
    await result(first.transaction("data", "readwrite").objectStore("data").put("kept", "key"));
    first.close();
    const again = await openDatabase(name);
    expect(again.name).toBe(`ouro-app:${name}`);
    expect(await result(again.transaction("data").objectStore("data").get("key"))).toBe("kept");
    again.close();
    indexedDB.deleteDatabase(`ouro-app:${name}`);
  });

  it("gives up after ten seconds, and closes one that opens later", async () => {
    fakeTimers();
    const { request, close } = heldOpening();
    let ended = false;
    const failed = expect(openDatabase("held").finally(() => { ended = true; })).rejects.toThrow("The browser didn't open the app's store");
    await vi.advanceTimersByTimeAsync(9_999);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failed;
    expect(close).not.toHaveBeenCalled();
    request.onsuccess!(new Event("success"));
    expect(close).toHaveBeenCalledOnce();
  });

  it("leaves no timer behind once it has opened", async () => {
    fakeTimers();
    const { request, close } = heldOpening();
    const opened = openDatabase("held");
    request.onsuccess!(new Event("success"));
    expect(await opened).toBe(request.result);
    expect(close).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says why it didn't open, and leaves no timer behind", async () => {
    fakeTimers();
    const { request } = heldOpening();
    const failed = expect(openDatabase("held")).rejects.toThrow("no room");
    request.onerror!(new Event("error"));
    await failed;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says why a request failed", async () => {
    const request = { error: new DOMException("bad disk", "UnknownError") } as unknown as IDBRequest<string>;
    const failed = expect(result(request)).rejects.toThrow("bad disk");
    request.onerror!(new Event("error"));
    await failed;
  });
});
