export { holdLastWords };

import type { ReactNode } from "react";

/**
 * The same text with a no-break space before a long last word, so it doesn't end on that word alone, which Chromium's
 * `text-wrap: pretty` allows. A short text, a short last word, a pair too long for a narrow box and a text with an element in
 * it come back as they are.
 *
 * @claim "The same text with a no-break space before a long last word, so it doesn't end on that word alone, which Chromium's `text-wrap: pretty` allows." registry/ouro/components/ouro/text/text.test.tsx verify:testExists(registry/ouro/components/ouro/text/text.test.tsx::Text > does not leave a long last word alone at any phone width, in either engine)
 * @claim "A short text, a short last word, a pair too long for a narrow box and a text with an element in it come back as they are." registry/ouro/lib/ouro/hold-last-words.test.ts verify:testExists(registry/ouro/lib/ouro/hold-last-words.test.ts::holdLastWords > leaves a short text, a short last word, a long pair, a break of the writer's own and an element as they are)
 * @internal
 */
function holdLastWords(node: ReactNode): ReactNode {
  // JSX makes a text with values in it ("Delete the folder {name}?") several children.
  const parts = [node].flat() as ReactNode[];
  // The two types with an r in their names are the two that are text: string and number. This ships with most components, so it is kept small.
  return parts.every((part) => /r/.test(typeof part)) ? parts.join("").replace(/(.{14}\s\S{1,12}) (?=\S{7,14}$)/, "$1\u00a0") : node;
}
