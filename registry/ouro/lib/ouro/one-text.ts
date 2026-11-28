import type { ReactNode } from "react";

export { oneText };

/**
 * Joins the words in a label's children into one text node. JSX like `Back to {title}` renders
 * adjacent text nodes, and NVDA can read a flex box's separate text nodes run together, though the
 * accessible name keeps the space. Children that include anything but words and numbers (an element, null, false) are left as they are, since `join` would write "false".
 *
 * @internal
 */
function oneText(children: ReactNode): ReactNode {
  return Array.isArray(children) && children.every((x) => typeof x == "string" || typeof x == "number")
    ? children.join("")
    : children;
}
