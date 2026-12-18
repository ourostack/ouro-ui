import { finding, visible, type ChromeFinding } from "./common.ts";

/** Words that name a kind of thing, never a particular one, when they are a title's whole text. */
const generic = /^(title|item|name|label|heading|header|untitled|conversation|chat|thread|message|document|file|page|card|panel|section|text)$/i;

const titles = "h1, h2, h3, h4, h5, h6, [role=heading], [data-slot$=-title], [data-ouro-part=title], [data-ouro=badge]";

export function genericTitle(): ChromeFinding[] {
  const findings: ChromeFinding[] = [];
  for (const element of document.querySelectorAll(titles)) {
    if (!visible(element)) continue;
    const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
    if (generic.test(text)) findings.push(finding(element, { words: text.split(" ").length, characters: text.length }));
  }
  return findings;
}
