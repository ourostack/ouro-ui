export {
  beforeSend,
  comeBack,
  IdeasRefusal,
  ideasWords,
  nameFor,
  newsFor,
  problemWords,
  readMine,
  readOther,
  readPage,
  sectionsFor,
  statusFor,
  wantedCount,
};
export type {
  IdeaDrawing,
  IdeaMine,
  IdeaMineInput,
  IdeaMineState,
  IdeaNew,
  IdeaOther,
  IdeaOtherInput,
  IdeaPlace,
  IdeasPage,
  IdeasPageInput,
  IdeasSections,
};

/** A drawing of an idea: the app's screen with it pencilled in, the pencil lines alone, and what a screen reader reads. */
interface IdeaDrawing {
  /** The app's screen with the idea pencilled on it. */
  screen: string;
  /** The pencil lines alone, on a clear background. */
  alone?: string | undefined;
  /** What the drawing shows, in words. */
  says: string;
}

/** Where one of the person's own ideas stands. */
type IdeaMineState = "sent" | "asked" | "yes" | "no" | "in";

/** Where somebody else's idea stands. */
type IdeaPlace = "idea" | "building" | "in" | "no";

/** One of the person's own ideas, as the board reads it. */
interface IdeaMine {
  id: string;
  words: string;
  state: IdeaMineState;
  /** The state as the store gave it, which `saw` hands back. */
  given: string;
  answer?: string | undefined;
  line?: string | undefined;
  drawing?: IdeaDrawing | undefined;
  spot?: string | undefined;
  unseen: boolean;
  update: boolean;
  canChange: boolean;
}

/**
 * Somebody else's idea, as the board reads it. It never says whose it is.
 *
 * @claim "It never says whose it is" registry/ouro/lib/ouro/ideas-page.test.ts verify:testExists(registry/ouro/lib/ouro/ideas-page.test.ts::reading an ideas page > keeps nobody's name, whatever the service sent)
 */
interface IdeaOther {
  id: string;
  words?: string | undefined;
  place: IdeaPlace;
  answer?: string | undefined;
  line?: string | undefined;
  drawing?: IdeaDrawing | undefined;
  wanted: boolean;
  /** How many others want it: only for somebody who wants it too, and only when there's anyone. */
  count?: number | undefined;
  canReport: boolean;
  spot?: string | undefined;
  unseen: boolean;
  update: boolean;
}

/** A finished thing somebody else asked for, which this person hasn't met yet. */
interface IdeaNew {
  id: string;
  spot: string;
  name: string;
}

/** The board as one person sees it. */
interface IdeasPage {
  open: boolean;
  yours: readonly IdeaMine[];
  others: readonly IdeaOther[];
  new?: IdeaNew | undefined;
  readBy?: readonly string[] | undefined;
}

/** One of the person's own ideas, as a store gives it. */
interface IdeaMineInput {
  id: string;
  words: string;
  /** `sent`, `asked` ("Is this what you meant?"), `yes`, `no`, `kept` (off the board, and why) or `in`. */
  state: string;
  /** What came back, in the app's words. */
  answer?: string | null | undefined;
  /** What it would do, in one line. */
  line?: string | null | undefined;
  drawing?: IdeaDrawing | null | undefined;
  /** Where in the app it is, once it's in. */
  spot?: string | null | undefined;
  /** There's news on it that the person hasn't seen. */
  unseen?: boolean | undefined;
  /** It's in a newer version than the one that's open. */
  update?: boolean | undefined;
  /** Its words can still change. Left out: while it is `sent` or `asked`. */
  canChange?: boolean | undefined;
}

/** Somebody else's idea, as a store gives it. Leave out who sent it: the board never shows that. */
interface IdeaOtherInput {
  id: string;
  /** Left out once its sender took it back. */
  words?: string | null | undefined;
  /** `idea`, `building`, `in` or `no`. */
  place: string;
  answer?: string | null | undefined;
  line?: string | null | undefined;
  drawing?: IdeaDrawing | null | undefined;
  /** This person said they want it. */
  wanted?: boolean | undefined;
  /** How many others want it. The board shows it only to somebody who wants it too. */
  count?: number | null | undefined;
  /** False for an idea of the app's own. */
  canReport?: boolean | undefined;
  spot?: string | null | undefined;
  unseen?: boolean | undefined;
  update?: boolean | undefined;
}

/** The page a store's `load` gives. */
interface IdeasPageInput {
  /** False while sending is shut. */
  open?: boolean | undefined;
  yours?: readonly IdeaMineInput[] | undefined;
  others?: readonly IdeaOtherInput[] | undefined;
  new?: IdeaNew | null | undefined;
  /** The companies whose AI reads an idea first, when it differs from what the app said. */
  readBy?: readonly string[] | null | undefined;
}

/**
 * What a store throws to refuse with a reason to show. Any other error means the service may not
 * have been reached, so the person is asked to try again.
 *
 * @example
 * throw new IdeasRefusal("That idea isn't here any more.");
 */
class IdeasRefusal extends Error {
  readonly says: string;
  constructor(says: string) {
    super(says);
    this.name = "IdeasRefusal";
    this.says = says;
  }
}

/** The board's words, which Ouro UI's kits share. */
const ideasWords = {
  title: "Got an idea?",
  yourIdea: "Your idea",
  yours: "Yours",
  building: "Being built",
  ideas: "Ideas",
  findRest: "Start writing to find the rest.",
  addPicture: "Add a picture",
  removePicture: "Take the picture off",
  pictureAdded: "Added. Only we see it.",
  pictureFailed: "That picture didn't open. Try another.",
  send: "Send",
  sending: "Sending",
  sent: "Sent. You'll usually get an answer in a few minutes.",
  replaces: "This replaces what you sent.",
  leaveIt: "Leave it as it was",
  shut: "We're behind, so this is shut for now.",
  meant: "Is this what you meant?",
  question: "We like it! Is this what you meant?",
  yes: "Yes, that!",
  changeWords: "Change my words",
  seeOthers: "See the other ideas",
  notNow: "Not now",
  showMe: "Show me",
  takeDown: "Take it down",
  tellMe: "Tell me on this device",
  want: "I want this",
  wantBuilding: "Tell me when it's in",
  wantedIn: "You wanted this too",
  willTell: "We'll tell you when it's in the app.",
  report: "Report this",
  takeBack: "Take back my ideas",
  takeBackSays: "This takes down everything you've sent, and everything you said you want.",
  takeBackYes: "Take them back",
  takeBackNo: "Keep them",
  newer: "It's in the newest version. Update the app to get it.",
  isNew: "New",
  anIdea: "An idea",
  tryAgain: "Try again",
  didNotLoad: "This didn't load. Check your connection.",
  didNotSend: "That didn't send. Check your connection and send it again.",
  didNotGoThrough: "That didn't go through. Check your connection and try again.",
} as const;

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/** A field as it was given: undefined when it's left out or null. It throws when it holds another kind of thing. */
function given(fields: Fields, key: string, kind: "string"): string | undefined;
function given(fields: Fields, key: string, kind: "boolean"): boolean | undefined;
function given(fields: Fields, key: string, kind: "string" | "boolean"): unknown {
  const value = fields[key] ?? undefined;
  if (value !== undefined && typeof value !== kind) throw new TypeError(`The store gave "${key}" as something other than a ${kind}.`);
  return value;
}

function needed(fields: Fields, key: string): string {
  const value = given(fields, key, "string");
  // Stryker disable next-line StringLiteral: nobody meets this error, because `readable` leaves out the part it is about.
  if (value === undefined) throw new TypeError(`The store left out "${key}".`);
  return value;
}

function listOf(fields: Fields, key: string): readonly unknown[] {
  // Stryker disable next-line ArrayDeclaration: anything else in the list is no idea, so it would be left out.
  const value = fields[key] ?? [];
  if (!Array.isArray(value)) throw new TypeError(`The store gave "${key}" as something other than a list.`);
  return value;
}

/** What `read` makes of some fields, or undefined when they can't be read: that part is left out, and the rest stays. */
function readable<T>(value: unknown, read: (fields: Fields) => T): T | undefined {
  try {
    // What isn't fields throws at the first one that is read.
    return read(value as Fields);
    // Stryker disable next-line BlockStatement: a function that returns nothing gives undefined too.
  } catch {
    return undefined;
  }
}

const readDrawing = (value: unknown): IdeaDrawing | undefined =>
  readable(value, (fields) => ({ screen: needed(fields, "screen"), alone: given(fields, "alone", "string"), says: needed(fields, "says") }));

// A state newer than this file has no words here, so its idea is left out rather than shown wrong.
const mineStates = new Map<string, IdeaMineState>([["sent", "sent"], ["deciding", "sent"], ["asked", "asked"], ["yes", "yes"], ["no", "no"], ["kept", "no"], ["in", "in"]]);
const places: readonly string[] = ["idea", "building", "in", "no"] satisfies IdeaPlace[];

/** One of the person's own ideas as a store gave it, or undefined when this version can't read it. */
function readMine(value: unknown): IdeaMine | undefined {
  return readable(value, (fields) => {
    const from = needed(fields, "state");
    const state = mineStates.get(from);
    // Stryker disable next-line StringLiteral: nobody meets this error, because `readable` leaves out the part it is about.
    if (!state) throw new TypeError(`"${from}" is not a state this version knows.`);
    return {
      id: needed(fields, "id"),
      words: needed(fields, "words"),
      state,
      given: from,
      answer: given(fields, "answer", "string"),
      line: given(fields, "line", "string"),
      drawing: readDrawing(fields.drawing),
      spot: given(fields, "spot", "string"),
      unseen: given(fields, "unseen", "boolean") ?? false,
      update: given(fields, "update", "boolean") ?? false,
      canChange: given(fields, "canChange", "boolean") ?? (state === "sent" || state === "asked"),
    };
  });
}

/** Somebody else's idea as a store gave it, or undefined when this version can't read it. */
function readOther(value: unknown): IdeaOther | undefined {
  return readable(value, (fields) => {
    const place = needed(fields, "place");
    // Stryker disable next-line StringLiteral: nobody meets this error, because `readable` leaves out the part it is about.
    if (!places.includes(place)) throw new TypeError(`"${place}" is not a place this version knows.`);
    const count = fields.count ?? 0;
    // Stryker disable next-line StringLiteral: nobody meets this error, because `readable` leaves out the part it is about.
    if (!Number.isInteger(count)) throw new TypeError('The store gave "count" as something other than a whole number.');
    const wanted = given(fields, "wanted", "boolean") ?? false;
    return {
      id: needed(fields, "id"),
      words: given(fields, "words", "string"),
      place: place as IdeaPlace,
      answer: given(fields, "answer", "string"),
      line: given(fields, "line", "string"),
      drawing: readDrawing(fields.drawing),
      wanted,
      count: wanted && (count as number) > 0 ? (count as number) : undefined,
      canReport: given(fields, "canReport", "boolean") ?? true,
      spot: given(fields, "spot", "string"),
      unseen: given(fields, "unseen", "boolean") ?? false,
      update: given(fields, "update", "boolean") ?? false,
    };
  });
}

/**
 * The page a store gave, with what this version can't read left out, so a newer service never empties the board.
 * It throws when the reply is no page at all.
 *
 * @claim "so a newer service never empties the board" registry/ouro/lib/ouro/ideas-page.test.ts verify:testExists(registry/ouro/lib/ouro/ideas-page.test.ts::reading an ideas page > leaves out what a newer service sends, and keeps the rest)
 * @claim "It throws when the reply is no page at all" registry/ouro/lib/ouro/ideas-page.test.ts verify:testExists(registry/ouro/lib/ouro/ideas-page.test.ts::reading an ideas page > reads a page with nothing on it as open and empty, and refuses a reply that is no page)
 */
function readPage(value: unknown): IdeasPage {
  if (!isFields(value)) throw new TypeError("The store's load() gave no page.");
  const { readBy } = value;
  return {
    open: given(value, "open", "boolean") ?? true,
    yours: listOf(value, "yours").flatMap((idea) => readMine(idea) ?? []),
    others: listOf(value, "others").flatMap((idea) => readOther(idea) ?? []),
    new: readable(value.new, (made) => ({ id: needed(made, "id"), spot: needed(made, "spot"), name: needed(made, "name") })),
    readBy: Array.isArray(readBy) && readBy.every((name) => typeof name === "string") ? readBy : undefined,
  };
}

/** The words to show for a failure: the service's own after a refusal, or `otherwise`. */
function problemWords(error: unknown, otherwise: string): string {
  return error instanceof IdeasRefusal ? error.says : otherwise;
}

function listed(names: readonly string[]): string {
  const owned = names.map((name) => `${name}'s`);
  if (owned.length < 3) return owned.join(" and ");
  return `${owned.slice(0, -1).join(", ")}, and ${owned[owned.length - 1]}`;
}

/** What the writer says before Send: who can see the idea, and whose AI reads it first. */
function beforeSend({ whoSees, board, readBy }: { whoSees?: string | undefined; board: boolean; readBy: readonly string[] }): string {
  const who = whoSees ?? (board ? "Everyone can see your idea, without your name." : "Only we see your idea.");
  return readBy.length === 0 ? who : `${who} ${listed(readBy)} AI ${readBy.length === 1 ? "reads" : "read"} it first.`;
}

/** What came back on one of the person's own ideas. `sent` is what to say right after they sent it here. */
function comeBack(idea: IdeaMine, sent?: string): string | undefined {
  switch (idea.state) {
    case "sent":
      return idea.answer ?? sent ?? "No answer yet.";
    case "yes":
      return idea.answer ?? "Yes! We'll tell you when it's in the app.";
    case "no":
      return idea.answer ?? "We're not doing this one.";
    case "in":
      return idea.update ? ideasWords.newer : idea.answer;
    case "asked":
      return idea.answer;
  }
}

const canWant = (idea: IdeaOther) => idea.place === "idea" || idea.place === "building";

/**
 * How many want it with this person, and that they'll hear. Undefined until they want it: a count is never a reason to.
 *
 * @claim "a count is never a reason to" registry/ouro/lib/ouro/ideas-page.test.ts verify:testExists(registry/ouro/lib/ouro/ideas-page.test.ts::the words on an ideas board > counts the others only for somebody who wants it, and never says nobody else does)
 */
function wantedCount(idea: IdeaOther): string | undefined {
  if (!idea.wanted || !canWant(idea)) return undefined;
  if (idea.count === undefined) return ideasWords.willTell;
  return `You and ${idea.count.toLocaleString("en-US")} other${idea.count === 1 ? "" : "s"} want this. ${ideasWords.willTell}`;
}

/** The line under somebody else's idea. */
function statusFor(idea: IdeaOther): string | undefined {
  if (idea.place === "no") return idea.answer;
  if (idea.place !== "in") return wantedCount(idea);
  if (idea.update) return ideasWords.newer;
  return idea.wanted ? ideasWords.wantedIn : undefined;
}

const oneLine = (words: string) => words.replace(/[\s\u0085]+/g, " ").trim();

// Ouro HX's accessible-name rule (ouro-ui-core, standard/hx/accessible-names.md): a name never holds a machine's id.
const guid = /(?<![A-Za-z0-9_-])[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![A-Za-z0-9_-])/i;
const hex = /(?<![A-Za-z0-9_#])(?=[0-9a-f]*[0-9])(?=[0-9a-f]*[a-f])[0-9a-f]{7,}(?![A-Za-z0-9_])/i;
const token = /(?<![A-Za-z0-9_+/=-])[A-Za-z0-9+/_-]{20,}={0,2}(?![A-Za-z0-9_+/=-])/g;

/** Letters, capitals and digits mixed the way a random string mixes them, and not a path or a slug with a word in it. */
function isRandom(run: string): boolean {
  if (![/[0-9]/, /[a-z]/, /[A-Z]/].every((kind) => kind.test(run))) return false;
  if (run.includes("/") && !/[+=]/.test(run)) return false;
  if (run.split(/[-_]/).some((part) => /^[A-Za-z]{4,}$/.test(part))) return false;
  const switches = run.match(/[0-9]+|[a-z]+|[A-Z]+|[^0-9A-Za-z]+/g)!.length - 1;
  return switches / run.length >= 0.3;
}

const hasMachineId = (words: string) => guid.test(words) || hex.test(words) || [...words.matchAll(token)].some(([run]) => isRandom(run));

/**
 * A button's name when several on the page share its title: "I want this: a shopping list". It is the title alone when
 * the idea has nothing that can be read aloud in one line.
 */
function nameFor(title: string, idea: { words?: string | undefined; line?: string | undefined; drawing?: IdeaDrawing | undefined }): string {
  const about = oneLine(idea.words ?? idea.line ?? idea.drawing?.says ?? "");
  return about === "" || /\p{Cc}/u.test(about) || hasMachineId(about) ? title : `${title}: ${about}`;
}

/**
 * The first of the person's own ideas that asks them something. One they have read and left gives way to news they
 * haven't seen, or leaving it would hide every later answer.
 *
 * @claim "One they have read and left gives way to news they haven't seen, or leaving it would hide every later answer." registry/ouro/lib/ouro/ideas-page.test.ts verify:testExists(registry/ouro/lib/ouro/ideas-page.test.ts::the words on an ideas board > puts a question first in the news, then a finished idea, then any other answer)
 */
const askedIn = (page: IdeasPage) =>
  page.yours.find((idea) => idea.state === "asked" && idea.unseen) ??
  (page.yours.some((idea) => idea.unseen) || page.others.some((idea) => idea.wanted && idea.unseen) ? undefined : page.yours.find((idea) => idea.state === "asked"));

/** The first finished idea they sent or wanted and haven't seen. */
const arrivedIn = (page: IdeasPage) =>
  page.yours.find((idea) => idea.state === "in" && idea.unseen) ?? page.others.find((idea) => idea.place === "in" && idea.wanted && idea.unseen);

/** The news the row says under "Got an idea?", with what it's about; undefined without news. */
function newsFor(page: IdeasPage | undefined, drawings: boolean): { says: string; asked?: IdeaMine; arrived?: IdeaMine | IdeaOther; told?: IdeaMine | IdeaOther } | undefined {
  if (!page) return undefined;
  const asked = askedIn(page);
  if (asked) return { says: drawings && asked.drawing ? "There's a drawing of your idea" : "There's an answer", asked };
  const arrived = arrivedIn(page);
  if (arrived) return { says: arrived.words === undefined ? "Something you wanted is in" : `It's in: ${oneLine(arrived.words)}`, arrived };
  const mine = page.yours.find((idea) => idea.unseen);
  if (mine) return { says: "There's an answer", told: mine };
  const wanted = page.others.find((idea) => idea.wanted && idea.unseen);
  return wanted && { says: "There's news on one you wanted", told: wanted };
}

// Words too common to find an idea by.
const common = new Set(
  "the and for you your can could would should that this with have want wish when what from like more make add get let its but not are was were one some there they them then than app please into just also how who why all".split(" "),
);

function keys(words: string): string[] {
  // Capitals first, because ß becomes SS only that way.
  const folded = words.normalize("NFKD").replace(/\p{M}/gu, "").toUpperCase().toLowerCase();
  return folded.split(/[^\p{L}\p{N}]/u).filter((word) => word.length > 2 && !common.has(word));
}

/** The board's sections, in order. */
interface IdeasSections {
  /** The person's own ideas that aren't in yet. */
  waiting: readonly IdeaMine[];
  /** The person's own ideas that are in. */
  arrived: readonly IdeaMine[];
  /** Everybody else's that are in. */
  isNew: readonly IdeaOther[];
  building: readonly IdeaOther[];
  ideas: readonly IdeaOther[];
  /** Some aren't shown until the person writes. */
  isCut: boolean;
}

const shownAtOnce = 12;

/**
 * The board's sections for what the person is writing. A board of more than twelve is cut to its first twelve, plus
 * any they want or have news on, until their words find the rest. `kept` are the ones that stay whatever comes of that:
 * news they've just seen, and one they've just stopped wanting, never go from under them.
 *
 * @claim "A board of more than twelve is cut to its first twelve" registry/ouro/lib/ouro/ideas-page.test.ts verify:testExists(registry/ouro/lib/ouro/ideas-page.test.ts::the sections of an ideas board > cuts a crowded board to twelve and any you want, until your words find the rest)
 * @claim "`kept` are the ones that stay whatever comes of that: news they've just seen, and one they've just stopped wanting, never go from under them." registry/ouro/lib/ouro/ideas.test.ts verify:testExists(registry/ouro/lib/ouro/ideas.test.ts::getting around an ideas board > keeps what they saw news on or pressed on a crowded board, until the row is pressed again)
 */
function sectionsFor(page: Pick<IdeasPage, "yours">, others: readonly IdeaOther[], draft: string, kept: ReadonlySet<string> = new Set()): IdeasSections {
  const all = {
    isNew: others.filter((idea) => idea.place === "in"),
    building: others.filter((idea) => idea.place === "building"),
    ideas: [...others.filter((idea) => idea.place === "no" && idea.wanted), ...others.filter((idea) => idea.place === "idea")],
  };
  const own = { waiting: page.yours.filter((idea) => idea.state !== "in"), arrived: page.yours.filter((idea) => idea.state === "in") };
  if (Object.values(all).every((ideas) => ideas.length <= shownAtOnce)) return { ...own, ...all, isCut: false };
  const wanted = keys(draft);
  const matches = (idea: IdeaOther) =>
    keys([idea.words, idea.line].join(" ")).some((has) => wanted.some((want) => has.startsWith(want) || want.startsWith(has)));
  const found = new Set(Object.values(all).flat().filter(matches));
  let plain = 0;
  const keep = (idea: IdeaOther) => (found.size > 0 ? found.has(idea) : idea.wanted || idea.unseen || kept.has(idea.id) || plain++ < shownAtOnce);
  const cut = (ideas: readonly IdeaOther[]) => {
    plain = 0;
    return ideas.filter(keep);
  };
  return { ...own, isNew: cut(all.isNew), building: cut(all.building), ideas: cut(all.ideas), isCut: found.size === 0 };
}
