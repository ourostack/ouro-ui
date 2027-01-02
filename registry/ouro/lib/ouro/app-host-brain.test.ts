import { afterEach, describe, expect, it, vi } from "vitest";
import { brainInPage, serveBrain, type Brain } from "./app-host-brain";
import { packAppHost, unpackAppHostReply, type AppHostPacket, type Message, type Reply } from "./app-host-core";

afterEach(() => { vi.restoreAllMocks(); });

const start = { v: 3, type: "start", seed: new Uint8Array([1, 2, 3]) } as unknown as Message;
const answer = (id: string, value: unknown) => ({ v: 3, type: "answer", id, result: { ok: true, value } }) as unknown as Message;
const ask = (id: string, kind: string) => ({ id, kind, input: {} });

/** A brain in the page, and what comes back from it. */
function run(brain: Brain) {
  const port = brainInPage(brain);
  const heard: unknown[] = [];
  port.addEventListener("message", (event) => { heard.push(unpackAppHostReply((event as MessageEvent<AppHostPacket>).data)); });
  port.addEventListener("error", (event) => { heard.push(event); });
  return { port, heard, send: (message: Message) => port.postMessage(packAppHost(message)) };
}
/** Replies in turn, and keeps the messages. */
function script(...replies: unknown[]) {
  const got: Message[] = [];
  const brain: Brain = (message) => { got.push(message); return (got.length <= replies.length ? replies[got.length - 1] : { v: 3 }) as Reply; };
  return { got, ...run(brain) };
}

describe("a brain in the page", () => {
  it("gives back what the brain said, now or later", async () => {
    const { send, heard } = run((message) => message.type === "start" ? { v: 3, say: "now" } : Promise.resolve({ v: 3, say: "later" }));
    send(start);
    send(answer("a", null));
    await expect.poll(() => heard).toHaveLength(2);
    expect(heard).toEqual(expect.arrayContaining([{ v: 3, say: "now" }, { v: 3, say: "later" }]));
  });

  it("gives an answer its bytes by the kind of the job it answers", async () => {
    const { send, heard, got } = script({ v: 3, jobs: [ask("file", "file-read"), ask("setting", "setting-read"), ask("file", "setting-read")] });
    send(start);
    await expect.poll(() => heard).toHaveLength(1);
    // Something else with the same id, such as a press on a part of the screen, isn't the answer.
    send({ v: 3, type: "event", id: "file" } as unknown as Message);
    await expect.poll(() => heard).toHaveLength(2);
    send(answer("file", new Uint8Array([7])));
    send(answer("setting", 0));
    await expect.poll(() => heard).toHaveLength(4);
    expect(got.slice(2)).toEqual([answer("file", new Uint8Array([7])), answer("setting", 0)]);
  });

  it("forgets a job's kind once it's answered, so its id can be used again", async () => {
    const { send, heard, got } = script({ v: 3, jobs: [ask("one", "setting-read")] }, { v: 3, jobs: [ask("one", "file-read")] });
    send(start);
    await expect.poll(() => heard).toHaveLength(1);
    send(answer("one", 5));
    await expect.poll(() => heard).toHaveLength(2);
    send(answer("one", new Uint8Array([8])));
    await expect.poll(() => heard).toHaveLength(3);
    expect(got[2]).toEqual(answer("one", new Uint8Array([8])));
  });

  it.each([null, { v: 3, jobs: 7 }, { v: 3, jobs: [null, 7, {}] }])("hands on a reply the host has to judge: %o", async (reply) => {
    const { send, heard } = script(reply);
    send(start);
    await expect.poll(() => heard).toEqual([reply]);
  });

  it("tells of a brain that broke, as a Worker does", async () => {
    const { send, heard } = run(() => { throw new Error("the brain broke"); });
    send(start);
    await expect.poll(() => heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ type: "error", message: "Error: the brain broke", error: new Error("the brain broke") });
  });

  it("says nothing after it's ended", async () => {
    let reply!: (value: Reply) => void;
    const { port, send, heard } = run(() => new Promise((resolve) => { reply = resolve; }));
    send(start);
    port.terminate();
    reply({ v: 3 });
    for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
    expect(heard).toEqual([]);
  });

  it("works on a copy, so it can't change what the host holds", async () => {
    const { port, heard } = run((message) => { (message as { seed: Uint8Array }).seed.fill(0); return { v: 3 }; });
    const packet = packAppHost(start);
    port.postMessage(packet);
    await expect.poll(() => heard).toEqual([{ v: 3 }]);
    expect(packet.bytes).toEqual([new Uint8Array([1, 2, 3])]);
  });
});

// A real Worker runs one in app-host-runtime.test.ts. Here the page stands in for the Worker.
describe("a brain in a Worker", () => {
  function serve(brain: Brain) {
    const listen = vi.spyOn(globalThis, "addEventListener").mockImplementation(() => {});
    serveBrain(brain);
    const [type, hear] = listen.mock.calls[0]! as unknown as [string, (event: MessageEvent) => void];
    expect(type).toBe("message");
    return () => hear(new MessageEvent("message", { data: packAppHost(start) }));
  }

  it("posts its reply", async () => {
    const posted = vi.spyOn(globalThis, "postMessage").mockImplementation(() => {});
    serve(() => ({ v: 3, say: "hello" }))();
    await expect.poll(() => posted.mock.calls).toEqual([[packAppHost({ v: 3, say: "hello" })]]);
  });

  it("throws what its brain threw where the page will hear of it", async () => {
    const send = serve(() => Promise.reject(new Error("the brain broke")));
    const thrown = new Promise<() => void>((resolve) => {
      vi.spyOn(globalThis, "setTimeout").mockImplementationOnce(((run: () => void) => { resolve(run); return 0; }) as unknown as typeof setTimeout);
    });
    send();
    expect(await thrown).toThrow("the brain broke");
  });
});
