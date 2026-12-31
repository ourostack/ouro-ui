import { packAppHost, unpackAppHostMessage, type AppHostPacket, type Message, type Reply } from "@/registry/ouro/lib/ouro/app-host-core";

/**
 * An app's shared code: it takes a message and gives back a reply, or a promise of one.
 *
 * @internal
 */
export type Brain = (message: Message) => Reply | Promise<Reply>;

/** Answers packets with a brain. A job's kind is kept for its answer, because the kind says where the answer holds bytes. */
function answerPackets(brain: Brain): (packet: AppHostPacket) => Promise<AppHostPacket> {
  const kinds = new Map<string, string>();
  return async (packet) => {
    const { type, id = "" } = JSON.parse(packet.json) as { type: string; id?: string };
    const message = unpackAppHostMessage(packet, type === "answer" ? kinds.get(id) : undefined) as Message;
    if (message.type === "answer") kinds.delete(message.id);
    const reply = await brain(message);
    // The host checks a reply part by part and keeps the good ones, so a bad part can't stop the reply here.
    const { jobs } = (reply ?? {}) as { jobs?: unknown };
    if (Array.isArray(jobs)) for (const job of jobs as ({ id?: unknown; kind?: unknown } | null)[]) {
      // The host refuses a second job with an id that is waiting for its answer.
      if (typeof job?.id === "string" && typeof job.kind === "string" && !kinds.has(job.id)) kinds.set(job.id, job.kind);
    }
    return packAppHost(reply);
  };
}

/**
 * Runs a brain in a Worker. Call it once, in the Worker's own file.
 *
 * @internal
 * @example
 * serveBrain((message) => decide(message));
 */
export function serveBrain(brain: Brain): void {
  const answer = answerPackets(brain);
  addEventListener("message", (event: MessageEvent<AppHostPacket>) => {
    answer(event.data).then(
      (packet) => { (postMessage as (message: unknown) => void)(packet); },
      // A page hears of a Worker's thrown error, but not of a rejected promise.
      (error: unknown) => { setTimeout(() => { throw error; }); },
    );
  });
}

/**
 * The parts of a Worker the host uses.
 *
 * @internal
 */
export type BrainPort = Pick<Worker, "addEventListener" | "postMessage" | "terminate">;

/**
 * Runs a brain in the page itself. It shares the page's thread, so a slow one holds up the screen and one that never
 * returns can't be ended. Use a Worker with `serveBrain` instead for an app that people use.
 *
 * @internal
 */
export function brainInPage(brain: Brain): BrainPort {
  const answer = answerPackets(brain);
  const target = new EventTarget();
  let ended = false;
  const tell = (event: Event) => { if (!ended) target.dispatchEvent(event); };
  return {
    addEventListener: target.addEventListener.bind(target) as Worker["addEventListener"],
    postMessage: (packet: AppHostPacket) => {
      answer(structuredClone(packet)).then(
        (data) => tell(new MessageEvent("message", { data })),
        (error: unknown) => tell(new ErrorEvent("error", { error, message: String(error) })),
      );
    },
    terminate: () => { ended = true; },
  };
}
