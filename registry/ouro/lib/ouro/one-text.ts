import { type ReactNode } from "react";

export { oneText };

/**
 * Joins the words in a label's children into one text node. JSX like `Back to {title}` renders
 * adjacent text nodes, and NVDA can read a flex box's separate text nodes run together, though the
 * accessible name keeps the space. Only the top level of an array is
 * joined; a string or number beside an element stays beside it.
 *
 * @internal
 */
function oneText(children: ReactNode): ReactNode {
  return Array.isArray(children) && !children.some((x) => typeof x == "object") ? children.join("") : children;
}
