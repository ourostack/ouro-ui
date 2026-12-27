import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { holdLastWords, withLastWordsHeld } from "@/registry/ouro/lib/ouro/hold-last-words";

const strong = createElement("strong", null, "three");

describe("holdLastWords", () => {
  it("puts a no-break space between a string's last two words, and nowhere else", () => {
    expect(holdLastWords("Braise it for three minutes.")).toBe("Braise it for three\u00a0minutes.");
    expect(holdLastWords("Braise it for three minutes. \n")).toBe("Braise it for three\u00a0minutes. \n");
    // The shortest last word held has 7 characters, and the longest pair 24.
    expect(holdLastWords("Now it sees the screen.")).toBe("Now it sees the\u00a0screen.");
    expect(holdLastWords("Now it sees the screen")).toBe("Now it sees the screen");
    expect(holdLastWords("It has the seven architecture-led")).toBe("It has the seven\u00a0architecture-led");
    expect(holdLastWords("Now it has abcdefghijk abcdefghijkl")).toBe("Now it has abcdefghijk\u00a0abcdefghijkl");
    expect(holdLastWords("Now it has abcdefghijkl abcdefghijkl")).toBe("Now it has abcdefghijkl abcdefghijkl");
  });

  it("holds the end of a list of children that ends in words, and keeps the rest of the list", () => {
    expect(holdLastWords(["Braise it for ", strong, " whole minutes."])).toEqual(["Braise it for ", strong, " whole\u00a0minutes."]);
    expect(holdLastWords(["Braise it ", strong, " or four minutes.", null, undefined, false])).toEqual(["Braise it ", strong, " or four\u00a0minutes.", null, undefined, false]);
    expect(holdLastWords([strong, strong, 3, " whole minutes."])).toEqual([strong, strong, 3, " whole\u00a0minutes."]);
    // A value in the text is part of it, wherever the space falls.
    expect(holdLastWords(["Delete the whole folder ", "Photos", "?"])).toEqual(["Delete the whole folder\u00a0", "Photos", "?"]);
    expect(holdLastWords(["Give all of it to ", "Ana", " tonight."])).toEqual(["Give all of it to ", "Ana", "\u00a0tonight."]);
    expect(holdLastWords(["Braise it for ", false, 3, " minutes."])).toEqual(["Braise it for ", false, 3, "\u00a0minutes."]);
    expect(holdLastWords(["Give it the number ", 1234567])).toEqual(["Give it the number\u00a0", 1234567]);
  });

  it("leaves a few words, a short last word, a long pair, a break of the writer's own and anything that does not end in words as they are", () => {
    const same: ReactNode[] = [
      "Not found yet",
      "This can't be undone.",
      "",
      "Read more in src/mind/prompt-builder.ts",
      "It is held already, on the\u00a0ending.",
      "One line and then\nanother.",
      "One line and two  spaces.",
      ["Not ", "found yet"],
      ["Braise this for whole ", strong],
      [strong, strong, strong, strong, " minutes."],
      ["Not ", 3, " found"],
      [],
      [null, false],
      strong,
      42,
      null,
      undefined,
    ];
    for (const node of same) expect(holdLastWords(node)).toBe(node);
  });
});

describe("withLastWordsHeld", () => {
  it("holds the children's last two words, and adds no children to props that have none", () => {
    expect(withLastWordsHeld({ id: "a", children: "Braise it for three minutes." })).toEqual({ id: "a", children: "Braise it for three\u00a0minutes." });
    const bare: { id: string; children?: ReactNode } = { id: "a" };
    expect("children" in withLastWordsHeld(bare)).toBe(false);
  });
});
