export { holdLastWords, withLastWordsHeld };

import type { ReactNode } from "react";

/** The most characters two words, and the space between them, may take and still be held together: longer, and the pair could be wider than a narrow box. */
const LONGEST = 24;

/** A text of fewer words is a label, not a paragraph. */
const FEWEST = 4;

const wordsIn = (node: unknown): number => (typeof node === "string" ? (node.match(/\S+/g) ?? []).length : 1);

function holdText(text: string): string {
  const end = text.trimEnd();
  const pair = /(?:^|\s)(\S+ \S+)$/.exec(end.slice(-LONGEST - 1))?.[1];
  if (!pair || pair.length > LONGEST) return text;
  const space = end.lastIndexOf(" ");
  return `${text.slice(0, space)}\u00a0${text.slice(space + 1)}`;
}

/**
 * The same text with a no-break space between its last two words, so it doesn't end on one word alone where Chromium's
 * `text-wrap: pretty` lets a long one. It reads the end of a string, or of a list of children that ends in one; a text that
 * ends in an element, one of a few words, and two words too long for a narrow box come back as they are.
 *
 * @claim "The same text with a no-break space between its last two words, so it doesn't end on one word alone where Chromium's `text-wrap: pretty` lets a long one." registry/ouro/components/ouro/text/text.test.tsx verify:testExists(registry/ouro/components/ouro/text/text.test.tsx::Text > does not leave a long last word alone at any phone width, in either engine)
 * @claim "It reads the end of a string, or of a list of children that ends in one; a text that ends in an element, one of a few words, and two words too long for a narrow box come back as they are." registry/ouro/lib/ouro/hold-last-words.test.ts verify:testExists(registry/ouro/lib/ouro/hold-last-words.test.ts::holdLastWords > leaves a few words, a long pair, a break of the writer's own and anything that does not end in words as they are)
 * @internal
 */
function holdLastWords(node: ReactNode): ReactNode {
  if (typeof node === "string") return wordsIn(node) < FEWEST ? node : holdText(node);
  if (!Array.isArray(node)) return node;
  const children = node as ReactNode[];
  const drawn = children.filter((child) => child != null && typeof child !== "boolean");
  const last = drawn.at(-1);
  if (typeof last !== "string" || drawn.reduce<number>((sum, child) => sum + wordsIn(child), 0) < FEWEST) return node;
  const at = children.lastIndexOf(last);
  return [...children.slice(0, at), holdText(last), ...children.slice(at + 1)];
}

/**
 * A part's props with the last two words of its children held together ({@link holdLastWords}). Props with no children stay
 * without the key, so what a `render` element holds is kept.
 * @claim "Props with no children stay without the key, so what a `render` element holds is kept." registry/ouro/lib/ouro/hold-last-words.test.ts verify:testExists(registry/ouro/lib/ouro/hold-last-words.test.ts::withLastWordsHeld > holds the children's last two words, and adds no children to props that have none)
 * @internal
 */
function withLastWordsHeld<P extends { children?: ReactNode }>(props: P): P {
  return "children" in props ? { ...props, children: holdLastWords(props.children) } : props;
}
