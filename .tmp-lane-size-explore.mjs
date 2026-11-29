import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const component = process.env.FILTER;
if (component !== "item" && component !== "card") throw new Error("Choose item or card");
const file = `registry/ouro/components/ouro/${component}/${component}.tsx`;
const original = readFileSync(file, "utf8");
const groupFile = "registry/ouro/components/ouro/item/item-group.tsx";
const originalGroup = readFileSync(groupFile, "utf8");
const replace = (text, before, after, count = 1) => {
  const found = text.split(before).length - 1;
  if (found !== count) throw new Error(`Expected ${count} occurrences, found ${found}: ${before}`);
  return text.replaceAll(before, after);
};
const withHandlers = (text) => {
  text = replace(text, "const elements = ", `function followWith(handler: ((event: MouseEvent<HTMLElement>) => void) | undefined) {
  return (event: MouseEvent<HTMLElement>) => (handler?.(event), followStretchedLink(event));
}

const elements = `);
  for (const name of ["onClick", "onAuxClick"]) {
    text = replace(text,
      `(event: MouseEvent<HTMLElement>) => (rest.${name}?.(event), followStretchedLink(event))`,
      `followWith(rest.${name})`);
  }
  return text;
};
const itemDescriptions = (text) => {
  text = replace(text, '  const descriptionId = `${useId()}description`;', '  const descriptionId = `${useId()}description`;\n  const describedBy = description ? descriptionId : undefined;');
  return replace(text, "aria-describedby={description ? descriptionId : undefined}", "aria-describedby={describedBy}", 2);
};
const itemSelected = (text) => {
  text = replace(text, "choosable && selected", "selectedRow", 2);
  return replace(text, "  const choosable = pressable || (linked && selected !== undefined);", "  const choosable = pressable || (linked && selected !== undefined);\n  const selectedRow = choosable && selected;");
};
const itemMedia = (text) => replace(text,
  'description && !lifted && (mediaSize === "icon" || mediaSize === "sm" ? "self-start mt-0.75" : "self-start")',
  'description && !lifted && "self-start", description && !lifted && (mediaSize === "icon" || mediaSize === "sm") && "mt-0.75"');
const itemClasses = (text) => replace(text,
  'showChevron ? "flex flex-wrap items-center gap-2" : "flex flex-wrap items-center justify-end gap-2",',
  '"flex flex-wrap items-center", !showChevron && "justify-end", "gap-2",');
const itemInteractive = (text) => replace(text, "  const interactive = linked || pressable;", "  const interactive = linked || onSelect !== undefined;");
const itemTrailing = (text) => {
  text = replace(text, '  const hasTrailing = Boolean(actions) || showChevron;\n  const trailingColumn = hasTrailing ? "actions" : "none";', '  const trailingColumn = actions || showChevron ? "actions" : "none";');
  return replace(text, "if (stackBelow && hasTrailing)", 'if (stackBelow && trailingColumn === "actions")');
};
const itemColumns = (text) => replace(text,
  '    root: { actions: "grid-cols-[minmax(0,1fr)_auto]", none: "grid-cols-[minmax(0,1fr)]" },',
  '    root: columns.none,');
const itemRounded = (text) => {
  text = replace(text, "  const hasMedia = media ? \"media\" : \"none\";", '  const hasMedia = media ? "media" : "none";\n  const linkCorners = variant === "outline" ? "after:rounded-ouro-xl" : "after:rounded-ouro-lg";');
  text = replace(text, 'variant === "outline" ? "after:rounded-ouro-xl" : "after:rounded-ouro-lg", choosableControl', 'linkCorners, choosableControl');
  return replace(text, 'variant === "outline" ? "after:rounded-ouro-xl" : choosable && "after:rounded-ouro-lg", choosable && choosableControl', '(variant === "outline" || choosable) && linkCorners, choosable && choosableControl');
};
const itemMarkerInline = (text) => {
  text = replace(text, '  const linkedMarker = interactive ? "" : undefined;\n', "");
  return replace(text, "linkedMarker,", 'interactive ? "" : undefined,', 2);
};
const itemControlMarkers = (text) => {
  text = replace(text, "const buttonReset = ", 'const controlMarkers = { "data-item-link": "", "data-stretched-link": "" } as const;\nconst buttonReset = ');
  return replace(text, '            data-item-link=""\n            data-stretched-link=""', "            {...controlMarkers}", 2);
};
const itemControlProps = (text) => {
  text = replace(text, '  const descriptionId = `${useId()}description`;', '  const descriptionId = `${useId()}description`;\n  const controlProps = { "aria-describedby": description ? descriptionId : undefined, "data-item-link": "", "data-stretched-link": "" };');
  return replace(text, '            aria-describedby={description ? descriptionId : undefined}\n            data-item-link=""\n            data-stretched-link=""', "            {...controlProps}", 2);
};
const groupSelectors = (text) => {
  text = replace(text, "[&_[data-ouro=item]]:px-2 [&_[data-ouro=item]:not([data-linked])]:px-0", "[&_[data-ouro=item]]:px-0 [&_[data-ouro=item][data-linked]]:px-2");
  return replace(text, "[data-ouro=item][data-choosable]", "[data-ouro=item][data-linked][data-choosable]", 2);
};
const cardMarkers = (text) => {
  text = replace(text, "  const linked = href !== undefined && Boolean(title);", '  const linked = href !== undefined && Boolean(title);\n  const linkedMarker = linked ? "" : undefined;');
  return replace(text, 'linked ? "" : undefined,', "linkedMarker,", 2);
};
const cardTints = (text) => replace(text, "  const tints = Boolean(backdrop) && linked;", "  const tints = linked && Boolean(backdrop);");

const variants = component === "item"
  ? [
      ["control-markers", itemControlMarkers],
      ["control-props", itemControlProps],
      ["control-markers-columns", (text) => itemColumns(itemControlMarkers(text))],
      ["control-props-columns", (text) => itemColumns(itemControlProps(text))],
      ["control-props-all", (text) => itemRounded(itemTrailing(itemColumns(itemControlProps(text))))],
    ]
  : [
      ["markers", cardMarkers],
      ["handlers", withHandlers],
      ["tints", cardTints],
      ["markers-handlers", (text) => withHandlers(cardMarkers(text))],
      ["handlers-tints", (text) => cardTints(withHandlers(text))],
    ];
try {
  for (const [name, change] of variants) {
    writeFileSync(file, change(original));
    writeFileSync(groupFile, name.startsWith("group") ? groupSelectors(originalGroup) : originalGroup);
    const result = spawnSync(process.execPath, ["scripts/pattern-size.mjs"], { encoding: "utf8" });
    if (result.error) throw result.error;
    const pattern = component === "item" ? "list-detail-page" : "dashboard-page";
    const line = result.stdout.split("\n").find((value) => value.includes(`${pattern} adds JavaScript`));
    if (!line || (result.status !== 0 && result.status !== 1)) throw new Error(`${name}: ${result.stderr}\n${result.stdout}`);
    console.log(`${name}: ${line}`);
  }
} finally {
  writeFileSync(file, original);
  writeFileSync(groupFile, originalGroup);
}
