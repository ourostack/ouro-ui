export { holdLastWords, withLastWordsHeld };

import type { ReactNode } from "react";

/** The longest pair held together, its space counted: a longer one could be wider than a narrow box. */
const LONGEST = 24;

/** How many words a text has to have to be held: a shorter one fits on a line. */
const FEWEST = 5;

/** The shortest last word held: `text-wrap: pretty` brings a shorter one company by itself at a phone's widths. */
const SHORTEST = 7;

/** The index of the space to change, or a negative number to leave the text alone. */
function lastSpace(text: string): number {
  const end = text.trimEnd();
  const pair = /(?:^|\s)(\S+ \S+)$/.exec(end.slice(-LONGEST - 1))?.[1];
  const space = end.lastIndexOf(" ");
  return pair && pair.length <= LONGEST && end.length - space > SHORTEST ? space : -1;
}

const wordsIn = (text: string): number => (text.match(/\S+/g) ?? []).length;
const hold = (text: string, space: number): string => `${text.slice(0, space)}\u00a0${text.slice(space + 1)}`;

/**
 * The same text with a no-break space between its last two words, so it doesn't end on one word alone where Chromium's
 * `text-wrap: pretty` lets a long one. It reads the end of a string, or of a list of children, values in the text included; a text
 * that ends in an element or a short word, one of a few words, and two words too long for a narrow box come back as they are.
 *
 * @claim "The same text with a no-break space between its last two words, so it doesn't end on one word alone where Chromium's `text-wrap: pretty` lets a long one." registry/ouro/components/ouro/text/text.test.tsx verify:testExists(registry/ouro/components/ouro/text/text.test.tsx::Text > does not leave a long last word alone at any phone width, in either engine)
 * @claim "It reads the end of a string, or of a list of children, values in the text included; a text that ends in an element or a short word, one of a few words, and two words too long for a narrow box come back as they are." registry/ouro/lib/ouro/hold-last-words.test.ts verify:testExists(registry/ouro/lib/ouro/hold-last-words.test.ts::holdLastWords > leaves a few words, a short last word, a long pair, a break of the writer's own and anything that does not end in words as they are)
 * @internal
 */
function holdLastWords(node: ReactNode): ReactNode {
  if (typeof node === "string") {
    const space = wordsIn(node) < FEWEST ? -1 : lastSpace(node);
    return space < 0 ? node : hold(node, space);
  }
  if (!Array.isArray(node)) return node;
  // JSX makes one text with values in it ("Delete the folder {name}?") several children: the ones at the end are read as one.
  const children = node as ReactNode[];
  let first = children.length;
  let text = "";
  for (; first > 0; first--) {
    const child = children[first - 1];
    if (typeof child === "string" || typeof child === "number") text = `${child}${text}`;
    else if (child != null && typeof child !== "boolean") break;
  }
  // An element before that text (a link, an icon) counts as a word.
  const before = children.slice(0, first).map((child) => (typeof child === "string" ? child : "x"));
  let space = wordsIn(`${before.join(" ")} ${text}`) < FEWEST ? -1 : lastSpace(text);
  if (space < 0) return node;
  return children.map((child, index) => {
    if (index < first || (typeof child !== "string" && typeof child !== "number")) return child;
    const own = String(child);
    const at = space;
    space -= own.length;
    return at >= 0 && at < own.length ? hold(own, at) : child;
  });
}

/**
 * A part's props with {@link holdLastWords} applied to its children. Props with no children stay
 * without the key, so what a `render` element holds is kept.
 * @claim "Props with no children stay without the key, so what a `render` element holds is kept." registry/ouro/lib/ouro/hold-last-words.test.ts verify:testExists(registry/ouro/lib/ouro/hold-last-words.test.ts::withLastWordsHeld > holds the children's last two words, and adds no children to props that have none)
 * @internal
 */
function withLastWordsHeld<P extends { children?: ReactNode }>(props: P): P {
  return "children" in props ? { ...props, children: holdLastWords(props.children) } : props;
}
