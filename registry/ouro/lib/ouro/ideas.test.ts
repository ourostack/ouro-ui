import { afterEach, describe, expect, it, vi } from "vitest";
import { createIdeas, IdeasRefusal, type Ideas, type IdeasOptions, type IdeasStore } from "@/registry/ouro/lib/ouro/ideas";
import type { IdeaMineInput, IdeaOtherInput, IdeasPageInput } from "@/registry/ouro/lib/ouro/ideas-page";

type Page = { open?: boolean; yours: IdeaMineInput[]; others: IdeaOtherInput[]; new?: IdeasPageInput["new"]; readBy?: string[] };

/** A board's service, in memory. `down` loses every call, and the `next` fields change one call each. */
class Service {
  page: Page;
  down = false;
  refusal: string | undefined;
  duringLoad: (() => Promise<unknown>) | undefined;
  losesReply = false;
  /** The parts it makes of the newest idea, once the page is read again. */
  readsInto: string[] | undefined;
  readonly sent: { id: string; words: string; photo?: Blob | undefined }[] = [];
  readonly seen: { id: string; state: string }[] = [];
  readonly calls: string[] = [];
  readonly #gone = new Set<string>();

  constructor(page: Partial<Page> = {}) {
    // Its own copy, because the service changes it.
    this.page = structuredClone({ yours: [], others: [], ...page });
  }

  split(id: string, parts: string[]): void {
    this.page.yours = [...this.page.yours.filter((idea) => idea.id !== id), ...parts.map((words, i) => ({ id: `${id}-${i}`, words, state: "sent" }))];
  }

  #answer<T>(call: string, work: () => T): T {
    this.calls.push(call);
    if (this.down) throw new Error("offline");
    return structuredClone(work());
  }

  #lose(): void {
    if (!this.losesReply) return;
    this.losesReply = false;
    throw new Error("the reply was lost");
  }

  #own(id: string, change: Partial<IdeaMineInput>): IdeaMineInput {
    const idea = this.page.yours.find((own) => own.id === id || own.id.startsWith(`${id}-`));
    if (!idea) throw new IdeasRefusal("That one's gone.");
    return Object.assign(idea, change);
  }

  readonly store: IdeasStore = {
    load: async () => {
      const newest = this.page.yours[0];
      if (this.readsInto && newest) {
        this.split(newest.id, this.readsInto);
        this.readsInto = undefined;
      }
      const page = this.#answer("load", () => this.page);
      const during = this.duringLoad;
      this.duringLoad = undefined;
      await during?.();
      return page;
    },
    send: async (idea) => {
      if (this.#gone.has(idea.id)) throw new IdeasRefusal("You took that one back.");
      if (idea.words.length > 2000) throw new IdeasRefusal("That's too long.");
      const already = this.page.yours.find(({ id }) => id === idea.id);
      if (already) return this.#answer("send", () => already);
      this.sent.push(idea);
      return this.#answer("send", () => {
        const made = { id: idea.id, words: idea.words, state: "sent" };
        this.page.yours.unshift(made);
        this.#lose();
        return made;
      });
    },
    yes: async (id) => this.#answer("yes", () => this.#own(id, { state: "yes" })),
    changeWords: async (id, words) => {
      if (this.refusal) throw new IdeasRefusal(this.refusal);
      if (words.length > 2000) throw new IdeasRefusal("That's too long.");
      return this.#answer("changeWords", () => {
        if (!this.page.yours.some((own) => own.id.startsWith(id))) this.#gone.add(id);
        const idea = this.#own(id, { words, state: "sent" });
        this.page.yours = this.page.yours.filter((own) => own === idea || !own.id.startsWith(`${id}-`));
        this.#lose();
        return idea;
      });
    },
    takeDown: async (id) =>
      this.#answer("takeDown", () => {
        this.#gone.add(id);
        this.page.yours = this.page.yours.filter((idea) => idea.id !== id);
      }),
    takeAllBack: async () =>
      this.#answer("takeAllBack", () => {
        for (const { id } of this.page.yours) this.#gone.add(id);
        this.page.yours = [];
        for (const idea of this.page.others) idea.wanted = false;
      }),
    want: async (id, wanted) => this.#answer("want", () => Object.assign(this.page.others.find((idea) => idea.id === id)!, { wanted, count: 2 })),
    report: async (id) =>
      this.#answer("report", () => {
        this.page.others = this.page.others.filter((idea) => idea.id !== id);
      }),
    saw: async (ideas) => this.#answer("saw", () => void this.seen.push(...ideas)),
    picture: (name) => name,
  };
}

const brick: IdeaMineInput = { id: "brick", words: "put a brick\non the wheel", state: "in", spot: "wheel.brick", unseen: true };
const gold: IdeaOtherInput = { id: "gold", words: "a gold one", place: "idea" };
const hat = (idea: Partial<IdeaMineInput> = {}): IdeaMineInput => ({ id: "q", words: "a hat", state: "asked", ...idea });

const make = (service: Service, options: Partial<IdeasOptions> = {}) =>
  createIdeas({ app: "Weeknights", questions: ["what's missing?"], readBy: ["Anthropic"], store: service.store, readAfter: 600_000, ...options });

async function board(service: Service, options: Partial<IdeasOptions> = {}): Promise<Ideas> {
  const ideas = make(service, options);
  await ideas.refresh();
  return ideas;
}

const yours = (ideas: Ideas) => (ideas.getSnapshot().page?.yours ?? []).map(({ words }) => words);

async function write(ideas: Ideas, words: string): Promise<void> {
  ideas.setDraft(words);
  await ideas.send();
}

/** Resolves when told to, for a call that is still on its way. */
function hold() {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("an ideas board's page", () => {
  it("calls nothing until it is asked to load", async () => {
    const service = new Service();
    const ideas = make(service);
    expect(service.calls).toEqual([]);
    expect(ideas.getServerSnapshot()).toBe(ideas.getSnapshot());
    await Promise.all([ideas.refresh(), ideas.refresh()]);
    expect(service.calls).toEqual(["load"]);
  });

  it("opens nothing by itself, whatever is waiting", async () => {
    const show = vi.fn();
    const ideas = await board(new Service({ yours: [hat({ unseen: true }), brick] }), { show });
    await ideas.refresh();
    expect(ideas.getSnapshot()).toMatchObject({ screen: { at: "board" }, landing: undefined });
    expect(show).not.toHaveBeenCalled();
    expect(ideas.news).toBe("There's an answer");
  });

  it("says when it didn't load, and loads in full once something is sent", async () => {
    const service = new Service({ others: [gold] });
    service.down = true;
    const ideas = await board(service);
    expect(ideas.getSnapshot().didNotLoad && ideas.needsLoad).toBe(true);
    expect(ideas.agent.read().problem).toBe("This didn't load. Check your connection.");
    service.down = false;
    await write(ideas, "a hat");
    expect(ideas.needsLoad).toBe(false);
    expect(yours(ideas)).toEqual(["a hat"]);
    expect(ideas.others.map(({ id }) => id)).toEqual(["gold"]);
  });

  it("keeps the page it has when reading it again fails", async () => {
    const service = new Service({ others: [gold] });
    const ideas = await board(service);
    service.down = true;
    await ideas.refresh();
    expect(ideas.getSnapshot().didNotLoad).toBe(false);
    expect(ideas.others).toHaveLength(1);
  });

  it("never undoes a change with a page asked for before it", async () => {
    const service = new Service({ others: [{ ...gold }] });
    const ideas = await board(service);
    service.duringLoad = () => ideas.want("gold", true);
    await ideas.refresh();
    expect(ideas.others[0]!.wanted).toBe(true);
    service.duringLoad = () => {
      ideas.setDraft("a hat");
      return ideas.send();
    };
    await ideas.refresh();
    expect(yours(ideas)).toEqual(["a hat"]);
  });

  it("waits for a change that is still on its way before it reads the page", async () => {
    const service = new Service({ others: [{ ...gold }] });
    const { held, release } = hold();
    const want = service.store.want;
    service.store.want = async (...args) => {
      await held;
      return want(...args);
    };
    const ideas = await board(service);
    const wanting = ideas.want("gold", true);
    const reading = ideas.refresh();
    expect(service.calls).toEqual(["load"]);
    release();
    await Promise.all([wanting, reading]);
    expect(service.calls).toEqual(["load", "want", "load"]);
  });

  it("leaves out the parts an app doesn't want", async () => {
    const service = new Service({ yours: [hat({ unseen: true, drawing: { screen: "s", says: "a hat on it" } })], others: [gold], new: { id: "g", spot: "s", name: "it" } });
    const ideas = await board(service, { parts: { board: false, drawings: false } });
    const idea = ideas.mine("q")!;
    expect(ideas.others).toEqual([]);
    expect(ideas.newAt("s")).toBeUndefined();
    expect(ideas.drawing(idea)).toBeUndefined();
    expect(ideas.line(idea)).toBe("a hat on it");
    expect(ideas.news).toBe("There's an answer");
    expect(ideas.beforeSend).toBe("Only we see your idea. Anthropic's AI reads it first.");
    expect(ideas.agent.read().others).toBeUndefined();
  });

  it("takes who reads ideas from the page when the service says", async () => {
    expect((await board(new Service({ readBy: ["Cloudflare"] }))).beforeSend).toContain("Cloudflare's AI reads it first.");
  });

  it("asks for each drawing once, and again only after it failed", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.store.picture = vi.fn(async (name) => {
      if (vi.mocked(service.store.picture!).mock.calls.length === 1) throw new Error("offline");
      return `/drawings/${name}`;
    });
    await expect(ideas.picture("b.png")).rejects.toThrow("offline");
    expect(await ideas.picture("b.png")).toBe("/drawings/b.png");
    expect(await ideas.picture("b.png")).toBe("/drawings/b.png");
    expect(service.store.picture).toHaveBeenCalledTimes(2);
  });

  it("never takes a picture from an address on the page of ideas", async () => {
    const drawing = { screen: "https://elsewhere.example/a.png", says: "a hat on it" };
    const service = new Service({ yours: [hat({ drawing })] });
    delete service.store.picture;
    const ideas = await board(service);
    expect(ideas.drawing(ideas.mine("q")!)).toBeUndefined();
    expect(ideas.line(ideas.mine("q")!)).toBe("a hat on it");
    await expect(ideas.picture(drawing.screen)).rejects.toThrow("no picture");
  });

  it("offers notifications only while the app can still ask", async () => {
    let asked = false;
    const notify = { canAsk: vi.fn(() => !asked), ask: vi.fn(() => { asked = true; }) };
    const ideas = await board(new Service(), { notify });
    expect(ideas.getSnapshot().canNotify).toBe(true);
    expect(notify.ask).not.toHaveBeenCalled();
    await ideas.askToNotify();
    expect(ideas.getSnapshot().canNotify).toBe(false);
    const broken = await board(new Service(), { notify: { canAsk: () => { throw new Error("no"); }, ask: () => { throw new Error("no"); } } });
    await broken.askToNotify();
    expect(broken.getSnapshot().canNotify).toBe(false);
    const without = await board(new Service());
    await without.askToNotify();
    expect(without.getSnapshot().canNotify).toBe(false);
  });
});

describe("getting around an ideas board", () => {
  it("asks the question first when the row is pressed", async () => {
    const ideas = await board(new Service({ yours: [hat({ unseen: true }), { ...brick }] }), { show: vi.fn() });
    expect(ideas.open()).toBe(true);
    expect(ideas.getSnapshot().screen).toEqual({ at: "question", id: "q" });
    expect(ideas.subject?.words).toBe("a hat");
    await ideas.yes("q");
    expect(ideas.getSnapshot().screen).toEqual({ at: "board" });
    expect(ideas.mine("q")!.state).toBe("yes");
    ideas.ask("q");
    expect(ideas.getSnapshot().screen).toEqual({ at: "board" });
  });

  it("asks a question without what went wrong before it", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    service.down = true;
    await ideas.takeDown("q");
    expect(ideas.problem({ id: "q" })).toBeDefined();
    expect(ideas.problem("takeAllBack")).toBeUndefined();
    ideas.ask("q");
    expect(ideas.problem({ id: "q" })).toBeUndefined();
  });

  it("stays where the person is when a yes goes through after they moved on", async () => {
    const service = new Service({ yours: [hat(), hat({ id: "q2", words: "a scarf" })] });
    const ideas = await board(service);
    ideas.ask("q2");
    await ideas.yes("q");
    expect(ideas.getSnapshot().screen).toEqual({ at: "question", id: "q2" });
    ideas.backToBoard();
    expect(ideas.getSnapshot().screen).toEqual({ at: "board" });
  });

  it("closes a question that no longer asks anything", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.ask("q");
    service.page.yours[0]!.state = "yes";
    await ideas.refresh();
    expect(ideas.getSnapshot().screen).toEqual({ at: "board" });
  });

  it("shows a finished idea where it is, once", async () => {
    const show = vi.fn();
    const service = new Service({ yours: [{ ...brick }] });
    const ideas = await board(service, { show });
    expect(ideas.hasUnseen).toBe(true);
    expect(ideas.open()).toBe(false);
    expect(show.mock.calls).toEqual([["wheel.brick"]]);
    expect(ideas.getSnapshot().landing).toMatchObject({ id: "brick", spot: "wheel.brick", isYours: true });
    ideas.left("somewhere.else");
    expect(ideas.getSnapshot().landing).toBeDefined();
    ideas.left("wheel.brick");
    expect(ideas.getSnapshot().landing).toBeUndefined();
    expect(ideas.news).toBeUndefined();
    expect(service.seen).toEqual([{ id: "brick", state: "in" }]);
    expect(ideas.open()).toBe(true);
  });

  it("opens the board when a finished idea is in a newer version, or the app can't go there", async () => {
    const show = vi.fn();
    const newer = await board(new Service({ yours: [{ ...brick, update: true }], others: [{ ...gold, id: "o", place: "in", spot: "s", update: true }] }), { show });
    expect(newer.open()).toBe(true);
    newer.show("brick");
    expect(newer.spot("o")).toBeUndefined();
    expect(show).not.toHaveBeenCalled();
    const nowhere = await board(new Service({ yours: [{ ...brick }] }));
    expect(nowhere.spot("brick")).toBeUndefined();
    expect(nowhere.open()).toBe(true);
  });

  it("frames somebody else's idea only for somebody who wanted it", async () => {
    const others = [{ ...gold, place: "in", spot: "a" }, { ...gold, id: "w", place: "in", spot: "b", wanted: true, unseen: true }];
    const ideas = await board(new Service({ others }), { show: vi.fn() });
    ideas.show("gold");
    expect(ideas.getSnapshot().landing).toBeUndefined();
    expect(ideas.open()).toBe(false);
    expect(ideas.getSnapshot().landing).toMatchObject({ id: "w", isYours: false, words: undefined });
  });

  it("tells the service what was seen in the service's own states, and goes on when that fails", async () => {
    const service = new Service({
      yours: [hat({ id: "a", state: "kept", unseen: true }), hat({ id: "b", state: "deciding", unseen: true })],
      others: [{ ...gold, id: "c", place: "building", wanted: true, unseen: true }, { ...gold, unseen: true }],
    });
    const ideas = await board(service);
    const all = ["a", "b", "c", "gold"];
    ideas.saw(all);
    ideas.saw(all);
    expect(service.calls.filter((call) => call === "saw")).toEqual(["saw"]);
    expect(service.seen).toEqual([{ id: "a", state: "kept" }, { id: "b", state: "deciding" }, { id: "c", state: "building" }, { id: "gold", state: "idea" }]);
    expect(ideas.hasUnseen).toBe(false);
    await ideas.refresh();
    service.down = true;
    ideas.saw(all);
    expect(ideas.hasUnseen).toBe(false);
    expect(ideas.getSnapshot().failure).toBeUndefined();
    expect(() => make(new Service()).saw(all)).not.toThrow();
  });

  it("keeps what they saw news on or pressed on a crowded board, until the row is pressed again", async () => {
    const others = Array.from({ length: 16 }, (_, i) => ({ ...gold, id: `${i}`, unseen: i === 2 || i === 14, wanted: i === 15 }));
    const ideas = await board(new Service({ others }));
    const shown = () => ideas.sections.ideas.map(({ id }) => Number(id));
    const first = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15];
    expect(shown()).toEqual(first);
    ideas.saw(["2", "14"]);
    await ideas.want("15", false);
    expect(ideas.others.at(-1)!.wanted).toBe(false);
    expect(shown()).toEqual(first);
    ideas.open();
    expect(shown()).toEqual(first.slice(0, 12));
  });

  it("shows the dot only for news on what the person sent or wanted", async () => {
    const of = async (page: ConstructorParameters<typeof Service>[0]) => (await board(new Service(page))).hasUnseen;
    expect(await of({ others: [{ ...gold, unseen: true }, { ...gold, id: "w", wanted: true }] })).toBe(false);
    expect(await of({ others: [{ ...gold, wanted: true, unseen: true }] })).toBe(true);
    expect(await of({ yours: [hat({ unseen: true })] })).toBe(true);
    expect(make(new Service()).hasUnseen).toBe(false);
  });

  it("keeps a new thing's line until the person leaves it", async () => {
    const made = { id: "gold", spot: "wheel.gold", name: "the gold one" };
    const service = new Service({ new: made });
    const ideas = await board(service);
    expect(ideas.newAt("elsewhere")).toBeUndefined();
    ideas.met(made);
    expect(service.seen).toEqual([{ id: "gold", state: "in" }]);
    expect(ideas.newAt("wheel.gold")).toEqual(made);
    service.page = { ...service.page, new: { ...made, id: "silver", name: "the silver one" } };
    await ideas.refresh();
    expect(ideas.newAt("wheel.gold")).toEqual(made);
    ideas.leftNew(made);
    expect(ideas.newAt("wheel.gold")?.name).toBe("the silver one");
    service.page = { ...service.page, new: made };
    await ideas.refresh();
    ideas.leftNew(made);
    expect(ideas.newAt("wheel.gold")).toBeUndefined();
  });
});

describe("sending an idea", () => {
  it("keeps the random bits outside a send id's UUID version and variant", async () => {
    const random = vi.spyOn(crypto, "getRandomValues").mockImplementation((bytes) => {
      if (bytes instanceof Uint8Array) bytes.fill(255);
      return bytes;
    });
    try {
      const service = new Service();
      const ideas = await board(service);
      await write(ideas, "a hat");
      expect(service.sent[0]!.id).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
    } finally {
      random.mockRestore();
    }
  });

  it("keeps the words when it fails, and sends the same idea the next time", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.down = true;
    await write(ideas, "  a hat ");
    expect(ideas.problem("send")).toBe("That didn't send. Check your connection and send it again.");
    expect(ideas.problem("takeAllBack")).toBeUndefined();
    expect(ideas.problem({ id: "a" })).toBeUndefined();
    expect(ideas.getSnapshot().draft).toBe("  a hat ");
    service.down = false;
    await ideas.send();
    expect(ideas.problem("send")).toBeUndefined();
    expect(ideas.getSnapshot().draft).toBe("");
    expect(service.sent.map(({ words }) => words)).toEqual(["a hat", "a hat"]);
    expect(new Set(service.sent.map(({ id }) => id)).size).toBe(1);
    expect(service.sent[0]!.id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    expect(yours(ideas)).toEqual(["a hat"]);
  });

  it("sends only when there are words, the board is open and no picture is still opening", async () => {
    const service = new Service({ open: false, yours: [hat()] });
    const ideas = await board(service);
    await write(ideas, "a scarf");
    ideas.changeWords("q");
    expect(ideas.canSend).toBe(true);
    ideas.setDraft("  ");
    expect(ideas.canSend).toBe(false);
    ideas.setDraft("a hat");
    ideas.backToBoard();
    service.page.open = true;
    await ideas.refresh();
    expect(ideas.canSend).toBe(true);
    const adding = ideas.addPhoto(Promise.resolve(new Blob(["1"])));
    expect(ideas.canSend).toBe(false);
    await adding;
    expect(ideas.canSend).toBe(true);
    expect(service.sent).toEqual([]);
  });

  it("says what comes next on an idea sent here, in the app's own words when it has them", async () => {
    const says = async (options: Partial<IdeasOptions>) => {
      const ideas = await board(new Service({ yours: [hat({ id: "old", state: "sent" })] }), options);
      await write(ideas, "a scarf");
      return ideas.getSnapshot().page!.yours.map((idea) => ideas.answer(idea));
    };
    expect(await says({})).toEqual(["Sent. You'll usually get an answer in a few minutes.", "No answer yet."]);
    expect(await says({ sent: "Sent. We read these on Fridays." })).toEqual(["Sent. We read these on Fridays.", "No answer yet."]);
  });

  it("swings the idea just sent onto the board once", async () => {
    const ideas = await board(new Service());
    await write(ideas, "a hat");
    const id = ideas.getSnapshot().justSent!;
    ideas.settled("another");
    expect(ideas.getSnapshot().justSent).toBe(id);
    ideas.settled(id);
    expect(ideas.getSnapshot().justSent).toBeUndefined();
  });

  it("reads the page again a little after a send, so one that became two shows both", async () => {
    vi.useFakeTimers();
    const service = new Service();
    const ideas = await board(service, { readAfter: undefined });
    service.readsInto = ["a hat", "a scarf"];
    await write(ideas, "a hat and a scarf");
    await vi.advanceTimersByTimeAsync(11_999);
    expect(yours(ideas)).toEqual(["a hat and a scarf"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(yours(ideas)).toEqual(["a hat", "a scarf"]);
  });

  it("changes the idea that may have arrived when the words are edited after a lost reply", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    await write(ideas, "a red hat");
    expect(ideas.getSnapshot().draft).toBe("");
    expect(service.page.yours.map(({ words }) => words)).toEqual(["a red hat"]);
    expect(yours(ideas)).toEqual(["a red hat"]);
  });

  it("lets go of the paper once the page shows that a send with no answer arrived, and never replaces it", async () => {
    const service = new Service();
    const ideas = await board(service);
    const photo = new Blob(["1"]);
    service.losesReply = true;
    ideas.setPhoto(photo);
    await write(ideas, "a hat");
    expect(ideas.problem("send")).toBeDefined();
    await ideas.refresh();
    const { id } = service.sent[0]!;
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", photo: undefined, sendFailure: undefined, justSent: id });
    expect(ideas.answer(ideas.mine(id)!)).toBe("Sent. You'll usually get an answer in a few minutes.");
    await write(ideas, "a dark theme");
    expect(yours(ideas)).toEqual(["a dark theme", "a hat"]);
  });

  it("keeps what they wrote since, when the page shows that a send with no answer arrived", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    ideas.setDraft("a dark theme");
    expect(ideas.problem("send")).toBeDefined();
    await ideas.refresh();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a dark theme", justSent: undefined, sendFailure: undefined });
    await ideas.send();
    expect(yours(ideas)).toEqual(["a dark theme", "a hat"]);
    service.losesReply = true;
    await write(ideas, "a scarf");
    const photo = new Blob(["1"]);
    ideas.setPhoto(photo);
    await ideas.refresh();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a scarf", photo });
  });

  it("lets go of the paper when a send with no answer arrived, though the service wrote its words another way", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    service.page.yours[0]!.words = "A HAT";
    await ideas.refresh();
    expect(ideas.getSnapshot().draft).toBe("");
    service.losesReply = true;
    await expect(ideas.agent.run({ action: "send", words: "a scarf" })).rejects.toThrow("That didn't send.");
    service.page.yours[0]!.words = "A SCARF";
    await ideas.refresh();
    await ideas.agent.run({ action: "send", words: "a scarf" });
    expect(yours(ideas)).toEqual(["A SCARF", "A HAT"]);
  });

  it("keeps words whose change had no answer until the page shows that change", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    service.down = true;
    await write(ideas, "a cap");
    service.down = false;
    await ideas.refresh();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a cap", sendFailure: undefined });
  });

  it("lets go of the paper that waits while another idea's words change, when what was on it arrived", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a scarf");
    ideas.changeWords("q");
    ideas.setDraft("a red hat");
    await ideas.refresh();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a red hat", justSent: undefined });
    ideas.backToBoard();
    expect(ideas.getSnapshot().draft).toBe("");
    service.losesReply = true;
    await write(ideas, "a coat");
    ideas.setDraft("a tie");
    ideas.changeWords("q");
    await ideas.refresh();
    ideas.backToBoard();
    await ideas.send();
    expect(yours(ideas)).toEqual(["a tie", "a coat", "a scarf", "a hat"]);
  });

  it("replaces every part when an idea that became two is edited after a lost reply", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat and a scarf");
    service.split(service.sent[0]!.id, ["a hat", "and a scarf"]);
    await ideas.refresh();
    expect(yours(ideas)).toHaveLength(2);
    await write(ideas, "a red hat");
    expect(yours(ideas)).toEqual(["a red hat"]);
    expect(service.sent).toHaveLength(1);
  });

  it("shows the first words again when they are put back after two lost replies", async () => {
    const service = new Service();
    const ideas = await board(service);
    for (const words of ["a hat", "a red hat"]) {
      service.losesReply = true;
      await write(ideas, words);
      expect(ideas.problem("send")).toBeDefined();
    }
    await write(ideas, "a hat");
    expect(service.page.yours.map(({ words }) => words)).toEqual(["a hat"]);
    expect(yours(ideas)).toEqual(["a hat"]);
  });

  it("leaves the first alone when an edit after a lost reply is refused, since the page shows it by then", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    await write(ideas, "a very tall hat ".repeat(200));
    expect(ideas.problem("send")).toBe("That's too long.");
    await write(ideas, "a tall hat");
    expect(yours(ideas)).toEqual(["a tall hat", "a hat"]);
    expect(service.page.yours).toHaveLength(2);
  });

  it("makes an edit after a lost reply an idea of its own once the first has its answer", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    service.refusal = "That one has its answer.";
    await write(ideas, "a red hat");
    expect(ideas.problem("send")).toBeUndefined();
    expect(yours(ideas)).toEqual(["a red hat", "a hat"]);
  });

  it("never sends again what was taken off the paper", async () => {
    const service = new Service();
    const ideas = await board(service);
    const photo = new Blob(["1"]);
    service.down = true;
    ideas.setPhoto(photo);
    await write(ideas, "a hat");
    service.down = false;
    ideas.setPhoto(undefined);
    await ideas.send();
    expect(service.sent.map((idea) => idea.photo)).toEqual([photo, undefined]);
    expect(yours(ideas)).toEqual(["a hat"]);
    service.down = true;
    await write(ideas, "my secret");
    service.down = false;
    await write(ideas, "a scarf");
    expect(service.sent.map(({ words }) => words)).toEqual(["a hat", "a hat", "my secret", "a scarf"]);
    expect(yours(ideas)).toEqual(["a scarf", "a hat"]);
  });

  it.each(["everything", "it"])("can send an idea again after the person took %s back", async (what) => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    await ideas.refresh();
    const { id } = ideas.getSnapshot().page!.yours[0]!;
    await (what === "it" ? ideas.takeDown(id) : ideas.takeAllBack());
    expect(yours(ideas)).toEqual([]);
    await write(ideas, "a hat");
    expect(ideas.problem("send")).toBeUndefined();
    expect(yours(ideas)).toEqual(["a hat"]);
  });

  it("says a send failed when the store gives back no idea", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.store.send = async () => ({}) as IdeaMineInput;
    await write(ideas, "a hat");
    expect(ideas.problem("send")).toBe("That didn't send. Check your connection and send it again.");
  });
});

describe("changing the words of an idea", () => {
  it("keeps a sent idea's words open for editing across a refresh", async () => {
    const ideas = await board(new Service({ yours: [hat({ state: "sent" })] }));
    ideas.changeWords("q");
    ideas.setDraft("a red hat");
    await ideas.refresh();
    expect(ideas.getSnapshot()).toMatchObject({ screen: { at: "rewording", id: "q" }, draft: "a red hat" });
  });

  it("hands the other writing back once the new words are sent", async () => {
    const ideas = await board(new Service({ yours: [hat()] }));
    ideas.setDraft("something else");
    ideas.changeWords("q");
    expect(ideas.getSnapshot().draft).toBe("a hat");
    // Closing the page and coming back finds it as it was left.
    expect(ideas.open()).toBe(true);
    expect(ideas.getSnapshot().screen).toEqual({ at: "rewording", id: "q" });
    ideas.changeWords("q");
    ideas.ask("q");
    expect(ideas.sections.isCut).toBe(false);
    await write(ideas, "a tall hat");
    expect(yours(ideas)).toEqual(["a tall hat"]);
    expect(ideas.getSnapshot()).toMatchObject({ draft: "something else", screen: { at: "board" } });
  });

  it("leaves the idea as it was when the person goes back, but not while its words are being sent", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    const { held, release } = hold();
    const changeWords = service.store.changeWords;
    service.store.changeWords = async (...args) => {
      await held;
      return changeWords(...args);
    };
    ideas.setDraft("something else");
    ideas.changeWords("q");
    ideas.setDraft("a tall hat");
    ideas.backToBoard();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "something else", screen: { at: "board" } });
    ideas.changeWords("q");
    ideas.setDraft("a tall hat");
    const sending = ideas.send();
    ideas.backToBoard();
    expect(ideas.getSnapshot().screen.at).toBe("rewording");
    release();
    await sending;
    expect(yours(ideas)).toEqual(["a tall hat"]);
  });

  it("keeps words that came too late on the paper, ready to send as a new idea", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    service.refusal = "There's an answer already, so send that as a new idea.";
    ideas.changeWords("q");
    await write(ideas, "a red hat");
    expect(ideas.problem("send")).toBe("There's an answer already, so send that as a new idea.");
    expect(ideas.getSnapshot()).toMatchObject({ screen: { at: "board" }, draft: "a red hat" });
    expect(yours(ideas)).toEqual(["a hat"]);
    await ideas.send();
    expect(ideas.problem("send")).toBeUndefined();
    expect(yours(ideas)).toEqual(["a red hat", "a hat"]);
  });

  it("keeps both the new words and what was being written before, when the new words came too late", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    service.refusal = "There's an answer already, so send that as a new idea.";
    ideas.setDraft("something else");
    ideas.changeWords("q");
    await write(ideas, "a red hat");
    expect(ideas.getSnapshot()).toMatchObject({ screen: { at: "board" }, draft: "a red hat" });
    expect(ideas.problem("send")).toBe("There's an answer already, so send that as a new idea.");
    await ideas.send();
    expect(yours(ideas)).toEqual(["a red hat", "a hat"]);
    expect(ideas.getSnapshot()).toMatchObject({ screen: { at: "board" }, draft: "something else", sendFailure: undefined });
  });

  it("gives back the paper that waits, with its picture, when new words that were refused are cleared", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    const photo = new Blob(["1"]);
    ideas.setPhoto(photo);
    ideas.changeWords("q");
    expect(ideas.getSnapshot().photo).toBeUndefined();
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a red hat", photo: undefined });
    const other = new Blob(["2"]);
    ideas.leavePaper();
    ideas.setPhoto(other);
    ideas.setDraft("");
    ideas.leavePaper();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", photo: other, sendFailure: "Too late." });
    ideas.setPhoto(undefined);
    expect(ideas.getSnapshot()).toMatchObject({ photo: undefined, sendFailure: undefined });
    ideas.leavePaper();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", photo });
    ideas.setPhoto(undefined);
    ideas.leavePaper();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", photo: undefined });
  });

  it("never puts the paper that waits under what the person types after clearing refused words", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("something else");
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    ideas.setDraft("");
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", sendFailure: undefined });
    await write(ideas, "a blue hat");
    expect(yours(ideas)).toEqual(["a blue hat", "a hat"]);
    expect(ideas.getSnapshot().draft).toBe("something else");
  });

  it("goes back to the paper that waits after another idea's words change, not to the one that was cleared", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("something else");
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    ideas.setDraft("");
    ideas.changeWords("q");
    ideas.backToBoard();
    expect(ideas.getSnapshot().draft).toBe("something else");
  });

  it("sends one idea when the words are edited while the first send is only late", async () => {
    const service = new Service();
    const ideas = await board(service);
    const { send } = service.store;
    let late: (() => Promise<unknown>) | undefined;
    service.store.send = async (idea) => {
      service.store.send = send;
      late = () => send(idea);
      throw new Error("no answer");
    };
    await write(ideas, "a hat");
    await write(ideas, "a cap");
    await expect(late!()).rejects.toThrow("You took that one back.");
    await ideas.refresh();
    expect(yours(ideas)).toEqual(["a cap"]);
  });

  it("puts no other paper in place of one whose send arrived, until the person leaves it", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("something else");
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    service.losesReply = true;
    await ideas.send();
    await ideas.refresh();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", sendFailure: undefined });
    ideas.leavePaper();
    expect(ideas.getSnapshot().draft).toBe("something else");
  });

  it("sends an idea once when its paper was cleared and left after a lost reply, and another went first", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("something else");
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    service.losesReply = true;
    await ideas.send();
    ideas.setDraft("");
    ideas.leavePaper();
    ideas.leavePaper();
    // The page that would show it isn't read in between.
    const { load } = service.store;
    service.store.load = () => Promise.reject(new Error("offline"));
    await ideas.send();
    service.store.load = load;
    await write(ideas, "a red hat");
    expect(yours(ideas).sort()).toEqual(["a hat", "a red hat", "something else"]);
  });

  it("lets go of a cleared paper once the page shows what it sent", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("something else");
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    service.losesReply = true;
    await ideas.send();
    ideas.setDraft("");
    ideas.leavePaper();
    await ideas.refresh();
    await ideas.send();
    await write(ideas, "a red hat");
    expect(yours(ideas)).toEqual(["a red hat", "something else", "a red hat", "a hat"]);
  });

  it("has a paper on a shut board while something is on one, in use or waiting", async () => {
    const service = new Service({ open: false, yours: [hat()] });
    const ideas = await board(service);
    expect(ideas.hasPaper).toBe(false);
    ideas.setDraft("something else");
    expect(ideas.hasPaper).toBe(true);
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    ideas.setDraft("");
    expect(ideas.hasPaper).toBe(true);
    ideas.leavePaper();
    ideas.setDraft("");
    expect(ideas.hasPaper).toBe(false);
  });

  it("drops a refusal's reason when the picture that was opening fails and nothing is left on the paper", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    const { held, release } = hold();
    const adding = ideas.addPhoto(held.then(() => Promise.reject(new Error("not a picture"))));
    ideas.setDraft("");
    expect(ideas.getSnapshot().sendFailure).toBe("Too late.");
    release();
    await adding;
    expect(ideas.getSnapshot()).toMatchObject({ sendFailure: undefined, pictureFailed: true });
  });

  it("sends an agent's words as a new idea once a page shows that the first one's words changed", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await expect(ideas.agent.run({ action: "send", words: "a hat" })).rejects.toThrow("That didn't send.");
    await ideas.refresh();
    const { id } = ideas.getSnapshot().page!.yours[0]!;
    service.losesReply = true;
    await expect(ideas.agent.run({ action: "change-words", id, words: "a cap" })).rejects.toThrow("That didn't send.");
    await ideas.agent.run({ action: "send", words: "a hat" });
    await ideas.refresh();
    expect(yours(ideas)).toEqual(["a cap"]);
    await ideas.agent.run({ action: "send", words: "a hat" });
    expect(yours(ideas)).toEqual(["a hat", "a cap"]);
  });

  it("leaves the first idea when it did arrive and its words can't change any more", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    service.refusal = "Too late.";
    await write(ideas, "a cap");
    expect(yours(ideas)).toEqual(["a cap", "a hat"]);
    expect(service.calls).not.toContain("takeDown");
  });

  it("changes nothing when an agent tries a send again that arrived, after a change to it was refused", async () => {
    for (const by of ["agent", "person"]) {
      const service = new Service();
      const ideas = await board(service);
      service.losesReply = true;
      await expect(ideas.agent.run({ action: "send", words: "a hat" })).rejects.toThrow("That didn't send.");
      await ideas.refresh();
      const { id } = ideas.getSnapshot().page!.yours[0]!;
      service.refusal = "Too late.";
      if (by === "agent") await expect(ideas.agent.run({ action: "change-words", id, words: "a cap" })).rejects.toThrow("Too late.");
      else {
        ideas.changeWords(id);
        await write(ideas, "a cap");
      }
      await ideas.agent.run({ action: "send", words: "a hat" });
      expect(yours(ideas), by).toEqual(["a hat"]);
    }
  });

  it("sends an idea once when its words were cleared after a lost reply and written again", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a hat");
    ideas.setDraft("");
    ideas.leavePaper();
    await write(ideas, "a hat");
    expect(yours(ideas)).toEqual(["a hat"]);
  });

  it("keeps the reason with refused words while another idea's words change, and through what goes wrong elsewhere", async () => {
    const service = new Service({ yours: [hat(), hat({ id: "q2", words: "a scarf" })] });
    const ideas = await board(service);
    service.refusal = "Too late.";
    ideas.changeWords("q");
    await write(ideas, "a red hat");
    ideas.changeWords("q2");
    expect(ideas.problem("send")).toBeUndefined();
    ideas.backToBoard();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a red hat", sendFailure: "Too late." });
    service.down = true;
    await ideas.takeDown("q2");
    ideas.ask("q");
    ideas.backToBoard();
    expect(ideas.problem("send")).toBe("Too late.");
    expect(ideas.agent.read().problem).toBe("Too late.");
  });

  it("puts a picture that is still opening on the paper it was picked for, whatever happens to that paper meanwhile", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    const photo = new Blob(["1"]);
    const opens = () => {
      const { held, release } = hold();
      return { adding: ideas.addPhoto(held.then(() => photo)), release };
    };
    // Its words are cleared while another paper waits.
    ideas.setDraft("something else");
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    const first = opens();
    ideas.setDraft("");
    ideas.leavePaper();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", isAddingPicture: true });
    first.release();
    await first.adding;
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", photo, isAddingPicture: false });
    ideas.setPhoto(undefined);
    ideas.leavePaper();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "something else", photo: undefined });
    // Its words arrive while another idea's words change.
    service.losesReply = true;
    await write(ideas, "a scarf");
    const second = opens();
    ideas.changeWords("q");
    expect(ideas.getSnapshot().isAddingPicture).toBe(false);
    await ideas.refresh();
    second.release();
    await second.adding;
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a hat", photo: undefined });
    ideas.backToBoard();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a scarf", photo, isAddingPicture: false });
    await ideas.send();
    expect(yours(ideas)).toEqual(["a scarf", "a scarf", "a hat"]);
  });

  it("says on its own paper that a picture didn't open", async () => {
    const ideas = await board(new Service({ yours: [hat()] }));
    const { held, release } = hold();
    ideas.setDraft("a scarf");
    const adding = ideas.addPhoto(held.then(() => Promise.reject(new Error("not a picture"))));
    ideas.changeWords("q");
    release();
    await adding;
    expect(ideas.getSnapshot().pictureFailed).toBe(false);
    ideas.backToBoard();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "a scarf", pictureFailed: true, isAddingPicture: false });
  });

  it("never replaces a send with no answer with new words that another idea refused", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a scarf");
    // The board still doesn't show it, as when the service is slow to list it.
    const { load } = service.store;
    service.store.load = async () => {
      const page = (await load()) as Page;
      return { ...page, yours: page.yours.filter(({ words }) => words !== "a scarf") };
    };
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a red hat");
    await ideas.send();
    expect(service.page.yours.map(({ words }) => words).sort()).toEqual(["a hat", "a red hat", "a scarf"]);
    expect(ideas.getSnapshot().draft).toBe("a scarf");
    await ideas.send();
    expect(service.page.yours).toHaveLength(3);
  });

  it("starts only on an idea whose words can still change", async () => {
    const ideas = await board(new Service({ yours: [{ ...brick }] }));
    ideas.changeWords("brick");
    ideas.changeWords("missing");
    expect(ideas.getSnapshot().screen).toEqual({ at: "board" });
  });
});

describe("wanting, reporting and taking back", () => {
  it("undoes a want that doesn't go through, and says so on that idea", async () => {
    const service = new Service({ others: [{ ...gold }] });
    const ideas = await board(service);
    service.down = true;
    await ideas.want("gold", true);
    expect(ideas.others[0]!.wanted).toBe(false);
    expect(ideas.problem({ id: "gold" })).toBe("That didn't go through. Check your connection and try again.");
    expect(ideas.getSnapshot().failure).toEqual({ of: "idea", id: "gold", says: ideas.problem({ id: "gold" }) });
    service.down = false;
    await ideas.want("gold", true);
    expect(ideas.problem({ id: "gold" })).toBeUndefined();
    expect(ideas.others[0]!.count).toBe(2);
    await ideas.want("gold", false);
    expect(ideas.others[0]!.count).toBeUndefined();
  });

  it("wants only what isn't in yet, and one change at a time", async () => {
    const service = new Service({ others: [{ ...gold }, { ...gold, id: "in", place: "in" }] });
    const ideas = await board(service);
    await ideas.want("in", true);
    await ideas.want("missing", true);
    await ideas.want("gold", false);
    await Promise.all([ideas.want("gold", true), ideas.want("gold", false)]);
    expect(service.calls).toEqual(["load", "want"]);
    expect(ideas.others[0]!.wanted).toBe(true);
  });

  it("shows the service's reason when it refuses, then reads the page again", async () => {
    const service = new Service({ others: [{ ...gold }] });
    const ideas = await board(service);
    service.store.want = async () => {
      service.page.others = [];
      throw new IdeasRefusal("That one's gone.");
    };
    await ideas.want("gold", true);
    expect(ideas.problem({ id: "gold" })).toBe("That one's gone.");
    expect(ideas.others).toEqual([]);
    service.page.others = [{ ...gold }];
    await ideas.refresh();
    service.store.want = async () => ({}) as IdeaOtherInput;
    await ideas.want("gold", true);
    expect(ideas.others[0]!.wanted).toBe(false);
  });

  it("hides a reported idea at once, and puts it back where it was when that fails", async () => {
    const others = [{ ...gold, id: "a" }, { ...gold }, { ...gold, id: "ours", canReport: false }];
    const service = new Service({ others });
    const ideas = await board(service);
    const ids = () => ideas.others.map(({ id }) => id);
    service.down = true;
    const reporting = ideas.report("gold");
    expect(ids()).toEqual(["a", "ours"]);
    await reporting;
    expect(ids()).toEqual(["a", "gold", "ours"]);
    expect(ideas.problem({ id: "gold" })).toBeDefined();
    service.down = false;
    await ideas.report("gold");
    await ideas.report("ours");
    expect(ids()).toEqual(["a", "ours"]);
  });

  it("takes everything back, once, after what is still on its way", async () => {
    const service = new Service({ yours: [{ ...brick }], others: [{ ...gold }, { ...gold, id: "w", wanted: true }] });
    const ideas = await board(service);
    const wanting = ideas.want("gold", true);
    const taking = ideas.takeAllBack();
    expect(await ideas.takeAllBack()).toBe(false);
    await ideas.takeDown("brick");
    expect(await taking).toBe(true);
    await wanting;
    expect(service.calls.filter((call) => call !== "load")).toEqual(["want", "takeAllBack"]);
    expect(yours(ideas)).toEqual([]);
    expect(ideas.others.map(({ wanted }) => wanted)).toEqual([false, false]);
  });

  it("sends nothing new while everything is being taken back, and keeps the words", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("a scarf");
    const back = ideas.takeAllBack();
    expect(ideas.canSend).toBe(false);
    const meanwhile = await Promise.allSettled([
      ideas.send(),
      ideas.agent.run({ action: "take-all-back" }),
      ideas.agent.run({ action: "send", words: "a coat" }),
    ]);
    const refused = { status: "rejected", reason: new Error("Their ideas are being taken back. Try again when that's done.") };
    expect(meanwhile).toEqual([{ status: "fulfilled", value: undefined }, refused, refused]);
    await back;
    expect(service.sent).toEqual([]);
    expect(ideas.getSnapshot().draft).toBe("a scarf");
    expect(ideas.canSend).toBe(true);
  });

  it("keeps everything and says so when taking back fails", async () => {
    const service = new Service({ yours: [{ ...brick }] });
    const ideas = await board(service);
    service.down = true;
    expect(await ideas.takeAllBack()).toBe(false);
    expect(ideas.problem("takeAllBack")).toBe("That didn't go through. Check your connection and try again.");
    expect(yours(ideas)).toHaveLength(1);
  });

  it("takes back what may be there before the page has loaded", async () => {
    const service = new Service({ others: [gold] });
    const ideas = make(service);
    expect(await ideas.takeAllBack()).toBe(true);
    expect(ideas.others).toHaveLength(1);
  });
});

describe("an agent on an ideas board", () => {
  it("sends, rewords, wants and takes back, and leaves what the person is writing alone", async () => {
    const ideas = await board(new Service({ others: [{ ...gold, line: "It shines." }] }));
    ideas.setDraft("what the person was writing");
    const { agent } = ideas;
    expect(agent.actions().map(({ id }) => id)).toEqual(["send", "want", "report"]);
    const [idea] = (await agent.run({ action: "send", words: " a hat " })).yours;
    expect(idea).toMatchObject({ words: "a hat", state: "sent" });
    const { id } = idea!;
    expect((await agent.run({ action: "change-words", id, words: "a tall hat" })).yours).toMatchObject([{ words: "a tall hat" }]);
    expect((await agent.run({ action: "want", id: "gold", on: true })).others).toMatchObject([
      { id: "gold", wanted: true, line: "It shines.", says: "You and 2 others want this. We'll tell you when it's in the app." },
    ]);
    expect((await agent.run({ action: "take-down", id })).yours).toEqual([]);
    expect((await agent.run({ action: "report", id: "gold" })).others).toEqual([]);
    expect(ideas.getSnapshot().draft).toBe("what the person was writing");
  });

  it("answers a question, shows a finished idea and takes everything back", async () => {
    const show = vi.fn();
    const service = new Service({
      yours: [hat({ unseen: true, drawing: { screen: "s", says: "a hat on it" } }), { ...brick }],
      others: [{ ...gold, place: "in", spot: "wheel.gold", wanted: true }, { ...gold, id: "n", place: "no" }],
    });
    const ideas = await board(service, { show });
    const { agent } = ideas;
    expect(agent.read()).toMatchObject({ news: "There's a drawing of your idea", yours: [{ drawing: "a hat on it" }, {}], others: [{ says: "You wanted this too" }, { says: undefined }] });
    expect(agent.actions().map(({ id, ideas: works }) => [id, works])).toEqual([
      ["send", undefined], ["report", ["gold", "n"]], ["yes", ["q"]], ["change-words", ["q"]], ["take-down", ["q"]], ["show", ["brick", "gold"]], ["take-all-back", undefined],
    ]);
    expect((await agent.run({ action: "yes", id: "q" })).yours[0]!.state).toBe("yes");
    await agent.run({ action: "show", id: "brick" });
    expect(show).toHaveBeenCalledWith("wheel.brick");
    expect((await agent.run({ action: "take-all-back" })).yours).toEqual([]);
    await expect(agent.run({ action: "take-all-back" })).rejects.toThrow("isn't offered now");
  });

  it("sends the same idea when an agent tries again after a lost reply, and a new one after an answer", async () => {
    const service = new Service();
    const ideas = await board(service);
    const send = (words: string) => ideas.agent.run({ action: "send", words });
    service.losesReply = true;
    await expect(send("a hat")).rejects.toThrow("That didn't send.");
    await send("a hat");
    expect(service.page.yours).toHaveLength(1);
    await send("a hat");
    expect(service.page.yours).toHaveLength(2);
    // The page shows this one before the agent tries again, so there's nothing to send.
    service.losesReply = true;
    await expect(send("a scarf")).rejects.toThrow("That didn't send.");
    await ideas.refresh();
    await send("a scarf");
    expect(service.page.yours).toHaveLength(3);
    // Since then the same words are a new idea: once its words changed, or it was taken down.
    for (const after of ["change", "change by hand", "take down", "take back"]) {
      service.losesReply = true;
      await expect(send(after)).rejects.toThrow("That didn't send.");
      await ideas.refresh();
      const { id } = ideas.getSnapshot().page!.yours.find(({ words }) => words === after)!;
      if (after === "change") await ideas.agent.run({ action: "change-words", id, words: "changed" });
      else if (after === "change by hand") {
        ideas.changeWords(id);
        await write(ideas, "changed too");
      } else await ideas.agent.run(after === "take down" ? { action: "take-down", id } : { action: "take-all-back" });
      await send(after);
      expect(yours(ideas)).toContain(after);
    }
    // Taking one down forgets nothing about another.
    service.losesReply = true;
    await expect(send("a coat")).rejects.toThrow("That didn't send.");
    await send("a tie");
    await ideas.agent.run({ action: "take-down", id: ideas.getSnapshot().page!.yours.find(({ words }) => words === "a tie")!.id });
    await send("a coat");
    expect(service.page.yours.filter(({ words }) => words === "a coat")).toHaveLength(1);
    const long = "a very tall hat ".repeat(200);
    const ids: string[] = [];
    const { store } = ideas.options;
    const refusing = createIdeas({
      ...ideas.options,
      store: { ...store, send: async ({ id }) => {
        ids.push(id);
        throw new IdeasRefusal("That's too long.");
      } },
    });
    for (let tries = 0; tries < 2; tries++) await expect(refusing.agent.run({ action: "send", words: long })).rejects.toThrow("too long");
    expect(new Set(ids).size).toBe(2);
  });

  it.each([
    [
      "changed by the person",
      async (ideas: Ideas) => {
        ideas.changeWords(ideas.getSnapshot().page!.yours[0]!.id);
        await write(ideas, "a hat");
      },
      ["a scarf", "a hat"],
    ],
    ["taken down", (ideas: Ideas) => ideas.agent.run({ action: "take-down", id: ideas.getSnapshot().page!.yours[0]!.id }), ["a scarf"]],
    ["taken back with the rest", (ideas: Ideas) => ideas.agent.run({ action: "take-all-back" }), ["a scarf"]],
    ["changed", (ideas: Ideas) => ideas.agent.run({ action: "change-words", id: ideas.getSnapshot().page!.yours[0]!.id, words: "a hat" }), ["a scarf", "a hat"]],
  ] as const)("sends an agent's words as a new idea when the first was %s before its own send was over", async (_, change, left) => {
    const service = new Service();
    const ideas = make(service);
    service.down = true;
    await ideas.refresh();
    service.down = false;
    // The first is on the board, and its send waits for the page that never loaded.
    const { held, release } = hold();
    service.duringLoad = () => held;
    const send = () => ideas.agent.run({ action: "send", words: "a scarf" });
    const first = send();
    await expect.poll(() => ideas.getSnapshot().busy.size === 0 && yours(ideas).length).toBe(1);
    // It's sent again from the very update that shows the first one gone.
    const again: Promise<unknown>[] = [];
    const stop = ideas.subscribe(() => {
      if (again.length > 0 || ideas.getSnapshot().isTakingBack || yours(ideas).includes("a scarf")) return;
      again.push(Promise.resolve());
      again.push(send(), send());
    });
    const changed = change(ideas);
    await expect.poll(() => service.sent.length).toBe(2);
    release();
    await Promise.all([first, changed]);
    await Promise.all(again);
    stop();
    expect(service.sent).toHaveLength(2);
    expect(yours(ideas)).toEqual(left);
    expect(service.page.yours.map(({ words }) => words)).toEqual(left);
  });

  it("sends an agent's words as a new idea when the first was taken down on another device", async () => {
    const service = new Service();
    const ideas = await board(service);
    const send = () => ideas.agent.run({ action: "send", words: "a scarf" });
    const lost = async () => {
      service.losesReply = true;
      await expect(send()).rejects.toThrow("That didn't send.");
      await ideas.refresh();
      await service.store.takeDown(ideas.getSnapshot().page!.yours[0]!.id);
      await ideas.refresh();
      expect(yours(ideas)).toEqual([]);
    };
    await lost();
    // One that never got there leaves it as it was.
    service.down = true;
    await expect(send()).rejects.toThrow("That didn't send.");
    service.down = false;
    await send();
    expect(yours(ideas)).toEqual(["a scarf"]);
    expect(new Set(service.sent.map(({ id }) => id)).size).toBe(2);

    // Two at once are one idea.
    await ideas.agent.run({ action: "take-down", id: ideas.getSnapshot().page!.yours[0]!.id });
    await lost();
    await Promise.all([send(), send()]);
    expect(yours(ideas)).toEqual(["a scarf"]);

    // So are two when the first one's start sets off the second.
    await ideas.agent.run({ action: "take-down", id: ideas.getSnapshot().page!.yours[0]!.id });
    await lost();
    let second: Promise<unknown> | undefined;
    const stop = ideas.subscribe(() => {
      if (ideas.getSnapshot().busy.size > 0) second ??= send();
    });
    await send();
    await second;
    stop();
    expect(second).toBeDefined();
    expect(yours(ideas)).toEqual(["a scarf"]);

    await ideas.agent.run({ action: "take-down", id: ideas.getSnapshot().page!.yours[0]!.id });
    await lost();
    // The new one's reply can be lost too, and then it's still one idea.
    service.losesReply = true;
    await expect(send()).rejects.toThrow("That didn't send.");
    await send();
    expect(yours(ideas)).toEqual(["a scarf"]);

    await ideas.agent.run({ action: "take-down", id: ideas.getSnapshot().page!.yours[0]!.id });
    await lost();
    const tried: string[] = [];
    service.store.send = async ({ id }) => {
      tried.push(id);
      throw new IdeasRefusal("Not now.");
    };
    await expect(send()).rejects.toThrow("Not now.");
    expect(new Set(tried).size).toBe(2);
    await expect(send()).rejects.toThrow("Not now.");
    expect(new Set(tried).size).toBe(3);
  });

  it("keeps an empty paper on a shut board while the person is on it", async () => {
    const service = new Service({ open: false });
    const ideas = await board(service);
    const heard = vi.fn();
    ideas.subscribe(heard);
    ideas.setDraft("a red hat");
    ideas.takePaper();
    ideas.setDraft("");
    expect(ideas.isOnPaper).toBe(true);
    expect(ideas.hasPaper).toBe(true);
    expect(ideas.canSend).toBe(false);
    heard.mockClear();
    ideas.leavePaper();
    expect(ideas.isOnPaper).toBe(false);
    expect(ideas.hasPaper).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    ideas.leavePaper();
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("keeps the paper under the person when a page shows its send arrived, and lets it go after a send or on the way back", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.takePaper();
    service.losesReply = true;
    await write(ideas, "a red hat");
    service.page.open = false;
    await ideas.refresh();
    expect(ideas.getSnapshot().draft).toBe("");
    expect(ideas.hasPaper).toBe(true);
    ideas.leavePaper();
    expect(ideas.hasPaper).toBe(false);
    ideas.changeWords("q");
    ideas.takePaper();
    ideas.backToBoard();
    expect(ideas.hasPaper).toBe(false);
    ideas.changeWords("q");
    ideas.takePaper();
    await write(ideas, "a blue hat");
    expect(ideas.hasPaper).toBe(false);
  });

  it("closes the question when an agent changes that idea or takes it down", async () => {
    for (const call of [{ action: "change-words", id: "q", words: "a scarf" }, { action: "take-down", id: "q" }] as const) {
      const ideas = await board(new Service({ yours: [hat()] }));
      ideas.ask("q");
      expect(ideas.getSnapshot().screen.at).toBe("question");
      await ideas.agent.run(call);
      expect(ideas.getSnapshot().screen).toEqual({ at: "board" });
    }
  });

  it("gives the reason in words when a call can't be done", async () => {
    const service = new Service({ yours: [hat()], others: [{ ...gold }] });
    const ideas = await board(service);
    const { agent } = ideas;
    await expect(agent.run({ action: "yes", id: "gold" })).rejects.toThrow("doesn't work for gold");
    await expect(agent.run({ action: "send", words: " " })).rejects.toThrow("no words");
    ideas.changeWords("q");
    await expect(agent.run({ action: "change-words", id: "q", words: "a scarf" })).rejects.toThrow("changing those words themselves");
    ideas.backToBoard();
    const yes = ideas.yes("q");
    await expect(agent.run({ action: "take-down", id: "q" })).rejects.toThrow("still going through");
    await yes;
    service.down = true;
    await expect(agent.run({ action: "send", words: "a scarf" })).rejects.toThrow("That didn't send.");
    await expect(agent.run({ action: "want", id: "gold", on: true })).rejects.toThrow("That didn't go through.");
    await expect(agent.run({ action: "take-all-back" })).rejects.toThrow("That didn't go through.");
  });

  it("offers no send while the board is shut, and loads the board when it sends first", async () => {
    const shut = await board(new Service({ open: false }));
    expect(shut.agent.actions()).toEqual([]);
    await expect(shut.agent.run({ action: "send", words: "a hat" })).rejects.toThrow("isn't offered now");
    const ideas = make(new Service({ others: [gold] }));
    expect(ideas.agent.read().yours).toEqual([]);
    const state = await ideas.agent.run({ action: "send", words: "a hat" });
    expect(state.others).toHaveLength(1);
    expect(state.yours).toHaveLength(1);
  });
});

const idShape = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("an ideas board before and between loads", () => {
  it("says a yes failed when the store gives no idea before the page has loaded", async () => {
    const service = new Service();
    service.store.yes = async () => ({}) as IdeaMineInput;
    const ideas = make(service);
    await ideas.yes("q");
    expect(ideas.problem({ id: "q" })).toBe("That didn't go through. Check your connection and try again.");
    expect(ideas.getSnapshot().page).toBeUndefined();
  });

  it("has nothing on it and nothing under way before it loads", () => {
    const ideas = make(new Service(), { show: vi.fn() });
    expect(ideas.getSnapshot()).toEqual({
      draft: "", photo: undefined, isAddingPicture: false, pictureFailed: false, sendFailure: undefined, page: undefined, screen: { at: "board" }, opensAt: undefined,
      landing: undefined, failure: undefined, didNotLoad: false, isLoading: false, busy: new Set(), isSending: false, isTakingBack: false, justSent: undefined,
      sentHere: new Set(), isPartial: false, canNotify: false,
    });
    expect(ideas.others).toEqual([]);
    expect(ideas.sections).toEqual({ waiting: [], arrived: [], isNew: [], building: [], ideas: [], isCut: false });
    expect(ideas.isOpen).toBe(true);
    expect(ideas.mine("q")).toBeUndefined();
    expect(ideas.newAt("wheel.gold")).toBeUndefined();
    expect(ideas.agent.actions().map(({ id }) => id)).toEqual(["send"]);
    expect(ideas.agent.read()).toMatchObject({ yours: [], others: [] });
    ideas.leftNew({ id: "gold", spot: "wheel.gold", name: "the gold one" });
    expect(ideas.getSnapshot().page).toBeUndefined();
  });

  it("tells whoever watches until they stop", async () => {
    const ideas = make(new Service());
    const watch = vi.fn();
    const stop = ideas.subscribe(watch);
    ideas.setDraft("a");
    expect(watch).toHaveBeenCalledTimes(1);
    stop();
    ideas.setDraft("b");
    expect(watch).toHaveBeenCalledTimes(1);
  });

  it("says when it is loading, and gives up after three pages that were each out of date", async () => {
    const service = new Service();
    const { load } = service.store;
    let after = 3;
    const ideas = make(service, {
      store: {
        ...service.store,
        load: async () => {
          const page = await load();
          if (after-- > 0) await ideas.takeDown("elsewhere");
          return page;
        },
      },
    });
    const loading: boolean[] = [];
    ideas.subscribe(() => loading.push(ideas.getSnapshot().isLoading));
    await ideas.refresh();
    expect(service.calls.filter((call) => call === "load")).toHaveLength(3);
    expect(ideas.getSnapshot()).toMatchObject({ page: undefined, didNotLoad: false, isLoading: false });
    expect(loading[0]).toBe(true);
    await ideas.refresh();
    expect(ideas.getSnapshot().page).toBeDefined();
  });

  it("keeps the person at the words they are changing when the page is read again", async () => {
    const ideas = await board(new Service({ yours: [hat()] }));
    ideas.changeWords("q");
    await ideas.refresh();
    expect(ideas.getSnapshot().screen).toEqual({ at: "rewording", id: "q" });
  });

  it("reads the page once after two sends close together", async () => {
    vi.useFakeTimers();
    const service = new Service();
    const ideas = await board(service, { readAfter: 1000 });
    await write(ideas, "a hat");
    await vi.advanceTimersByTimeAsync(600);
    await write(ideas, "a coat");
    await vi.advanceTimersByTimeAsync(600);
    expect(service.calls.filter((call) => call === "load")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(service.calls.filter((call) => call === "load")).toHaveLength(2);
  });

  it("still finds what the person sent when an agent's send never arrived", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.down = true;
    await expect(ideas.agent.run({ action: "send", words: "a coat" })).rejects.toThrow("didn't send");
    service.down = false;
    service.losesReply = true;
    await write(ideas, "a hat ");
    ideas.setDraft("a hat ");
    await ideas.refresh();
    expect(ideas.getSnapshot().draft).toBe("");
  });

  it("says what comes next on an idea that arrived from a paper that was waiting, and starts the next one afresh", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    service.losesReply = true;
    await write(ideas, "a coat");
    ideas.setDraft("a coat and gloves");
    ideas.changeWords("q");
    await ideas.refresh();
    const [coat] = ideas.getSnapshot().page!.yours;
    expect(ideas.getSnapshot().sentHere).toEqual(new Set([coat!.id]));
    ideas.backToBoard();
    await ideas.send();
    expect(service.sent).toHaveLength(2);
    for (const { id } of service.sent) expect(id).toMatch(idShape);
    service.losesReply = true;
    await write(ideas, "a scarf");
    ideas.setDraft("a long scarf");
    await ideas.refresh();
    await ideas.send();
    expect(service.sent.map(({ id }) => idShape.test(id))).toEqual([true, true, true, true]);
    expect(new Set(service.sent.map(({ id }) => id)).size).toBe(4);
  });
});

describe("where an ideas board opens", () => {
  it("opens at the news its row names, and at the top without any", async () => {
    const opensAt = async (page: ConstructorParameters<typeof Service>[0], options: Partial<IdeasOptions> = {}) => {
      const ideas = await board(new Service(page), options);
      const opens = ideas.open();
      return [opens, ideas.getSnapshot().opensAt, ideas.getSnapshot().screen.at];
    };
    expect(await opensAt({ yours: [hat({ state: "sent" })], others: [gold] })).toEqual([true, undefined, "board"]);
    expect(await opensAt({ yours: [hat({ state: "sent" }), hat({ id: "n", state: "no", unseen: true })] })).toEqual([true, "n", "board"]);
    expect(await opensAt({ others: [gold, { ...gold, id: "w", wanted: true, unseen: true }] })).toEqual([true, "w", "board"]);
    expect(await opensAt({ yours: [brick] })).toEqual([true, "brick", "board"]);
    expect(await opensAt({ yours: [{ ...brick }] }, { show: vi.fn() })).toEqual([false, undefined, "board"]);
    expect(await opensAt({ yours: [hat({ unseen: true })] })).toEqual([true, undefined, "question"]);
  });

  it("opens at the news once", async () => {
    const ideas = await board(new Service({ yours: [hat({ state: "no", unseen: true })] }));
    ideas.open();
    ideas.opened();
    expect(ideas.getSnapshot().opensAt).toBeUndefined();
  });

  it("goes only to an idea that is in, in this version, and frames it until the person leaves that place", async () => {
    const show = vi.fn();
    const ideas = await board(
      new Service({
        yours: [brick, hat({ spot: "early" }), { ...brick, id: "later", update: true }],
        others: [{ ...gold, spot: "early" }, { ...gold, id: "theirs", place: "in", spot: "wheel.gold" }, { ...gold, id: "newer", place: "in", spot: "wheel.gold", update: true }],
      }),
      { show },
    );
    expect(["brick", "q", "later", "gold", "theirs", "newer", "none"].map((id) => ideas.spot(id))).toEqual(["wheel.brick", undefined, undefined, undefined, "wheel.gold", undefined, undefined]);
    ideas.show("brick");
    ideas.left("elsewhere");
    expect(ideas.getSnapshot().landing?.id).toBe("brick");
    ideas.show("theirs");
    expect(ideas.getSnapshot().landing).toBeUndefined();
    expect(show.mock.calls).toEqual([["wheel.brick"], ["wheel.gold"]]);
  });

  it("keeps the new thing the person is at when another one is left, and forgets only the one they left", async () => {
    const made = { id: "gold", spot: "wheel.gold", name: "the gold one" };
    const other = { id: "silver", spot: "wheel.silver", name: "the silver one" };
    const service = new Service({ new: made, yours: [hat()] });
    const ideas = await board(service);
    ideas.leftNew(other);
    expect(ideas.newAt("wheel.gold")).toEqual(made);
    ideas.met(made);
    service.page = { ...service.page, new: undefined };
    await ideas.refresh();
    ideas.leftNew(other);
    expect(ideas.newAt("wheel.gold")).toEqual(made);
    service.page = { ...service.page, new: other };
    await ideas.refresh();
    ideas.leftNew(other);
    expect(ideas.newAt("wheel.silver")).toBeUndefined();
    expect(yours(ideas)).toEqual(["a hat"]);
  });
});

describe("one thing at a time on an ideas board", () => {
  it("says what went wrong only where it went wrong", async () => {
    const service = new Service({ yours: [hat()], others: [gold] });
    const ideas = await board(service);
    service.down = true;
    await ideas.want("gold", true);
    expect([ideas.problem({ id: "gold" }), ideas.problem({ id: "q" }), ideas.problem("takeAllBack")]).toEqual([expect.any(String), undefined, undefined]);
    await ideas.takeAllBack();
    expect([ideas.problem({ id: "gold" }), ideas.problem("takeAllBack")]).toEqual([undefined, expect.any(String)]);
    // @ts-expect-error JavaScript callers can omit an idea's required id.
    expect(ideas.problem({})).toBeUndefined();
  });

  it("shows every idea while the person changes the words of one, whatever those words are", async () => {
    const others = Array.from({ length: 13 }, (_, i) => ({ ...gold, id: `${i}`, words: i === 12 ? "a hat here" : "a gold one" }));
    const ideas = await board(new Service({ yours: [hat()], others }));
    ideas.setDraft("a hat");
    expect(ideas.sections.ideas).toHaveLength(1);
    ideas.changeWords("q");
    expect(ideas.sections.ideas).toHaveLength(12);
  });

  it("keeps the paper of an idea whose words are being changed, when it is cleared and left", async () => {
    const ideas = await board(new Service({ yours: [hat()] }));
    ideas.setDraft("before");
    ideas.changeWords("q");
    ideas.setDraft("");
    ideas.takePaper();
    ideas.leavePaper();
    expect(ideas.getSnapshot()).toMatchObject({ draft: "", screen: { at: "rewording" } });
  });

  it("sends the words of a cleared paper under their first id when they are written again after the one that waited", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("before");
    ideas.changeWords("q");
    service.refusal = "Too late.";
    await write(ideas, "a coat");
    service.down = true;
    await ideas.send();
    ideas.setDraft("");
    ideas.leavePaper();
    expect(ideas.getSnapshot().draft).toBe("before");
    service.down = false;
    await ideas.send();
    await write(ideas, "a coat");
    expect(service.sent.map(({ words }) => words)).toEqual(["a coat", "before", "a coat"]);
    expect(service.sent[2]!.id).toBe(service.sent[0]!.id);
  });

  it("leaves the person at a question they opened while a send was being refused", async () => {
    const service = new Service({ yours: [hat()] });
    const ideas = await board(service);
    ideas.setDraft("x".repeat(2001));
    const sending = ideas.send();
    ideas.ask("q");
    await sending;
    expect(ideas.getSnapshot().screen).toEqual({ at: "question", id: "q" });
    expect(() => ideas.ask("none")).not.toThrow();
    await write(ideas, "a coat");
    expect(service.calls).not.toContain("changeWords");
  });

  it("forgets what was wanted and what an agent sent once everything is taken back, though the page can't be read", async () => {
    const service = new Service({ others: [{ ...gold, wanted: true }, { ...gold, id: "b" }] });
    const ideas = await board(service);
    service.losesReply = true;
    await expect(ideas.agent.run({ action: "send", words: "a hat" })).rejects.toThrow();
    const { load } = service.store;
    service.store.load = () => Promise.reject(new Error("offline"));
    expect(await ideas.takeAllBack()).toBe(true);
    expect(ideas.others.map(({ id, wanted }) => [id, wanted])).toEqual([["gold", false], ["b", false]]);
    service.store.load = load;
    await ideas.agent.run({ action: "send", words: "a hat" });
    expect(new Set(service.sent.map(({ id }) => id)).size).toBe(2);
  });

  it("shows a want at once and changes nothing else about any idea", async () => {
    const service = new Service({ others: [{ ...gold, line: "shiny", count: 3 }, { ...gold, id: "b", place: "building" }, { ...gold, id: "n", place: "no" }] });
    const gate = hold();
    const { want } = service.store;
    service.store.want = async (id, wanted) => gate.held.then(() => want(id, wanted));
    const ideas = await board(service);
    await ideas.want("n", true);
    expect(service.calls).toEqual(["load"]);
    const wanting = ideas.want("gold", true);
    expect(ideas.others).toMatchObject([{ id: "gold", words: "a gold one", line: "shiny", place: "idea", wanted: true, count: undefined }, { id: "b", wanted: false }, { id: "n", wanted: false }]);
    const second = ideas.want("b", true);
    expect(ideas.getSnapshot().busy).toEqual(new Set(["gold", "b"]));
    service.store.want = want;
    const taking = ideas.report("b");
    gate.release();
    await Promise.all([wanting, second, taking]);
    expect(ideas.others.map(({ id, wanted }) => [id, wanted])).toEqual([["gold", true], ["b", true], ["n", false]]);
    await expect(ideas.report("none")).resolves.toBeUndefined();
  });

  it("keeps one idea busy when another's change is over, and reads the page again only after a refusal", async () => {
    const service = new Service({ others: [gold, { ...gold, id: "b" }] });
    const gate = hold();
    const { want } = service.store;
    service.store.want = async (id, wanted) => (id === "gold" ? gate.held.then(() => want(id, wanted)) : want(id, wanted));
    const ideas = await board(service);
    const slow = ideas.want("gold", true);
    await ideas.want("b", true);
    expect(ideas.getSnapshot().busy).toEqual(new Set(["gold"]));
    await ideas.agent.run({ action: "send", words: "a hat" });
    expect(ideas.getSnapshot().busy).toEqual(new Set(["gold"]));
    const quick = hold();
    const { send } = service.store;
    service.store.send = async (idea) => quick.held.then(() => send(idea));
    const sending = ideas.agent.run({ action: "send", words: "a coat" });
    expect(ideas.getSnapshot().busy.size).toBe(2);
    expect(ideas.getSnapshot().busy).toContain("gold");
    quick.release();
    await sending;
    gate.release();
    await slow;
    service.down = true;
    await ideas.want("b", false);
    expect(service.calls.filter((call) => call === "load")).toHaveLength(1);
  });
});

describe("what an agent is offered on an ideas board", () => {
  it("offers reports only for ideas the person can report", async () => {
    const service = new Service({ others: [gold, { ...gold, id: "ours", canReport: false }] });
    const ideas = await board(service);
    expect(ideas.agent.actions().find(({ id }) => id === "report")?.ideas).toEqual(["gold"]);
    await expect(ideas.agent.run({ action: "report", id: "ours" })).rejects.toThrow('"report" doesn\'t work for ours.');
    expect(service.calls).toEqual(["load"]);
    expect(ideas.others.map(({ id }) => id)).toEqual(["gold", "ours"]);
  });

  it("does not load a partial board again just because an agent's next send failed", async () => {
    const service = new Service();
    const load = vi.fn(async () => {
      throw new Error("offline");
    });
    service.store.load = load;
    const ideas = make(service);
    await ideas.agent.run({ action: "send", words: "a hat" });
    expect(ideas.getSnapshot().isPartial).toBe(true);
    service.down = true;
    await expect(ideas.agent.run({ action: "send", words: "a scarf" })).rejects.toThrow("That didn't send.");
    expect(load).toHaveBeenCalledTimes(1);
    expect(yours(ideas)).toEqual(["a hat"]);
  });

  it("keeps a newer send shared when an older send's page read fails", async () => {
    const service = new Service();
    const reading = hold();
    service.store.load = async () => {
      await reading.held;
      throw new Error("offline");
    };
    const ideas = make(service);
    const first = ideas.agent.run({ action: "send", words: "a hat" });
    await expect.poll(() => ideas.getSnapshot().isLoading).toBe(true);
    await ideas.takeDown(ideas.getSnapshot().page!.yours[0]!.id);
    const sending = hold();
    const { send } = service.store;
    const post = vi.fn(async (idea: Parameters<IdeasStore["send"]>[0]) => {
      await sending.held;
      return send(idea);
    });
    service.store.send = post;
    const second = ideas.agent.run({ action: "send", words: "a hat" });
    reading.release();
    await first;
    const third = ideas.agent.run({ action: "send", words: "a hat" });
    try {
      expect(post).toHaveBeenCalledTimes(1);
    } finally {
      sending.release();
      await Promise.all([second, third]);
    }
    expect(yours(ideas)).toEqual(["a hat"]);
  });

  it("has a page with the idea alone when it sends before any load", async () => {
    const service = new Service({ others: [gold] });
    const ideas = make(service);
    const pages: unknown[] = [];
    ideas.subscribe(() => pages.push(ideas.getSnapshot().page));
    await ideas.agent.run({ action: "send", words: "a hat" });
    const first = pages.find((page) => (page as { yours: unknown[] } | undefined)?.yours.length);
    expect(first).toEqual({ open: true, yours: [expect.objectContaining({ words: "a hat" })], others: [] });
    expect(ideas.others).toHaveLength(1);
  });

  it("names each action, with every idea it works for", async () => {
    const ideas = await board(
      new Service({
        yours: [hat(), hat({ id: "s", state: "sent" }), { ...brick }],
        others: [gold, { ...gold, id: "b", place: "building" }, { ...gold, id: "i", place: "in", spot: "wheel.gold" }, { ...gold, id: "n", place: "no", answer: "Not now." }],
      }),
      { show: vi.fn() },
    );
    const all = ["gold", "b", "i", "n"];
    expect(ideas.agent.actions()).toEqual([
      { id: "send", title: "Send an idea, in the person's own words" },
      { id: "want", title: "I want this, or not any more", ideas: ["gold", "b"] },
      { id: "report", title: "Report this", ideas: all },
      { id: "yes", title: "Yes, that!", ideas: ["q"] },
      { id: "change-words", title: "Change my words, which replaces what was sent", ideas: ["q", "s"] },
      { id: "take-down", title: "Take it down", ideas: ["q", "s"] },
      { id: "show", title: "Show me where it is in the app", ideas: ["brick", "i"] },
      { id: "take-all-back", title: "Take back my ideas: deletes everything they sent and wanted" },
    ]);
    expect(ideas.agent.read().others!.find(({ id }) => id === "n")).toEqual({ id: "n", words: "a gold one", line: undefined, drawing: undefined, place: "no", wanted: false, answer: "Not now.", says: undefined });
  });

  it("says why an action can't be done for an idea, whether or not it is offered at all", async () => {
    const ideas = await board(new Service({ others: [gold] }));
    const why = (action: string) => `"${action}" doesn't work for gold. Read the board again for the ideas it works for.`;
    await expect(ideas.agent.run({ action: "yes", id: "gold" })).rejects.toThrow(why("yes"));
    await expect(ideas.agent.run({ action: "send", id: "gold", words: "a hat" } as never)).rejects.toThrow(why("send"));
  });

  it("changes one idea's words, without the space around them, while the person changes another's", async () => {
    const service = new Service({ yours: [hat(), hat({ id: "s", state: "sent" })] });
    const ideas = await board(service);
    ideas.changeWords("s");
    await ideas.agent.run({ action: "change-words", id: "q", words: "  a coat " });
    expect(ideas.mine("q")!.words).toBe("a coat");
  });

  it("sends nothing again when the page already shows an agent's send, and says what comes next on it", async () => {
    const service = new Service();
    const ideas = await board(service);
    service.losesReply = true;
    await expect(ideas.agent.run({ action: "send", words: "a hat" })).rejects.toThrow();
    await ideas.refresh();
    const [idea] = ideas.getSnapshot().page!.yours;
    expect(ideas.getSnapshot().sentHere.has(idea!.id)).toBe(false);
    await ideas.agent.run({ action: "send", words: "a hat" });
    expect(service.calls.filter((call) => call === "send")).toHaveLength(1);
    expect(ideas.getSnapshot().sentHere.has(idea!.id)).toBe(true);
  });

  it("reads the page again a little after an agent's send, and not at once", async () => {
    vi.useFakeTimers();
    const service = new Service();
    const ideas = await board(service, { readAfter: 1000 });
    await ideas.agent.run({ action: "send", words: "a hat" });
    expect(service.calls).toEqual(["load", "send"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(service.calls).toEqual(["load", "send", "load"]);
  });

  it("sends the same words once when they are sent again after the first idea was taken down while the board still loads", async () => {
    const service = new Service();
    const loads = [hold(), hold()];
    let load = 0;
    service.duringLoad = () => loads[load++]!.held;
    const ideas = make(service);
    const send = (words: string) => ideas.agent.run({ action: "send", words });
    const first = send("a hat");
    await expect.poll(() => ideas.getSnapshot()).toMatchObject({ isLoading: true, busy: new Set() });
    await ideas.takeDown(ideas.getSnapshot().page!.yours[0]!.id);
    const gate = hold();
    const { send: post } = service.store;
    service.store.send = async (idea) => gate.held.then(() => post(idea));
    // The page read before the take-down is out of date, so the board waits for this send before it reads another.
    const second = send("a hat");
    loads[0]!.release();
    const third = send("a hat");
    gate.release();
    await Promise.all([first, second, third]);
    expect(yours(ideas)).toEqual(["a hat"]);
  });
});
