import type { ReactNode } from "react";

export function Table({
  label,
  header,
  rows,
  link,
  inline,
}: {
  label: string;
  header: string[];
  rows: string[][];
  link?: ((href: string) => string) | undefined;
  inline: (text: string, link?: (href: string) => string) => ReactNode[];
}) {
  // From 640px up, a table under hairlines that scrolls sideways on its own if it must (a tab
  // stop, so a keyboard can scroll it), with a soft shadow at an edge that has more (styles.css). On phones, one block per row between hairlines: the first
  // cell as its title, short cells as labeled lines, the last cell as a paragraph. Neither is boxed,
  // and the page never scrolls sideways.
  const last = header.length - 1;
  return (
    <>
    <dl aria-label={label} className="my-4 grid border-t border-border/70 sm:hidden">
      {rows.map((row, rowIndex) => (
        <div key={rowIndex} className="grid gap-1.5 border-b border-border/70 py-4">
          <dt className="text-sm font-medium text-foreground">{inline(row[0] ?? "", link)}</dt>
          {row.slice(1).map((cell, cellIndex) =>
            cell === "" ? null : cellIndex + 1 === last && last > 1 ? (
              <dd key={cellIndex} className="m-0 text-sm leading-6 text-muted-foreground">
                {inline(cell, link)}
              </dd>
            ) : (
              <dd key={cellIndex} className="m-0 text-sm leading-6 text-muted-foreground">
                <span className="text-foreground">{header[cellIndex + 1]}:</span> {inline(cell, link)}
              </dd>
            ),
          )}
        </div>
      ))}
    </dl>
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      data-test-harness="" className="docs-scroll-x -mx-1 my-4 hidden overflow-x-auto rounded-ouro-sm px-1 outline-ring focus-visible:outline-2 focus-visible:outline-offset-4 sm:block [&_code]:[overflow-wrap:normal]"
    >
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            {header.map((cell, index) => (
              <th key={index} scope="col" className="px-3 py-2.5 align-bottom font-medium text-foreground first:ps-0 last:pe-0">
                {inline(cell, link)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border/70 last:border-b-0">
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={
                    cellIndex === 0
                      ? "py-2.5 pe-3 ps-0 align-top whitespace-nowrap text-foreground"
                      : "px-3 py-2.5 align-top leading-6 text-muted-foreground last:pe-0"
                  }
                >
                  {inline(cell, link)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}
