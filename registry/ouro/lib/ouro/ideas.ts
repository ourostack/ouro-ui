import {
  beforeSend,
  comeBack,
  IdeasRefusal,
  ideasWords,
  newsFor,
  problemWords,
  readMine,
  readOther,
  readPage,
  sectionsFor,
  statusFor,
  wantedCount,
  type IdeaDrawing,
  type IdeaMine,
  type IdeaMineInput,
  type IdeaMineState,
  type IdeaNew,
  type IdeaOther,
  type IdeaOtherInput,
  type IdeaPlace,
  type IdeasPage,
  type IdeasPageInput,
  type IdeasSections,
} from "@/registry/ouro/lib/ouro/ideas-page";

export { createIdeas, IdeasRefusal };
export type {
  Ideas,
  IdeasAgent,
  IdeasAgentAction,
  IdeasAgentCall,
  IdeasAgentIdea,
  IdeasAgentState,
  IdeasNotify,
  IdeasOptions,
  IdeasParts,
  IdeasSnapshot,
  IdeasStore,
};

/**
 * What the app gives the board: where ideas are kept and how to reach it. The board calls nothing else, so with these
 * pointed at an app's own server, everything stays there.
 *
 * Make them safe to run twice, because a reply can be lost: sending the same id again gives back the idea already sent.
 * Throw an `IdeasRefusal` to refuse with a reason to show. Give an idea's words back as they were sent: the board knows
 * by them whether a change whose reply was lost has arrived.
 *
 * @claim "The board calls nothing else" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasBoard > makes no request of its own and keeps nothing in the browser)
 */
interface IdeasStore {
  /** The page for this person. */
  load(): Promise<IdeasPageInput>;
  /** Sends an idea. `id` is made here, and stays the same when a send is tried again. `photo` is a JPEG with its place, date and camera taken off. */
  send(idea: { id: string; words: string; photo?: Blob | undefined }): Promise<IdeaMineInput>;
  /** "Yes, that!" to the question on one of theirs. */
  yes(id: string): Promise<IdeaMineInput>;
  /** Replaces the words of one of theirs, which then goes round again. When `id` hasn't arrived yet, refuse, and refuse it too if it comes later: the board sends the words as a new idea. */
  changeWords(id: string, words: string): Promise<IdeaMineInput>;
  /** Takes one of theirs down. When `id` hasn't arrived yet, answer as usual, and refuse it if it comes later. */
  takeDown(id: string): Promise<unknown>;
  /** Deletes what they sent and what they said they want. */
  takeAllBack(): Promise<unknown>;
  /** They want somebody else's idea, or don't any more. */
  want(id: string, wanted: boolean): Promise<IdeaOtherInput>;
  /** Hides somebody else's idea from them and tells whoever runs the board. */
  report(id: string): Promise<unknown>;
  /** They have seen the news on these. `state` is the one that was on the screen, as `load` gave it. */
  saw(ideas: readonly { id: string; state: string }[]): Promise<unknown>;
  /** The address to show a drawing from, by its name (`screen` or `alone`). Left out, a drawing's words show instead. */
  picture?: ((name: string) => string | Promise<string>) | undefined;
}

/** The parts of the board an app can leave out, by setting them to false. */
interface IdeasParts {
  /** Other people's ideas. Without it, the board is only the person's own. */
  board?: boolean | undefined;
  /** Drawings of an idea. */
  drawings?: boolean | undefined;
  /** The frame around a finished idea, where it is in the app. */
  frame?: boolean | undefined;
}

/** How the app asks to send notifications, when it can. */
interface IdeasNotify {
  /** Whether there is still something to ask. */
  canAsk(): boolean | Promise<boolean>;
  /** Asks. It runs only when the person presses "Tell me on this device". */
  ask(): unknown;
}

/** What `createIdeas` takes. */
interface IdeasOptions {
  /** The app's name, as people know it. */
  app: string;
  /** Questions the empty paper asks, one after another, in the app's own voice. */
  questions: readonly string[];
  /** The companies whose AI reads an idea first. The paper names them before Send. Leave it empty when only people read ideas. */
  readBy: readonly string[];
  /** Who can see an idea, when that isn't everybody on the board. */
  whoSees?: string | undefined;
  /** What to say right after Send, when answers take longer than a few minutes. */
  sent?: string | undefined;
  store: IdeasStore;
  parts?: IdeasParts | undefined;
  /** Goes to a place in the app: the `spot` of a finished idea. Without it, "Show me" isn't offered.
   * Move focus there too, since the person may already be on that page. */
  show?: ((spot: string) => void) | undefined;
  notify?: IdeasNotify | undefined;
  /**
   * How long after a Send the board reads the page again, in milliseconds: 12 seconds unless an app sets it.
   *
   * @claim "12 seconds unless an app sets it" registry/ouro/lib/ouro/ideas.ts verify:fileLine(registry/ouro/lib/ouro/ideas.ts, /readAfter \?\? 12_?000/)
   */
  readAfter?: number | undefined;
}

type Screen = { at: "board"; id?: undefined } | { at: "question"; id: string } | { at: "rewording"; id: string };
type Failure = { of: "takeAllBack"; id?: undefined; says: string } | { of: "idea"; id: string; says: string };

/** What the person sees on one paper. It stays with that paper while they write on another. */
interface Paper {
  readonly draft: string;
  readonly photo: Blob | undefined;
  /** Its picture is still opening. */
  readonly isAddingPicture: boolean;
  readonly pictureFailed: boolean;
  /** Why its words didn't send. */
  readonly sendFailure: string | undefined;
}

/** What the screens read. A change replaces it whole. */
interface IdeasSnapshot extends Paper {
  readonly page: IdeasPage | undefined;
  /** What the board shows: itself, "Is this what you meant?", or an idea whose words are changing. */
  readonly screen: Screen;
  /** The idea the board opens at, because the row named its news. */
  readonly opensAt: string | undefined;
  /** The finished idea the person is being shown, where it is in the app. */
  readonly landing: { id: string; spot: string; words?: string | undefined; isYours: boolean; drawing?: IdeaDrawing | undefined } | undefined;
  readonly failure: Failure | undefined;
  readonly didNotLoad: boolean;
  readonly isLoading: boolean;
  /** Ideas with a change on its way. */
  readonly busy: ReadonlySet<string>;
  readonly isSending: boolean;
  readonly isTakingBack: boolean;
  /** The idea just sent, which swings onto the board. */
  readonly justSent: string | undefined;
  /** The ideas sent since the app opened. */
  readonly sentHere: ReadonlySet<string>;
  /** The page holds only what was sent here, because it hasn't loaded. */
  readonly isPartial: boolean;
  readonly canNotify: boolean;
}

/** An idea as an agent reads it. */
interface IdeasAgentIdea {
  id: string;
  words?: string | undefined;
  answer?: string | undefined;
  line?: string | undefined;
  /** What its drawing shows. */
  drawing?: string | undefined;
}

/** What an agent reads: the same things the person sees. */
interface IdeasAgentState {
  open: boolean;
  /** Who can see an idea and whose AI reads it, which the person is told before Send. */
  beforeSend: string;
  yours: (IdeasAgentIdea & { state: IdeaMineState })[];
  others?: (IdeasAgentIdea & { place: IdeaPlace; wanted: boolean; says?: string | undefined })[] | undefined;
  news?: string | undefined;
  problem?: string | undefined;
}

/** One thing an agent can do now, and the ideas it works for. */
interface IdeasAgentAction {
  id: IdeasAgentCall["action"];
  title: string;
  ideas?: string[] | undefined;
}

/** A call an agent makes. */
type IdeasAgentCall =
  | { action: "send"; words: string }
  | { action: "want"; id: string; on: boolean }
  | { action: "report" | "yes" | "take-down" | "show"; id: string }
  | { action: "change-words"; id: string; words: string }
  | { action: "take-all-back" };

/**
 * The board's door for an agent: what it can read, what it can do now, and a way to do it. An app binds these to its
 * own command line, server or WebMCP tools.
 */
interface IdeasAgent {
  read(): IdeasAgentState;
  actions(): IdeasAgentAction[];
  /** Does one thing, as the person would. It throws with the reason, in words, when it can't. */
  run(call: IdeasAgentCall): Promise<IdeasAgentState>;
}

const blank: Paper = { draft: "", photo: undefined, isAddingPicture: false, pictureFailed: false, sendFailure: undefined };
const nothing = { at: "board" } as const satisfies Screen;

const initial: IdeasSnapshot = {
  ...blank,
  page: undefined,
  screen: nothing,
  opensAt: undefined,
  landing: undefined,
  failure: undefined,
  didNotLoad: false,
  isLoading: false,
  busy: new Set(),
  isSending: false,
  isTakingBack: false,
  justSent: undefined,
  sentHere: new Set(),
  isPartial: false,
  canNotify: false,
};

// crypto.randomUUID exists only on secure pages, and an app on its own network may have none.
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte, i) => (i === 6 ? (byte & 15) | 64 : i === 8 ? (byte & 63) | 128 : byte).toString(16).padStart(2, "0")).join("");
  // Stryker disable next-line Regex: the input is exactly 32 hexadecimal characters, so the unanchored match also starts at zero.
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

interface Tried {
  idea: { id: string; words: string; photo: Blob | undefined };
  /** Its words were changed after it may have arrived, so the service may hold either. */
  isChanged: boolean;
}

/** One paper, with its send that may have arrived. */
interface Kept extends Paper {
  /** Which paper it is, for a picture that is still opening. */
  key: symbol;
  tried: Tried | undefined;
  draftId: string;
}

/** An agent's send: the id it went under last, and what everybody who sent the same meanwhile waits for. */
interface SendingApart {
  id: string | undefined;
  over: Promise<string | undefined>;
}

const isBlank = ({ draft, photo, isAddingPicture }: Paper) => draft === "" && !photo && !isAddingPicture;
/** The reason words didn't send goes with the words. */
const withReason = <P extends Paper>(paper: P): P => (isBlank(paper) ? { ...paper, sendFailure: undefined } : paper);
const newPaper = (): Kept => ({ ...blank, key: Symbol(), tried: undefined, draftId: "" });

/**
 * The state behind "Got an idea?". Make one with `createIdeas`, once, and give it to `IdeasRow`, `IdeasBoard` and
 * `IdeasSpot`.
 */
class Ideas {
  readonly options: IdeasOptions;
  readonly agent: IdeasAgent;
  #state = initial;
  readonly #listeners = new Set<() => void>();
  // A new one for each change the service has made, so a page read before one never undoes it.
  #changes = {};
  // The paper in use, whose words and picture are in the state.
  #key = Symbol();
  // Its Send that has no answer yet: it may have arrived.
  #tried: Tried | undefined;
  #draftId = "";
  // The same for what an agent sent: its words, and the id they went under.
  readonly #triedApart = new Map<string, { id: string; shown?: string }>();
  // Its sends still going through, by their words, with the id each went under last.
  readonly #sendingApart = new Map<string, SendingApart>();
  // What the person was writing before they went to change another idea's words, the latest last.
  #waiting: Kept[] = [];
  #isOnPaper = false;
  // Ideas a crowded board keeps for the rest of this visit: news the person has seen on it, and ones they pressed.
  readonly #kept = new Set<string>();
  // The new thing the person is at now. The service leaves it off the page once it has been seen.
  #meeting: IdeaNew | undefined;
  // The read in progress, which everybody who asks meanwhile waits for.
  #reading: Promise<void> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #pictures = new Map<string, Promise<string>>();

  constructor(options: IdeasOptions) {
    this.options = options;
    this.agent = { read: () => this.#read(), actions: () => this.#actions(), run: (call) => this.#run(call) };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  readonly getSnapshot = (): IdeasSnapshot => this.#state;
  readonly getServerSnapshot = (): IdeasSnapshot => initial;

  #set(patch: Partial<IdeasSnapshot>): void {
    this.#state = { ...this.#state, ...patch };
    for (const listener of [...this.#listeners]) listener();
  }

  // ---- What the screens show

  has(part: keyof IdeasParts): boolean {
    // Only the app says where a picture comes from, so nothing on the page of ideas can point somewhere else.
    if (part === "drawings" && !this.options.store.picture) return false;
    return this.options.parts?.[part] !== false;
  }

  /** Other people's ideas, when the board has them. */
  get others(): readonly IdeaOther[] {
    return this.has("board") ? (this.#state.page?.others ?? []) : [];
  }

  /** False while sending is shut. */
  get isOpen(): boolean {
    return this.#state.page?.open ?? true;
  }

  /** The page hasn't loaded in full. */
  get needsLoad(): boolean {
    return this.#state.page === undefined || this.#state.isPartial;
  }

  get canSend(): boolean {
    const { draft, isSending, isTakingBack, isAddingPicture, screen } = this.#state;
    // A take-back deletes everything, so nothing new joins it on the way.
    return draft.trim() !== "" && !isSending && !isTakingBack && !isAddingPicture && (screen.at === "rewording" || this.isOpen);
  }

  get beforeSend(): string {
    const { whoSees, readBy } = this.options;
    return beforeSend({ whoSees, board: this.has("board"), readBy: this.#state.page?.readBy ?? readBy });
  }

  /** What the row says under "Got an idea?". */
  get news(): string | undefined {
    return this.#news()?.says;
  }

  /** Something they sent or wanted has news they haven't seen, which the row's dot shows. */
  get hasUnseen(): boolean {
    return this.#state.page?.yours.some((idea) => idea.unseen) || this.others.some((idea) => idea.wanted && idea.unseen);
  }

  get sections(): IdeasSections {
    const { page, draft, screen } = this.#state;
    return sectionsFor(page ?? { yours: [] }, this.others, screen.at === "rewording" ? "" : draft, this.#kept);
  }

  /** One of the person's own ideas. */
  mine(id: string | undefined): IdeaMine | undefined {
    return this.#state.page?.yours.find((idea) => idea.id === id);
  }

  /** The idea the open screen is about: the one being asked about, or the one whose words are changing. */
  get subject(): IdeaMine | undefined {
    return this.mine(this.#state.screen.id);
  }

  drawing(idea: IdeaMine | IdeaOther): IdeaDrawing | undefined {
    return this.has("drawings") ? idea.drawing : undefined;
  }

  /** An idea's one line, or what its drawing shows when the app leaves drawings out. */
  line(idea: IdeaMine | IdeaOther): string | undefined {
    return idea.line ?? (this.has("drawings") ? undefined : idea.drawing?.says);
  }

  /** What came back on one of theirs. */
  answer(idea: IdeaMine): string | undefined {
    const here = this.#state.sentHere.has(idea.id) && this.isOpen;
    return comeBack(idea, here ? (this.options.sent ?? ideasWords.sent) : undefined);
  }

  /** The words for what went wrong with one idea, a Send or a take-back. */
  problem(of: "send" | "takeAllBack" | { id: string }): string | undefined {
    const { failure, sendFailure } = this.#state;
    if (of === "send") return sendFailure;
    if (!failure) return undefined;
    // Stryker disable next-line ConditionalExpression,StringLiteral: the only remaining string is takeAllBack; the id comparison below also matches only its id-less failure.
    if (typeof of === "string") return failure.of === of ? failure.says : undefined;
    return failure.id === of.id ? failure.says : undefined;
  }

  /** Where a finished idea is in the app, when the app can go there. */
  spot(id: string): string | undefined {
    if (!this.options.show) return undefined;
    const mine = this.mine(id);
    if (mine) return mine.state === "in" && !mine.update ? mine.spot : undefined;
    const other = this.others.find((idea) => idea.id === id);
    return other?.place === "in" && !other.update ? other.spot : undefined;
  }

  /** The new thing somebody else asked for, when it is at this spot. */
  newAt(spot: string): IdeaNew | undefined {
    if (!this.has("board")) return undefined;
    return [this.#meeting, this.#state.page?.new].find((made) => made?.spot === spot);
  }

  /** The address of a drawing's picture. */
  picture(name: string): Promise<string> {
    const known = this.#pictures.get(name);
    if (known) return known;
    const { store } = this.options;
    const found = (async () => {
      if (!store.picture) throw new Error("The store has no picture.");
      return store.picture(name);
    })();
    this.#pictures.set(name, found);
    // One that failed can be tried again.
    found.catch(() => this.forgetPicture(name));
    return found;
  }

  /** The address no longer gives a picture, as one that lasts a few minutes won't, so the store is asked for another. */
  forgetPicture(name: string): void {
    this.#pictures.delete(name);
  }

  // ---- Reading the page

  /**
   * Reads the page again. A page read while something was changing is read once more, so it never undoes it.
   *
   * @claim "so it never undoes it" registry/ouro/lib/ouro/ideas.test.ts verify:testExists(registry/ouro/lib/ouro/ideas.test.ts::an ideas board's page > never undoes a change with a page asked for before it)
   */
  refresh(): Promise<void> {
    this.#reading ??= this.#readPage().finally(() => {
      this.#reading = undefined;
    });
    return this.#reading;
  }

  async #readPage(): Promise<void> {
    this.#set({ isLoading: true });
    let error = false;
    for (let tries = 0; tries < 3; tries++) {
      await this.#quiet();
      const changes = this.#changes;
      let page: IdeasPage;
      try {
        page = readPage(await this.options.store.load());
      } catch {
        error = true;
        break;
      }
      if (changes === this.#changes && this.#isQuiet) {
        this.#set({ page, isPartial: false });
        this.#foundTried();
        break;
      }
    }
    this.#leaveMissing();
    this.#set({ isLoading: false, didNotLoad: error && this.needsLoad });
    await this.#askable();
  }

  // A Send with no answer is on the page, so it did arrive. What the person writes next is an idea of its own, and
  // never replaces one they can see.
  #foundTried(): void {
    const arrived = (paper: Kept) => paper.tried && this.mine(paper.tried.idea.id);
    // Only what was sent comes off a paper. Whatever else is on it stays, and so does a refusal's reason, which is about
    // the words on the paper now.
    const isDone = ({ draft, photo, isAddingPicture, tried }: Kept, idea: IdeaMine) =>
      draft.trim() === (tried!.isChanged ? idea.words : tried!.idea.words) && photo === tried!.idea.photo && !isAddingPicture;
    const reason = ({ sendFailure }: Paper) => (sendFailure === ideasWords.didNotSend ? undefined : sendFailure);
    this.#waiting = this.#waiting.flatMap((paper) => {
      const idea = arrived(paper);
      if (!idea) return [paper];
      this.#sentFromHere(idea.id);
      return isDone(paper, idea) || isBlank(paper) ? [] : [{ ...paper, tried: undefined, draftId: "", sendFailure: reason(paper) }];
    });
    // What an agent sent is a new idea again once a page shows that the words of the first one changed.
    for (const [words, sent] of this.#triedApart) {
      const idea = this.mine(sent.id);
      if (!idea) continue;
      sent.shown ??= idea.words;
      if (sent.shown !== idea.words) this.#triedApart.delete(words);
    }
    const inUse = this.#inUse;
    const idea = arrived(inUse);
    if (!idea) return;
    this.#sentFromHere(idea.id);
    if (isDone(inUse, idea)) {
      // The person may be on the paper, so another one doesn't take its place until they leave it.
      this.#set({ justSent: idea.id });
      this.#use(newPaper());
    } else this.#use({ ...inUse, tried: undefined, draftId: "", sendFailure: reason(inUse) });
  }

  #sentFromHere(id: string): void {
    this.#set({ sentHere: new Set([...this.#state.sentHere, id]) });
  }

  get #isQuiet(): boolean {
    const { busy, isSending, isTakingBack } = this.#state;
    return busy.size === 0 && !isSending && !isTakingBack;
  }

  async #quiet(): Promise<void> {
    while (!this.#isQuiet) await this.#nextChange();
  }

  // A question about an idea that has moved on, or gone, has nothing left to ask.
  #leaveMissing(): void {
    const { screen } = this.#state;
    if (screen.at === "question" && this.subject?.state !== "asked") this.#set({ screen: nothing });
  }

  async #askable(): Promise<void> {
    let canNotify = false;
    try {
      // Stryker disable next-line OptionalChaining: without `notify` it would throw instead, and end the same.
      canNotify = (await this.options.notify?.canAsk()) ?? false;
    } catch {
      // It can't be asked, so it isn't offered.
    }
    this.#set({ canNotify });
  }

  /** Answers often come within seconds, so the page is read again a little after a Send. */
  #readLater(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => void this.refresh(), this.options.readAfter ?? 12_000);
  }

  // ---- Getting around

  /**
   * What pressing the row does. It gives true when the board should open: a finished idea is shown where it is
   * instead, a question is asked first, and other news is where the board opens.
   */
  open(): boolean {
    if (this.#state.screen.at === "rewording") return true;
    const news = this.#news();
    this.#kept.clear();
    const isElsewhere = news?.arrived !== undefined && this.spot(news.arrived.id) !== undefined;
    this.#set({
      screen: news?.asked ? { at: "question", id: news.asked.id } : nothing,
      opensAt: isElsewhere ? undefined : (news?.arrived ?? news?.told)?.id,
    });
    if (isElsewhere) this.show(news.arrived!.id);
    return !isElsewhere;
  }

  /** The board has opened at the news the row named. */
  opened(): void {
    this.#set({ opensAt: undefined });
  }

  /** Goes to a finished idea, where it is in the app. */
  show(id: string): void {
    const spot = this.spot(id);
    if (!spot) return;
    const mine = this.mine(id);
    const idea = mine ?? this.others.find((other) => other.id === id && other.wanted);
    this.#set({ landing: idea ? { id, spot, words: mine?.words, isYours: mine !== undefined, drawing: this.drawing(idea) } : undefined });
    this.options.show!(spot);
    this.saw([id]);
  }

  /** The person left the place a finished idea is. */
  left(spot: string): void {
    if (this.#state.landing?.spot === spot) this.#set({ landing: undefined });
  }

  /** The person met the new thing somebody else asked for. */
  met(made: IdeaNew): void {
    this.#meeting = made;
    this.#quietly(() => this.options.store.saw([{ id: made.id, state: "in" }]));
  }

  /** The person left the new thing, so its caption doesn't come back. */
  leftNew(made: IdeaNew): void {
    const { page } = this.#state;
    if (this.#meeting?.id === made.id) this.#meeting = undefined;
    if (page?.new?.id !== made.id) return;
    this.#changes = {};
    this.#set({ page: { ...page, new: undefined } });
  }

  /** The person has seen the news on these ideas. */
  saw(ids: readonly string[]): void {
    const { page } = this.#state;
    if (!page) return;
    const isFresh = (idea: IdeaMine | IdeaOther) => idea.unseen && ids.includes(idea.id);
    const fresh = [
      ...page.yours.filter(isFresh).map(({ id, given }) => ({ id, state: given })),
      ...this.others.filter(isFresh).map(({ id, place }) => ({ id, state: place })),
    ];
    if (fresh.length === 0) return;
    for (const { id } of fresh) this.#kept.add(id);
    const seen = <T extends IdeaMine | IdeaOther>(idea: T): T => (ids.includes(idea.id) ? { ...idea, unseen: false } : idea);
    this.#changes = {};
    this.#set({ page: { ...page, yours: page.yours.map(seen), others: page.others.map(seen) } });
    this.#quietly(() => this.options.store.saw(fresh));
  }

  #news() {
    const { page } = this.#state;
    return newsFor(page && { ...page, others: this.others }, this.has("drawings"));
  }

  // The service hears of it again next time, so nobody is told it failed.
  #quietly(work: () => Promise<unknown>): void {
    void (async () => work())().catch(() => {});
  }

  // ---- Writing

  setDraft(draft: string): void {
    this.#use(withReason({ ...this.#inUse, draft }));
  }

  setPhoto(photo: Blob | undefined): void {
    this.#use(withReason({ ...this.#inUse, photo }));
  }

  /** Adds a picture once it has opened, to the paper it was picked for, wherever that is by then. */
  async addPhoto(opening: Promise<Blob>): Promise<void> {
    const key = this.#key;
    this.#set({ isAddingPicture: true, pictureFailed: false });
    const opened: Partial<Paper> = await opening.then(
      (photo) => ({ photo }),
      () => ({ pictureFailed: true }),
    );
    const settle = (paper: Kept) => (paper.key === key ? withReason({ ...paper, ...opened, isAddingPicture: false }) : paper);
    this.#waiting = this.#waiting.map(settle);
    this.#use(settle(this.#inUse));
  }

  /** There is a paper to show: while sending is open, while there is something on one, or while the person is on it. */
  get hasPaper(): boolean {
    return this.isOpen || !isBlank(this.#state) || this.#somethingWaits || this.#isOnPaper;
  }

  get #somethingWaits(): boolean {
    return this.#waiting.some((paper) => !isBlank(paper));
  }

  /** Whether the person is on the paper: from `takePaper` until `leavePaper`, or until what was on it is sent. */
  get isOnPaper(): boolean {
    return this.#isOnPaper;
  }

  /** The person came to the paper. */
  takePaper(): void {
    this.#isOnPaper = true;
  }

  /**
   * The person went on to something else. When they had cleared the paper, the one that waits takes its place. That
   * never happens while they are still on the paper, where it would put other words under what they type next.
   *
   * @claim "never happens while they are still on the paper" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::writing an idea > keeps a cleared paper clear while the person is on it, and brings back the one that waits when they leave)
   */
  leavePaper(): void {
    const wasOn = this.#isOnPaper;
    this.#isOnPaper = false;
    if (this.#state.screen.at === "rewording" || !isBlank(this.#state)) return;
    if (!this.#somethingWaits) {
      // On a shut board the empty paper goes now.
      if (wasOn && !this.isOpen) this.#set({});
      return;
    }
    // What the cleared one sent may have arrived, so it comes last instead of going.
    this.#waiting.unshift(this.#inUse);
    this.#nextPaper();
  }

  get #inUse(): Kept {
    const { draft, photo, isAddingPicture, pictureFailed, sendFailure } = this.#state;
    return { draft, photo, isAddingPicture, pictureFailed, sendFailure, key: this.#key, tried: this.#tried, draftId: this.#draftId };
  }

  #use({ key, tried, draftId, ...paper }: Kept): void {
    this.#key = key;
    this.#tried = tried;
    this.#draftId = draftId;
    this.#set(paper);
  }

  #nextPaper(): void {
    this.#use(this.#waiting.pop() ?? newPaper());
  }

  /** The paper that swung onto the board has settled. */
  settled(id: string): void {
    if (this.#state.justSent === id) this.#set({ justSent: undefined });
  }

  /** Sends what the person wrote, or the new words for the idea they're changing. */
  async send(): Promise<void> {
    if (!this.canSend) return;
    const { screen, draft, photo } = this.#state;
    const words = draft.trim();
    const isAgain = this.#tried !== undefined;
    this.#set({ isSending: true, failure: undefined, sendFailure: undefined });
    try {
      if (screen.at === "rewording") {
        const changed = await this.#mineFrom(this.options.store.changeWords(screen.id, words));
        this.#forgetApart(screen.id);
        this.#keep(changed);
        this.#set({ screen: nothing, justSent: screen.id });
      } else {
        const sent = await this.#deliver(words, photo);
        this.#keepNew(sent);
        this.#set({ justSent: sent.id });
      }
      this.#isOnPaper = false;
      this.#nextPaper();
    } catch (error) {
      this.#set({ isSending: false, sendFailure: problemWords(error, ideasWords.didNotSend) });
      if (!(error instanceof IdeasRefusal)) return;
      // The old idea can't take these words, so they stay on the paper, ready to send as a new idea. What was being
      // written before comes back after that.
      if (screen.at === "rewording") this.#set({ screen: nothing });
      await this.refresh();
      return;
    }
    this.#set({ isSending: false });
    this.#readLater();
    if (this.#state.isPartial || isAgain) await this.refresh();
  }

  /**
   * Sends an idea, once. When an earlier Send had no answer it may have arrived, so the same words go again under the
   * same id, and new words change that idea instead of making a second one.
   *
   * @claim "new words change that idea instead of making a second one" registry/ouro/lib/ouro/ideas.test.ts verify:testExists(registry/ouro/lib/ouro/ideas.test.ts::sending an idea > changes the idea that may have arrived when the words are edited after a lost reply)
   * @claim "the same words go again under the" registry/ouro/lib/ouro/ideas.test.ts verify:testExists(registry/ouro/lib/ouro/ideas.test.ts::sending an idea > keeps the words when it fails, and sends the same idea the next time)
   */
  async #deliver(words: string, photo: Blob | undefined): Promise<IdeaMine> {
    const { store } = this.options;
    const earlier = this.#tried;
    const post = (idea: Tried["idea"]) => this.#mineFrom(store.send(idea.photo ? idea : { id: idea.id, words: idea.words }));
    if (earlier) {
      try {
        if (earlier.idea.photo !== photo) await store.takeDown(earlier.idea.id);
        else if (earlier.idea.words === words && !earlier.isChanged) return await post(earlier.idea);
        else {
          earlier.isChanged = true;
          return await this.#mineFrom(store.changeWords(earlier.idea.id, words));
        }
      } catch (error) {
        // The service doesn't have it, or won't change it, so these words are an idea of their own.
        if (!(error instanceof IdeasRefusal)) throw error;
      }
      this.#draftId = "";
    }
    this.#draftId ||= newId();
    const idea = { id: this.#draftId, words, photo };
    this.#tried = { idea, isChanged: false };
    try {
      return await post(idea);
    } catch (error) {
      // It was refused, so it never arrived. An earlier one still may have.
      if (error instanceof IdeasRefusal) this.#tried = earlier;
      throw error;
    }
  }

  async #mineFrom(reply: Promise<IdeaMineInput>): Promise<IdeaMine> {
    const idea = readMine(await reply);
    // Stryker disable next-line ConditionalExpression,StringLiteral: without an idea the next step throws too, and the person reads the same words.
    if (!idea) throw new TypeError("The store gave back no idea.");
    return idea;
  }

  // ---- Their own ideas

  /** "Is this what you meant?" for one of theirs. */
  ask(id: string): void {
    if (this.#state.screen.at !== "rewording" && this.mine(id)?.state === "asked") this.#set({ screen: { at: "question", id }, failure: undefined });
  }

  /** "Yes, that!" */
  async yes(id: string): Promise<void> {
    await this.#change(id, async () => {
      this.#keep(await this.#mineFrom(this.options.store.yes(id)));
    });
  }

  /** Puts one of theirs back on the paper, to change its words. */
  changeWords(id: string): void {
    const { screen, isSending, busy } = this.#state;
    const idea = this.mine(id);
    if (!idea?.canChange || screen.at === "rewording" || isSending || busy.has(id)) return;
    this.leavePaper();
    this.#waiting.push(this.#inUse);
    this.#use({ ...newPaper(), draft: idea.words });
    this.#set({ screen: { at: "rewording", id }, failure: undefined });
  }

  /** Back to the board, with whatever they were writing before. */
  backToBoard(): void {
    const { screen, isSending } = this.#state;
    if (screen.at === "rewording") {
      if (isSending) return;
      this.#isOnPaper = false;
      this.#nextPaper();
    }
    this.#set({ screen: nothing, failure: undefined });
  }

  async takeDown(id: string): Promise<void> {
    await this.#change(id, async () => {
      await this.options.store.takeDown(id);
      this.#forgetApart(id);
      this.#yours((yours) => yours.filter((idea) => idea.id !== id));
    });
  }

  // The person moved on from what an agent sent, so the same words from now on are a new idea. This comes before the
  // page changes, because whoever watches the page may send them as soon as it does.
  #forgetApart(id: string): void {
    for (const sends of [this.#triedApart, this.#sendingApart]) for (const [words, apart] of sends) if (apart.id === id) sends.delete(words);
  }

  /** Takes down what they sent and what they said they want. It gives true once that's done. */
  async takeAllBack(): Promise<boolean> {
    if (this.#state.isTakingBack) return false;
    this.#set({ isTakingBack: true, failure: undefined });
    let done = false;
    try {
      while (this.#state.busy.size > 0 || this.#state.isSending) await this.#nextChange();
      await this.options.store.takeAllBack();
      this.#yours(() => []);
      this.#triedApart.clear();
      this.#sendingApart.clear();
      this.#theirs((others) => others.map((idea) => (idea.wanted ? wanting(idea, false) : idea)));
      done = true;
    } catch (error) {
      this.#set({ failure: { of: "takeAllBack", says: problemWords(error, ideasWords.didNotGoThrough) } });
    }
    this.#set({ isTakingBack: false });
    await this.refresh();
    return done;
  }

  // ---- Other people's ideas

  async want(id: string, wanted: boolean): Promise<void> {
    const before = this.others.find((idea) => idea.id === id);
    if (!before || before.wanted === wanted || (before.place !== "idea" && before.place !== "building")) return;
    this.#kept.add(id);
    await this.#change(id, async () => {
      this.#replace(wanting(before, wanted));
      try {
        const reply = readOther(await this.options.store.want(id, wanted));
        // Stryker disable next-line ConditionalExpression,StringLiteral,CallExpression: removing the explicit throw still makes replace read the missing idea's id and throw the same generic failure.
        if (!reply) throw new TypeError("The store gave back no idea.");
        this.#replace(reply);
      } catch (error) {
        this.#replace(before);
        throw error;
      }
    });
  }

  /** Hides somebody else's idea at once, and says so to whoever runs the board. */
  async report(id: string): Promise<void> {
    const at = this.others.findIndex((idea) => idea.id === id);
    const reported = this.others[at];
    if (!reported?.canReport) return;
    await this.#change(id, async () => {
      this.#theirs((others) => others.filter((idea) => idea.id !== id));
      try {
        await this.options.store.report(id);
      } catch (error) {
        this.#theirs((others) => [...others.slice(0, at), reported, ...others.slice(at)]);
        throw error;
      }
    });
  }

  /** Asks to send notifications, because the person pressed the button that offers it. */
  async askToNotify(): Promise<void> {
    try {
      // Stryker disable next-line OptionalChaining: without `notify` it would throw instead, and end the same.
      await this.options.notify?.ask();
    } catch {
      // What it can do now is read below either way.
    }
    await this.#askable();
  }

  // ---- Changing the page

  // Stryker disable next-line BlockStatement: whoever waits looks again each time, so without this they only look more often.
  async #nextChange(): Promise<void> {
    await new Promise<void>((resolve) => {
      const stop = this.subscribe(() => {
        // Stryker disable next-line CallExpression: a listener left behind only resolves this again, which does nothing.
        stop();
        resolve();
      });
    });
  }

  /**
   * One change to one idea: never two at once, and what went wrong is said on that idea.
   *
   * @claim "never two at once" registry/ouro/lib/ouro/ideas.test.ts verify:testExists(registry/ouro/lib/ouro/ideas.test.ts::wanting, reporting and taking back > wants only what isn't in yet, and one change at a time)
   */
  async #change(id: string, work: () => Promise<void>): Promise<void> {
    const { isTakingBack, busy } = this.#state;
    if (isTakingBack || busy.has(id)) return;
    this.#set({ busy: new Set([...busy, id]), ...(this.problem({ id }) ? { failure: undefined } : {}) });
    const over = () => new Set([...this.#state.busy].filter((other) => other !== id));
    try {
      await work();
      this.#set({ busy: over() });
    } catch (error) {
      this.#set({ busy: over(), failure: { of: "idea", id, says: problemWords(error, ideasWords.didNotGoThrough) } });
      if (error instanceof IdeasRefusal) await this.refresh();
    }
  }

  #yours(change: (yours: readonly IdeaMine[]) => readonly IdeaMine[]): void {
    const { page } = this.#state;
    this.#changes = {};
    if (page) this.#set({ page: { ...page, yours: change(page.yours) } });
    this.#leaveMissing();
  }

  #theirs(change: (others: readonly IdeaOther[]) => readonly IdeaOther[]): void {
    const { page } = this.#state;
    this.#changes = {};
    if (page) this.#set({ page: { ...page, others: change(page.others) } });
  }

  #replace(idea: IdeaOther): void {
    this.#theirs((others) => others.map((other) => (other.id === idea.id ? idea : other)));
  }

  #keep(idea: IdeaMine): void {
    this.#yours((yours) => (yours.some(({ id }) => id === idea.id) ? yours.map((own) => (own.id === idea.id ? idea : own)) : [idea, ...yours]));
  }

  #keepNew(idea: IdeaMine): void {
    this.#sentFromHere(idea.id);
    if (!this.#state.page) this.#set({ page: { open: true, yours: [], others: [] }, isPartial: true });
    this.#keep(idea);
  }

  // ---- For an agent

  #read(): IdeasAgentState {
    const { page, failure, sendFailure, didNotLoad } = this.#state;
    const about = (idea: IdeaMine | IdeaOther): IdeasAgentIdea => ({
      id: idea.id,
      words: idea.words,
      line: this.line(idea),
      drawing: this.drawing(idea)?.says,
    });
    return {
      open: this.isOpen,
      beforeSend: this.beforeSend,
      yours: (page?.yours ?? []).map((idea) => ({ ...about(idea), state: idea.state, answer: this.answer(idea) })),
      others: this.has("board")
        ? this.others.map((idea) => ({ ...about(idea), place: idea.place, wanted: idea.wanted, answer: idea.answer, says: wantedCount(idea) ?? (idea.place === "in" ? statusFor(idea) : undefined) }))
        : undefined,
      news: this.news,
      problem: failure?.says ?? sendFailure ?? (didNotLoad ? ideasWords.didNotLoad : undefined),
    };
  }

  #actions(): IdeasAgentAction[] {
    const yours = this.#state.page?.yours ?? [];
    const ids = (ideas: readonly { id: string }[]) => ideas.map(({ id }) => id);
    const each: (IdeasAgentAction & { ideas: string[] })[] = [
      { id: "want", title: "I want this, or not any more", ideas: ids(this.others.filter(({ place }) => place === "idea" || place === "building")) },
      { id: "report", title: ideasWords.report, ideas: ids(this.others.filter((idea) => idea.canReport)) },
      { id: "yes", title: ideasWords.yes, ideas: ids(yours.filter((idea) => idea.state === "asked")) },
      { id: "change-words", title: "Change my words, which replaces what was sent", ideas: ids(yours.filter((idea) => idea.canChange)) },
      { id: "take-down", title: ideasWords.takeDown, ideas: ids(yours.filter((idea) => idea.state !== "in")) },
      { id: "show", title: "Show me where it is in the app", ideas: ids([...yours, ...this.others]).filter((id) => this.spot(id) !== undefined) },
    ];
    return [
      ...(this.isOpen ? [{ id: "send", title: "Send an idea, in the person's own words" } as const] : []),
      ...each.filter(({ ideas }) => ideas.length > 0),
      ...(yours.length > 0 ? [{ id: "take-all-back", title: "Take back my ideas: deletes everything they sent and wanted" } as const] : []),
    ];
  }

  async #run(call: IdeasAgentCall): Promise<IdeasAgentState> {
    const offered = this.#actions().find(({ id }) => id === call.action);
    const { busy, isTakingBack, screen } = this.#state;
    if (isTakingBack) throw new Error("Their ideas are being taken back. Try again when that's done.");
    if ("id" in call) {
      if (!offered?.ideas?.includes(call.id)) throw new Error(`"${call.action}" doesn't work for ${call.id}. Read the board again for the ideas it works for.`);
      if (busy.has(call.id)) throw new Error(`Something is still going through for ${call.id}. Try again when it's done.`);
      if (screen.at === "rewording" && screen.id === call.id) throw new Error("The person is changing those words themselves.");
    } else if (!offered) throw new Error(`"${call.action}" isn't offered now. Read the board again for what is.`);
    if ("words" in call && call.words.trim() === "") throw new Error("There are no words to send.");
    const failed = await this.#act(call);
    if (failed) throw new Error(failed);
    return this.#read();
  }

  async #act(call: IdeasAgentCall): Promise<string | undefined> {
    switch (call.action) {
      case "send":
        // It goes beside whatever the person is writing, and leaves that alone.
        return this.#sendOnce(call.words.trim());
      case "change-words":
        return this.#apart(call.id, async (id) => {
          const changed = await this.#mineFrom(this.options.store.changeWords(id, call.words.trim()));
          this.#forgetApart(id);
          this.#keep(changed);
        });
      case "take-all-back":
        await this.takeAllBack();
        return this.problem("takeAllBack");
      case "show":
        this.show(call.id);
        return undefined;
      case "want":
        await this.want(call.id, call.on);
        break;
      case "report":
        await this.report(call.id);
        break;
      case "yes":
        await this.yes(call.id);
        break;
      case "take-down":
        await this.takeDown(call.id);
        break;
    }
    return this.problem(call);
  }

  // The same words sent again meanwhile are the same send. It's noted before it starts, because starting tells everybody
  // who watches the board, and one of them may send the same.
  #sendOnce(words: string): Promise<string | undefined> {
    const going = this.#sendingApart.get(words);
    if (going) return going.over;
    let start!: (sending: Promise<string | undefined>) => void;
    const own: SendingApart = { id: undefined, over: new Promise((resolve) => (start = resolve)) };
    this.#sendingApart.set(words, own);
    start(
      this.#sendApart(words, own).finally(() => {
        // Once its idea was taken down or changed, a later send of the same words may be in its place.
        if (this.#sendingApart.get(words) === own) this.#sendingApart.delete(words);
      }),
    );
    return own.over;
  }

  // One that had no answer may have arrived, so the same words go again as the same idea, unless the page shows it.
  async #sendApart(words: string, own: SendingApart): Promise<string | undefined> {
    const tried = this.#triedApart.get(words);
    if (tried && this.mine(tried.id)) {
      this.#sentFromHere(tried.id);
      return undefined;
    }
    const id = tried?.id ?? newId();
    this.#triedApart.set(words, { ...tried, id });
    const post = async (as: string) => {
      own.id = as;
      this.#keepNew(await this.#mineFrom(this.options.store.send({ id: as, words })));
    };
    return this.#apart(id, async () => {
      try {
        await post(id);
      } catch (error) {
        if (!(error instanceof IdeasRefusal)) throw error;
        this.#triedApart.delete(words);
        if (tried?.shown === undefined) throw error;
        // The page showed that idea once and the service won't have it back: it was taken down somewhere else.
        const next = newId();
        this.#triedApart.set(words, { id: next });
        try {
          await post(next);
        } catch (again) {
          if (again instanceof IdeasRefusal) this.#triedApart.delete(words);
          throw again;
        }
      }
      this.#triedApart.delete(words);
    });
  }

  async #apart(id: string, work: (id: string) => Promise<void>): Promise<string | undefined> {
    this.#set({ busy: new Set([...this.#state.busy, id]) });
    let failed: string | undefined;
    try {
      await work(id);
      this.#readLater();
    } catch (error) {
      failed = problemWords(error, ideasWords.didNotSend);
    }
    this.#set({ busy: new Set([...this.#state.busy].filter((other) => other !== id)) });
    if (failed === undefined && this.#state.isPartial) await this.refresh();
    return failed;
  }
}

const wanting = (idea: IdeaOther, wanted: boolean): IdeaOther => ({ ...idea, wanted, count: undefined });

/**
 * Sets up "Got an idea?" for an app: its words, where ideas are kept, and what to do with a finished one. Make it once,
 * outside a component, and give it to `IdeasRow`, `IdeasBoard` and `IdeasSpot`. It calls nothing until one of them is on
 * the page, and then only the functions in `store`.
 *
 * @example
 * const ideas = createIdeas({
 *   app: "Weeknights",
 *   questions: ["what do you keep having to look up?", "what bugs you every single time?"],
 *   readBy: [],
 *   store: ideaStore, // load, send, yes, changeWords, takeDown, takeAllBack, want, report, saw
 *   show: (spot) => router.navigate(placeFor(spot)),
 * });
 */
function createIdeas(options: IdeasOptions): Ideas {
  return new Ideas(options);
}
