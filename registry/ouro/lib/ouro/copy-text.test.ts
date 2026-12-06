import { describe, expect, it } from "vitest";
import { copyText, type CopyEnv } from "@/registry/ouro/lib/ouro/copy-text";

function env(over: Partial<CopyEnv> = {}): CopyEnv & { written: string[]; selected: string[] } {
  const written: string[] = [];
  const selected: string[] = [];
  return {
    written,
    selected,
    writeText: async (text) => void written.push(text),
    write: async (blob) => void written.push(await (await blob).text()),
    select: (text) => (selected.push(text), true),
    ...over,
  };
}

describe("copyText", () => {
  it("writes a string with writeText, then falls back to the selection when the browser refuses", async () => {
    const accepting = env();
    expect(await copyText("hi", accepting)).toEqual({ ok: true, value: "hi" });
    expect(accepting.written).toEqual(["hi"]);
    const refusing = env({ writeText: async () => Promise.reject(new Error("no")) });
    expect(await copyText("hi", refusing)).toEqual({ ok: true, value: "hi" });
    expect(refusing.selected).toEqual(["hi"]);
    expect(await copyText("hi", env({ writeText: undefined, select: () => false }))).toEqual({ ok: false, reason: "blocked" });
  });

  it("runs a function value now and hands a promised value to the clipboard before it resolves", async () => {
    let resolve!: (text: string) => void;
    const promised = new Promise<string>((done) => (resolve = done));
    let registered = false;
    const e = env({
      write: async (blob) => {
        registered = true;
        e.written.push(await (await blob).text());
      },
    });
    const pending = copyText(() => promised, e);
    expect(registered).toBe(true);
    resolve("later");
    expect(await pending).toEqual({ ok: true, value: "later" });
    expect(e.written).toEqual(["later"]);
  });

  it("reports a value that throws or rejects as the value's failure, copying nothing", async () => {
    const e = env();
    const thrown = new Error("thrown");
    expect(await copyText(() => { throw thrown; }, e)).toEqual({ ok: false, reason: "value", error: thrown });
    const rejected = new Error("rejected");
    expect(await copyText(() => Promise.reject(rejected), e)).toEqual({ ok: false, reason: "value", error: rejected });
    expect(e.written).toEqual([]);
  });
});
