import { describe, expect, it } from "vitest";
import {
  beforeSend,
  comeBack,
  IdeasRefusal,
  nameFor,
  newsFor,
  problemWords,
  readMine,
  readOther,
  readPage,
  sectionsFor,
  statusFor,
  type IdeaMine,
  type IdeaMineInput,
  type IdeaOther,
  type IdeaOtherInput,
} from "@/registry/ouro/lib/ouro/ideas-page";

const drawing = { screen: "a.png", alone: "a-alone.png", says: "a brick on the wheel" };
const mine = (idea: Partial<IdeaMineInput>): IdeaMine => readMine({ id: "m", words: "a hat", state: "sent", ...idea })!;
const other = (idea: Partial<IdeaOtherInput>): IdeaOther => readOther({ id: "o", words: "a hat", place: "idea", ...idea })!;

describe("reading an ideas page", () => {
  it("leaves out what a newer service sends, and keeps the rest", () => {
    const page = readPage({
      open: true,
      from: "tomorrow",
      yours: [
        { id: "a", words: "a brick", state: "asked", drawing, unseen: true },
        { id: "b", words: "a hat", state: "a state from tomorrow" },
        { id: "b2", words: "a hat", state: "toString" },
        { id: "b3", state: "sent" },
        "not an idea",
      ],
      others: [
        { id: "c", words: "gold", place: "idea" },
        { id: "d", place: "building", line: "You'd get a nudge at 9pm", drawing: { screen: "only a screen" } },
        { id: "f", words: "odd", place: "a place from tomorrow" },
        { words: "no id", place: "idea" },
        null,
      ],
      new: { id: "g", spot: "wheel.brick", name: "the brick" },
    });
    expect(page.yours.map(({ id }) => id)).toEqual(["a"]);
    expect(page.yours[0]!.drawing).toEqual(drawing);
    expect(page.others.map(({ id }) => id)).toEqual(["c", "d"]);
    expect(page.others[1]!.drawing).toBeUndefined();
    expect(page.new).toEqual({ id: "g", spot: "wheel.brick", name: "the brick" });
  });

  it("reads a page with nothing on it as open and empty, and refuses a reply that is no page", () => {
    expect(readPage({})).toEqual({ open: true, yours: [], others: [], new: undefined, readBy: undefined });
    expect(readPage({ open: false, new: { id: "g", spot: "wheel" }, readBy: ["Cloudflare", 3] })).toMatchObject({ open: false, new: undefined, readBy: undefined });
    expect(readPage({ readBy: ["Cloudflare"] }).readBy).toEqual(["Cloudflare"]);
    expect(readPage({ readBy: [] }).readBy).toEqual([]);
    expect(() => readPage("<!doctype html>")).toThrow("gave no page");
    expect(() => readPage([])).toThrow("gave no page");
    expect(() => readPage(null)).toThrow("gave no page");
  });

  it("keeps nobody's name, whatever the service sent", () => {
    const read = readOther({ id: "c", words: "gold", place: "idea", name: "Eytan", sender: "Eytan" });
    expect(JSON.stringify(read)).not.toContain("Eytan");
  });

  it("keeps somebody else's idea when its words are gone, even with nothing else left to show", () => {
    expect(readOther({ id: "a", words: null, place: "building", line: "The list would sort itself." })?.words).toBeUndefined();
    expect(readOther({ id: "a", place: "building", drawing })?.drawing).toEqual(drawing);
    expect(readOther({ id: "a", place: "building", wanted: true })).toMatchObject({ id: "a", wanted: true, canReport: true });
  });

  it("leaves out an idea with a field of the wrong kind, and nothing else", () => {
    const good = { id: "good", words: "a hat", state: "sent" };
    const wrong = [{ id: 3 }, { words: 3 }, { answer: {} }, { line: 1 }, { spot: [] }, { unseen: "yes" }, { update: 1 }, { canChange: "no" }];
    expect(readPage({ yours: [...wrong.map((field) => ({ ...good, ...field })), good] }).yours.map(({ id }) => id)).toEqual(["good"]);
    const shared = { id: "good", words: "a hat", place: "idea" };
    const odd = [{ words: 3 }, { answer: 1 }, { line: {} }, { spot: 1 }, { unseen: 1 }, { update: "" }, { wanted: "yes" }, { canReport: 0 }, { count: "3" }, { count: 1.5 }];
    expect(readPage({ others: [...odd.map((field) => ({ ...shared, ...field })), shared] }).others.map(({ id }) => id)).toEqual(["good"]);
  });

  it("reads a field given as null as left out", () => {
    expect(readMine({ id: "a", words: "a hat", state: "sent", answer: null, unseen: null, canChange: null, drawing: null })).toMatchObject({ answer: undefined, unseen: false, canChange: true, drawing: undefined });
    expect(readOther({ id: "a", place: "idea", count: null, wanted: true, canReport: null })).toMatchObject({ count: undefined, canReport: true });
    expect(readPage({ open: null, yours: null, others: null, new: null, readBy: null })).toEqual({ open: true, yours: [], others: [], new: undefined, readBy: undefined });
  });

  it("leaves out only the drawing when it can't be read", () => {
    expect(mine({ drawing: { ...drawing, alone: 3 } as never })).toMatchObject({ id: "m", drawing: undefined });
    expect(mine({ drawing: "a.png" as never })).toMatchObject({ id: "m", drawing: undefined });
    expect(mine({ drawing: { screen: "a.png", says: "a brick" } }).drawing).toEqual({ screen: "a.png", alone: undefined, says: "a brick" });
  });

  it("refuses a page whose lists or switch are the wrong kind of thing", () => {
    expect(() => readPage({ open: "yes" })).toThrow('"open" as something other than a boolean');
    expect(() => readPage({ yours: {} })).toThrow('"yours" as something other than a list');
    expect(() => readPage({ others: "none" })).toThrow('"others" as something other than a list');
  });

  it("reads an idea kept off the board as a no that says why, and hands back the state it was given", () => {
    const kept = mine({ state: "kept", answer: "It has somebody's phone number in it.", canChange: true });
    expect(kept).toMatchObject({ state: "no", given: "kept", canChange: true });
    expect(comeBack(kept, "Sent.")).toBe("It has somebody's phone number in it.");
    expect(mine({ state: "deciding" })).toMatchObject({ state: "sent", given: "deciding", canChange: true });
    expect(mine({ state: "in" }).canChange).toBe(false);
    expect(mine({ state: "asked", canChange: false }).canChange).toBe(false);
  });
});

describe("the words on an ideas board", () => {
  it("counts the others only for somebody who wants it, and never says nobody else does", () => {
    expect(statusFor(other({ count: 7 }))).toBeUndefined();
    expect(other({ count: 7 }).count).toBeUndefined();
    expect(statusFor(other({ wanted: true, count: 2 }))).toBe("You and 2 others want this. We'll tell you when it's in the app.");
    expect(statusFor(other({ wanted: true, count: 1, place: "building" }))).toBe("You and 1 other want this. We'll tell you when it's in the app.");
    expect(statusFor(other({ wanted: true, count: 0 }))).toBe("We'll tell you when it's in the app.");
    expect(statusFor(other({ wanted: true, count: 1200 }))).toMatch(/^You and 1,200 others want this\./);
  });

  it("says what became of somebody else's idea", () => {
    expect(statusFor(other({ place: "no", answer: "It would cost too much." }))).toBe("It would cost too much.");
    expect(statusFor(other({ place: "in" }))).toBeUndefined();
    expect(statusFor(other({ place: "in", wanted: true }))).toBe("You wanted this too");
    expect(statusFor(other({ place: "in", wanted: true, update: true }))).toBe("It's in the newest version. Update the app to get it.");
  });

  it("says what came back on one of yours", () => {
    expect(comeBack(mine({}))).toBe("No answer yet.");
    expect(comeBack(mine({}), "Sent.")).toBe("Sent.");
    expect(comeBack(mine({ state: "yes" }))).toBe("Yes! We'll tell you when it's in the app.");
    expect(comeBack(mine({ state: "no" }))).toBe("We're not doing this one.");
    expect(comeBack(mine({ state: "in" }))).toBeUndefined();
    expect(comeBack(mine({ state: "in", update: true }))).toBe("It's in the newest version. Update the app to get it.");
    expect(comeBack(mine({ state: "asked", answer: "Like this?" }))).toBe("Like this?");
  });

  it("names every company whose AI reads an idea, before it is sent", () => {
    const says = (readBy: string[], more = {}) => beforeSend({ board: true, readBy, ...more });
    expect(says([])).toBe("Everyone can see your idea, without your name.");
    expect(says(["Anthropic"])).toBe("Everyone can see your idea, without your name. Anthropic's AI reads it first.");
    expect(says(["Cloudflare", "Anthropic"])).toBe("Everyone can see your idea, without your name. Cloudflare's and Anthropic's AI read it first.");
    expect(says(["A", "B", "C"])).toMatch(/ A's, B's, and C's AI read it first\.$/);
    expect(says([], { board: false })).toBe("Only we see your idea.");
    expect(says([], { whoSees: "Your household can see it." })).toBe("Your household can see it.");
  });

  it("names a repeated button after its idea, in one line", () => {
    expect(nameFor("I want this", { words: "a shopping\n list" })).toBe("I want this: a shopping list");
    expect(nameFor("I want this", { line: "The list sorts itself." })).toBe("I want this: The list sorts itself.");
    expect(nameFor("I want this", { drawing })).toBe("I want this: a brick on the wheel");
    expect(nameFor("I want this", { words: "🎉" })).toBe("I want this: 🎉");
    expect(nameFor("I want this", {})).toBe("I want this");
    expect(nameFor("I want this", { words: " \n " })).toBe("I want this");
  });

  it("leaves words that can't be read aloud off a button's name", () => {
    const names = (words: string) => nameFor("I want this", { words }) !== "I want this";
    for (const words of [
      "a hat\u0007",
      "fix 3f2504e0-4f89-11d3-9a0c-0305e82c3301",
      "fix 3F2504E0-4F89-11D3-9A0C-0305E82C3301 please",
      "broken since a1b2c3d",
      "my key is aB3dE5fG7hJ9kL1mN3pQ",
      "aB3dE5fG/7hJ9kL1mN3pQ==",
      "fix 12345678-1234-1234-1234-123456789012 please",
      "since abcdef1",
      "since 1234abc",
      "my key is aB3dE5fG7hJ9kL1mN3pQ please",
      "aBcDeFgHiJkLmNoPqRs1",
      "gggg1111GGGGhh22HHgg",
      "gggg1111-GG22gg33333",
      "a1B2c3D4e5-F6g7H8iJkL",
      "a1B2c3D4e5-iJkLF6g7H8",
    ])
      expect(names(words), words).toBe(false);
    for (const words of [
      "facade and 1234567",
      "colour it #a1b2c3d",
      "call 0123456789012345678901",
      "supercalifragilisticexpialidocious",
      "Supercalifragilisticexpialidocious2",
      "open aB3dE5fG/7hJ9kL1mN3pQ",
      "read Recipe-a1-B2-c3-D4-e5-F6-g7",
      "aB3dE5fG7hJ9kL1mN3p",
      "defaced",
      "aBcDeFgHiJkLmNoPqRsT",
      "A1B2C3D4E5F6G7H8J9K0",
      "a1b2c3d4e5f6g7h8j9k0",
      "ggggg1111GGGGhh22HHgg",
      "g1----------G222222222",
    ])
      expect(names(words), words).toBe(true);
  });

  it("keeps mixed-case hyphenated words in a name when they contain no digits", () => {
    const words = "Ab-Cd-Ef-Gh-Ij-Kl-Mn-Op-Qr-St";
    expect(nameFor("I want this", { words })).toBe(`I want this: ${words}`);
    expect(nameFor("I want this", { words: `${words}1` })).toBe("I want this");
  });

  it("shows the service's own reason, and never the text of any other error", () => {
    expect(new IdeasRefusal("No.").name).toBe("IdeasRefusal");
    expect(problemWords(new IdeasRefusal("That's too long."), "Try again.")).toBe("That's too long.");
    expect(problemWords(new Error("ECONNRESET"), "Try again.")).toBe("Try again.");
  });

  it("puts a question first in the news, then a finished idea, then any other answer", () => {
    const news = (yours: IdeaMine[], others: IdeaOther[] = [], drawings = true) => newsFor({ open: true, yours, others }, drawings)?.says;
    const asked = mine({ id: "q", state: "asked", drawing, unseen: true });
    const left = mine({ id: "l", state: "asked", drawing });
    const made = mine({ words: "put a brick\non the wheel", state: "in", unseen: true });
    expect(newsFor(undefined, true)).toBeUndefined();
    expect(news([])).toBeUndefined();
    expect(news([made, asked])).toBe("There's a drawing of your idea");
    expect(news([made, asked], [], false)).toBe("There's an answer");
    expect(news([made])).toBe("It's in: put a brick on the wheel");
    // One they read and left gives way to news they haven't seen, and is asked again once there's none.
    expect(news([left])).toBe("There's a drawing of your idea");
    expect(news([left, asked])).toBe("There's a drawing of your idea");
    expect(newsFor({ open: true, yours: [left, asked], others: [] }, true)?.asked).toBe(asked);
    expect(news([left, made])).toBe("It's in: put a brick on the wheel");
    expect(news([left], [other({ wanted: true, unseen: true })])).toBe("There's news on one you wanted");
    expect(news([left], [other({ unseen: true }), other({ wanted: true })])).toBe("There's a drawing of your idea");
    expect(news([], [other({ place: "in", wanted: true, unseen: true })])).toBe("It's in: a hat");
    expect(news([], [other({ words: undefined, place: "in", wanted: true, unseen: true })])).toBe("Something you wanted is in");
    expect(news([made], [other({ place: "in", wanted: true, unseen: true })])).toBe("It's in: put a brick on the wheel");
    expect(news([mine({ state: "yes", unseen: true })], [other({ place: "in", wanted: true, unseen: true })])).toBe("It's in: a hat");
    expect(news([mine({ state: "in" })], [other({ place: "in", wanted: true })])).toBeUndefined();
    expect(news([mine({ state: "no", unseen: true })])).toBe("There's an answer");
    expect(news([], [other({ wanted: true, unseen: true })])).toBe("There's news on one you wanted");
    expect(news([], [other({ unseen: true })])).toBeUndefined();
  });
});

describe("the sections of an ideas board", () => {
  const page = (yours: IdeaMine[] = []) => ({ open: true, yours, others: [] });

  it("shows somebody else's no only to somebody who wanted it", () => {
    const sections = sectionsFor(page([mine({ id: "in", state: "in" }), mine({ id: "w" })]), [other({ id: "n", place: "no" }), other({ id: "y", place: "no", wanted: true }), other({ id: "b", place: "building" }), other({ id: "i", place: "in" })], "");
    expect(sections.ideas.map(({ id }) => id)).toEqual(["y"]);
    expect(sections.building.map(({ id }) => id)).toEqual(["b"]);
    expect(sections.isNew.map(({ id }) => id)).toEqual(["i"]);
    expect(sections.waiting.map(({ id }) => id)).toEqual(["w"]);
    expect(sections.arrived.map(({ id }) => id)).toEqual(["in"]);
  });

  it("cuts a crowded board to twelve and any you want, until your words find the rest", () => {
    const crowd = Array.from({ length: 40 }, (_, i) => other({ id: `${i}`, words: i === 30 ? "a spârkly unicorn" : `idea number ${i}`, wanted: i === 35 }));
    const shown = (draft: string, others = crowd) => sectionsFor(page(), others, draft);
    expect(shown("").ideas.map(({ id }) => id)).toEqual([...Array.from({ length: 12 }, (_, i) => `${i}`), "35"]);
    expect(shown("").isCut).toBe(true);
    expect(shown("a sparkly one please").ideas.map(({ id }) => id)).toEqual(["30"]);
    expect(shown("unicorns").ideas.map(({ id }) => id)).toEqual(["30"]);
    expect(shown("unicorns").isCut).toBe(false);
    expect(shown("could you please").isCut).toBe(true);
    expect(shown("spark").ideas.map(({ id }) => id)).toEqual(["30"]);
    expect(shown("unicorn", crowd.slice(0, 5))).toMatchObject({ isCut: false, ideas: crowd.slice(0, 5) });
  });

  it("finds words however they are written", () => {
    const crowd = Array.from({ length: 13 }, (_, i) => other({ id: `${i}`, words: i === 12 ? "Eine Straße für ELCHE" : `Number ${i}.` }));
    for (const draft of ["strasse", "STRASSE", "straße", "elche"]) expect(sectionsFor(page(), crowd, draft).ideas.map(({ id }) => id), draft).toEqual(["12"]);
  });

  it("finds nothing by a word too common or too short, though an idea has it", () => {
    const crowd = Array.from({ length: 13 }, (_, i) => other({ id: `${i}`, words: "the ox" }));
    for (const draft of ["the", "ox"]) expect(sectionsFor(page(), crowd, draft).isCut, draft).toBe(true);
    expect(sectionsFor(page(), crowd.slice(1), "").isCut).toBe(false);
  });

  it("finds an idea by its line as well as its words", () => {
    const crowd = Array.from({ length: 13 }, (_, i) => other({ id: `${i}`, line: i === 12 ? "timer" : undefined }));
    expect(sectionsFor(page(), crowd, "timer").ideas.map(({ id }) => id)).toEqual(["12"]);
  });

  it("finds an idea with no words left by its line", () => {
    const crowd = Array.from({ length: 13 }, (_, i) => other({ id: `${i}`, words: undefined, line: i === 12 ? "It sorts by aisle." : `Number ${i}.` }));
    expect(sectionsFor(page(), crowd, "aisle").ideas.map(({ id }) => id)).toEqual(["12"]);
    const drawn = [...crowd, other({ id: "d", words: undefined, drawing })];
    expect(sectionsFor(page(), drawn, "aisle").ideas.map(({ id }) => id)).toEqual(["12"]);
  });
});
