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
const cardShareCorners = (text) =>
  replace(text, 'const backdropCorner = { md: "rounded-ouro-xl", sm: "rounded-ouro-lg" } as const;', "const backdropCorner = mediaPull.plain;");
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
const cardShared = (text) => cardShareCorners(cardBackdrop(cardInsets(cardAllLinks(cardOriginalDescription(text)))));
const cardFocusElement = (text) => {
  text = replace(text, `const riseFocusRing =
  "after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-[inherit] after:[corner-shape:inherit] " +
  "after:[outline:inherit] after:[outline-offset:inherit]";`, "");
  text = replace(text, "        rise && riseFocusRing,\n", "");
  return replace(text, `    backdrop && (
      <div`, `    rise && <span aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 rounded-[inherit] [corner-shape:inherit] [outline:inherit] [outline-offset:inherit]" />,
    backdrop && (
      <div`);
};
const cardBooleans = (text) => text
  .replaceAll("Boolean(media)", "!!media")
  .replaceAll("Boolean(backdrop)", "!!backdrop")
  .replaceAll("Boolean(description)", "!!description")
  .replaceAll("Boolean(title)", "!!title");
const cardFollowHandlers = (text) => withHandlers(text);
const cardZTwo = (text) => text.replaceAll("after:z-20", "after:z-2");
const cardCompact = (text) => cardShareCorners(cardBackdrop(cardInsets(text)));
const cardRevealOrder = (text) => replace(text,
  'const reveal = linked && (revealDescription === true || revealDescription === "rise") && Boolean(description);',
  'const reveal = linked && Boolean(description) && (revealDescription === true || revealDescription === "rise");');
const cardBackdropInset = (text) => {
  text = replace(text, 'const backdropStyle: CSSProperties = { inset: "-1px" };\nconst plainBackdropStyle: CSSProperties = { inset: 0 };', "");
  return replace(text, 'style={variant === "plain" ? plainBackdropStyle : backdropStyle}', 'style={{ inset: variant === "plain" ? 0 : "-1px" }}');
};
const cardOnLink = (text) => replace(text,
  'event.target instanceof Element && event.target.closest("[data-card-link]") !== null',
  'event.target instanceof Element && Boolean(event.target.closest("[data-card-link]"))');
const cardRiseOrder = (text) => replace(text,
  'const rise = reveal && revealDescription === "rise" && Boolean(media);',
  'const rise = reveal && Boolean(media) && revealDescription === "rise";');
const cardLinkedOrder = (text) => replace(text,
  'const linked = href !== undefined && Boolean(title);',
  'const linked = Boolean(title) && href !== undefined;');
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
      ["shared", cardShared],
      ["shared-tints", (text) => cardTints(cardShared(text))],
      ["shared-bools", (text) => cardBooleans(cardShared(text))],
      ["shared-z2", (text) => cardZTwo(cardShared(text))],
      ["shared-bools-z2", (text) => cardZTwo(cardBooleans(cardShared(text)))],
      ["shared-follow", (text) => cardFollowHandlers(cardShared(text))],
      ["shared-bools-follow", (text) => cardFollowHandlers(cardBooleans(cardShared(text)))],
      ["shared-order", (text) => cardShared(cardRevealOrder(text))],
      ["compact", cardCompact],
      ["compact-bools", (text) => cardBooleans(cardCompact(text))],
      ["compact-follow", (text) => cardFollowHandlers(cardCompact(text))],
      ["compact-bools-follow", (text) => cardFollowHandlers(cardBooleans(cardCompact(text)))],
      ["compact-z2", (text) => cardZTwo(cardCompact(text))],
      ["shared-tints-order", (text) => cardTints(cardShared(cardRevealOrder(text)))],
      ["shared-tints-inset", (text) => cardBackdropInset(cardTints(cardShared(text)))],
      ["shared-tints-onlink", (text) => cardOnLink(cardTints(cardShared(text)))],
      ["shared-tints-rise", (text) => cardRiseOrder(cardTints(cardShared(text)))],
      ["shared-tints-linked", (text) => cardLinkedOrder(cardTints(cardShared(text)))],
      ["shared-tints-order-inset", (text) => cardBackdropInset(cardTints(cardShared(cardRevealOrder(text))))],
      ["shared-tints-order-onlink", (text) => cardOnLink(cardTints(cardShared(cardRevealOrder(text))))],
      ["shared-tints-order-rise", (text) => cardRiseOrder(cardTints(cardShared(cardRevealOrder(text))))],
      ["compact-inset", (text) => cardBackdropInset(cardCompact(text))],
      ["compact-inset-tints", (text) => cardBackdropInset(cardTints(cardCompact(text)))],
      ["compact-inset-onlink", (text) => cardBackdropInset(cardOnLink(cardCompact(text)))],
      ["compact-inset-rise", (text) => cardBackdropInset(cardRiseOrder(cardCompact(text)))],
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
