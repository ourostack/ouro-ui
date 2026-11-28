import { Children, type ReactNode } from "react";

export { oneText };

/**
 * Joins the words in a label's children into one text node. JSX like `Back to {title}` renders two
 * adjacent text nodes, and NVDA reads a flex box's separate text nodes with no space between them
 * ("Back torecipes"), though the accessible name keeps it. Only the top level of an array is
 * joined; a string or number beside an element stays beside it.
 *
 * @internal
 */
function oneText(children: ReactNode): ReactNode {
  if (!Array.isArray(children)) return children;
  const out: ReactNode[] = [];
  for (const child of Children.toArray(children)) {
    const last = out.length - 1;
    if ((typeof child === "string" || typeof child === "number") && typeof out[last] === "string") out[last] = `${out[last] as string}${child}`;
    else out.push(typeof child === "number" ? String(child) : child);
  }
  return out.length === 1 ? out[0] : out;
}
