import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { holdLastWords, withLastWordsHeld } from "@/registry/ouro/lib/ouro/hold-last-words";

const strong = createElement("strong", null, "three");

describe("holdLastWords", () => {
  it("puts a no-break space between a string's last two words, and nowhere else", () => {
    expect(holdLastWords("Braise for three hours.")).toBe("Braise for three\u00a0hours.");
    expect(holdLastWords("Braise it for three hours. \n")).toBe("Braise it for three\u00a0hours. \n");
    // 24 characters is the longest pair held.
    expect(holdLastWords("It has the seven architecture-led")).toBe("It has the seven\u00a0architecture-led");
    expect(holdLastWords("It has real abcdefghijk abcdefghijkl")).toBe("It has real abcdefghijk\u00a0abcdefghijkl");
    expect(holdLastWords("It has real abcdefghijkl abcdefghijkl")).toBe("It has real abcdefghijkl abcdefghijkl");
  });

  it("holds the end of a list of children that ends in words, and keeps the rest of the list", () => {
    expect(holdLastWords(["Braise for ", strong, " whole hours."])).toEqual(["Braise for ", strong, " whole\u00a0hours."]);
    expect(holdLastWords(["Braise for ", strong, " whole hours.", null, undefined, false])).toEqual(["Braise for ", strong, " whole\u00a0hours.", null, undefined, false]);
    expect(holdLastWords([strong, 3, " whole hours."])).toEqual([strong, 3, " whole\u00a0hours."]);
    // A value in the text is part of it, wherever the space falls.
    expect(holdLastWords(["Delete the folder ", "Photos", "?"])).toEqual(["Delete the folder\u00a0", "Photos", "?"]);
    expect(holdLastWords(["Give all of it to ", "Ana", " now."])).toEqual(["Give all of it to ", "Ana", "\u00a0now."]);
    expect(holdLastWords(["Braise it for ", false, 3, " hours."])).toEqual(["Braise it for ", false, 3, "\u00a0hours."]);
    expect(holdLastWords(["Braise it for ", 3])).toEqual(["Braise it for\u00a0", 3]);
  });

  it("leaves a few words, a long pair, a break of the writer's own and anything that does not end in words as they are", () => {
    const same: ReactNode[] = [
      "Not found yet",
      "",
      "Read more in src/mind/prompt-builder.ts",
      "It is held already, on the\u00a0end.",
      "One line and then\nanother",
      "One line and two  spaces",
      ["Not ", "found yet"],
      ["Braise this for whole ", strong],
      [strong, " hours."],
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
    expect(withLastWordsHeld({ id: "a", children: "Braise for three hours." })).toEqual({ id: "a", children: "Braise for three\u00a0hours." });
    const bare: { id: string; children?: ReactNode } = { id: "a" };
    expect("children" in withLastWordsHeld(bare)).toBe(false);
  });
});
