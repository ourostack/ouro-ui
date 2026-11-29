import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const component = process.env.FILTER;
if (component !== "item" && component !== "card") throw new Error("Choose item or card");
const file = `registry/ouro/components/ouro/${component}/${component}.tsx`;
const original = readFileSync(file, "utf8");
const cssFile = "registry/ouro/theme/ouro-base.css";
const originalCss = readFileSync(cssFile, "utf8");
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
const cardMarkers = (text) => {
  text = replace(text, "  const linked = href !== undefined && Boolean(title);", '  const linked = href !== undefined && Boolean(title);\n  const linkedMarker = linked ? "" : undefined;');
  return replace(text, 'linked ? "" : undefined,', "linkedMarker,", 2);
};
const cardTints = (text) => replace(text, "  const tints = Boolean(backdrop) && linked;", "  const tints = linked && Boolean(backdrop);");
const cardInsets = (text) => {
  text = replace(text, 'const inset = { outline: { md: "px-6", sm: "px-4" }, plain: { md: "px-0", sm: "px-0" } } as const;', 'const inset = { md: "px-6", sm: "px-4" } as const;');
  text = replace(text, "  const pad = inset[variant][size];", '  const pad = variant === "outline" ? inset[size] : "px-0";');
  return replace(text, "rise ? inset.outline[size] : pad", "rise ? inset[size] : pad");
};
const cardBackdrop = (text) => {
  text = replace(text, 'const backdropCorner = { outline: { md: "rounded-[inherit]", sm: "rounded-[inherit]" }, plain: { md: "rounded-ouro-xl", sm: "rounded-ouro-lg" } } as const;', 'const backdropCorner = { md: "rounded-ouro-xl", sm: "rounded-ouro-lg" } as const;');
  return replace(text, "backdropCorner[variant][size]", 'variant === "outline" ? "rounded-[inherit]" : backdropCorner[size]');
};
const cardOverlay = (text) => replace(text,
  `const riseFocusRing =
  "after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:[corner-shape:inherit] " +
  "after:[outline:inherit] after:[outline-offset:inherit]";`,
  'const riseFocusRing = "ouro-outline-overlay";');
const cardAllLinks = (text) => {
  text = replace(text, `const riseFocusRing =
  "after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:[corner-shape:inherit] " +
  "after:[outline:inherit] after:[outline-offset:inherit]";`, "");
  text = replace(text,
    '  "motion-safe:has-[[data-card-link]:active]:scale-(--ouro-press-scale)";',
    `  "motion-safe:has-[[data-card-link]:active]:scale-(--ouro-press-scale) " +
  "after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:[corner-shape:inherit] " +
  "after:[outline:inherit] after:[outline-offset:inherit]";`);
  return replace(text, "        rise && riseFocusRing,\n", "");
};
const cardOriginalDescription = (text) => {
  text = replace(text, `  const descriptionText = description && (
    <Text data-slot="card-description" as="div" size="sm" tone="muted" className={rise ? "min-h-0 overflow-hidden" : undefined}>
      {description}
    </Text>
  );
`, "");
  return replace(text, `          {reveal ? (
            <div data-slot="card-reveal" id={descriptionId} data-card-reveal={rise ? "rise" : ""} className={rise ? riseClass : revealClass}>
              {descriptionText}
            </div>
          ) : descriptionText}`, `          {description &&
            (reveal ? (
              <div data-slot="card-reveal" id={descriptionId} data-card-reveal={rise ? "rise" : ""} className={rise ? riseClass : revealClass}>
                <Text data-slot="card-description" as="div" size="sm" tone="muted" className={rise ? "min-h-0 overflow-hidden" : undefined}>
                  {description}
                </Text>
              </div>
            ) : (
              <Text data-slot="card-description" as="div" size="sm" tone="muted">
                {description}
              </Text>
            ))}`);
};
const overlayCss = `@utility ouro-outline-overlay {
  &::after {
    content: "";
    pointer-events: none;
    position: absolute;
    inset: 0;
    z-index: 20;
    border-radius: inherit;
    corner-shape: inherit;
    outline: inherit;
    outline-offset: inherit;
  }
}

@utility press {`;

const variants = component === "item"
  ? [
      ["description", itemDescriptions],
      ["handlers", withHandlers],
      ["media", itemMedia],
      ["classes", itemClasses],
      ["interactive", itemInteractive],
      ["selected", itemSelected],
      ["description-handlers", (text) => withHandlers(itemDescriptions(text))],
      ["description-media-classes", (text) => itemClasses(itemMedia(itemDescriptions(text)))],
    ]
  : [
      ["original", cardOriginalDescription],
      ["original-insets", (text) => cardInsets(cardOriginalDescription(text))],
      ["original-all-links", (text) => cardAllLinks(cardOriginalDescription(text))],
      ["original-all-links-insets", (text) => cardInsets(cardAllLinks(cardOriginalDescription(text)))],
      ["original-all-links-both", (text) => cardBackdrop(cardInsets(cardAllLinks(cardOriginalDescription(text))))],
      ["original-all-links-handlers", (text) => withHandlers(cardAllLinks(cardOriginalDescription(text)))],
    ];
try {
  for (const [name, change] of variants) {
    writeFileSync(file, change(original));
    writeFileSync(cssFile, name.startsWith("overlay") ? replace(originalCss, "@utility press {", overlayCss) : originalCss);
    const result = spawnSync(process.execPath, ["scripts/pattern-size.mjs"], { encoding: "utf8" });
    if (result.error) throw result.error;
    const pattern = component === "item" ? "list-detail-page" : "dashboard-page";
    const line = result.stdout.split("\n").find((value) => value.includes(`${pattern} adds JavaScript`));
    if (!line || (result.status !== 0 && result.status !== 1)) throw new Error(`${name}: ${result.stderr}\n${result.stdout}`);
    console.log(`${name}: ${line}`);
  }
} finally {
  writeFileSync(file, original);
  writeFileSync(cssFile, originalCss);
}
