export { frameClass, handwritingClass, ideasBoardAx, matClass, onPaperClass, paperClass, paperSentClass, pinClass, quietClass, screenClass, sheetClass };

import { defineComponentAx } from "@/registry/ouro/ax/component";

// The agent side and class strings for the idea board, apart from the components so their files export only components
// (React Fast Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/** Quieter text, under the words it goes with. @internal */
const quietClass = "m-0 text-sm text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))] wrap-break-word";

/** The person's own words, by hand, in a font that comes with their device. @internal */
const handwritingClass =
  "[font-family:'Bradley_Hand',Noteworthy,'Chalkboard_SE','Comic_Sans_MS',cursive] text-[1.5rem] leading-[1.25] font-semibold wrap-break-word whitespace-pre-wrap";

/**
 * The paper an idea is written on. Paper is the same in light and dark, so it sets the colours of what is on it. The
 * sheet is drawn behind it, a little crooked, and only the sheet is, so the words, the buttons and the focus outline on
 * it stay sharp. Its `::before` is the sheet's edge and shadow, and `sheetClass` the sheet's fill, because axe can't read
 * the contrast of words over a filled `::before`. Everything shares one grid cell, so nothing here floats over the page.
 * The margin is room for the sheet's tilted corners, so a long idea doesn't make the page scroll sideways.
 *
 * @claim "Everything shares one grid cell, so nothing here floats over the page." registry/ouro/components/ouro/ideas-board/ideas-board-styles.ts verify:fileLine(registry/ouro/components/ouro/ideas-board/ideas-board-styles.ts, /\*:\[grid-area:1\/1\]/)
 * @internal
 */
const paperClass =
  "relative isolate mx-1.5 grid min-w-0 grid-cols-[minmax(0,1fr)] *:[grid-area:1/1] text-[#2c2c2c] " +
  "before:absolute before:inset-0 before:-z-10 before:box-border before:origin-top before:-rotate-[0.4deg] before:rounded-[3px] " +
  "before:border before:border-solid before:border-[#e6dfcd] before:shadow-(--shadow-lg) before:content-[''] " +
  "origin-top motion-safe:transition-[rotate,scale] motion-safe:duration-(--ouro-duration-slow) motion-safe:ease-(--ouro-ease-out) " +
  "[--foreground:#2c2c2c] [--primary:#2c2c2c] [--primary-foreground:#fffdf6] [--muted:#f1ecdf] [--muted-foreground:#706a60] " +
  "[--accent:#f1ecdf] [--accent-foreground:#2c2c2c] [--secondary:#f1ecdf] [--secondary-foreground:#2c2c2c] [--destructive:#a8201a] [--ring:#2c2c2c]";

/** What is on the paper, with a fill of its own inside the padding, under the words. @internal */
const onPaperClass = "min-w-0 bg-[#fffdf6] bg-clip-content px-4 pt-5.5 pb-4";

/** The sheet's fill, as crooked as its edge and just inside it, so its square corners stay under the edge's round ones. @internal */
const sheetClass = "-z-20 m-px origin-top -rotate-[0.4deg] bg-[#fffdf6]";

/** A paper just sent, which swings in from its pin. @internal */
const paperSentClass = "motion-safe:starting:-rotate-7 motion-safe:starting:scale-[1.06]";

/** The pin that holds a paper up. @internal */
const pinClass = "-mt-1 size-[13px] justify-self-center bg-[#c8001e] shadow-(--shadow-sm) forced-colors:bg-[CanvasText]";

/** The wooden frame around the words of a finished idea. @internal */
const frameClass = "box-border max-w-full border border-solid border-[#5f3b1f] bg-[#8a5a34] p-2.25 shadow-(--shadow-lg)";

/** The paper inside the frame. @internal */
const matClass = "m-0 bg-[#fffdf6] p-4 text-center text-[#2c2c2c]";

/**
 * The board's agent side, declared with Ouro AX's `defineComponentAx`: an agent reads the same ideas the person sees and
 * can do everything the person can. The ids are the ones `ideas.agent.run` takes, so an app binds its own command line,
 * server or browser tools to that.
 *
 * @example
 * ideasBoardAx.actions.map((action) => action.id); // ["send", "want", …]
 * @claim "can do everything the person can" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasBoard for an agent > marks each declared action on the control that does it)
 * @claim "The ids are the ones `ideas.agent.run` takes" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasBoard for an agent > declares the same actions the agent's door runs)
 */
const ideasBoardAx = defineComponentAx({
  component: "IdeasBoard",
  reads: [
    {
      id: "ideas",
      summary: "The person's own ideas and what came back on them, and other people's, without names.",
      fields: ["open", "beforeSend", "yours", "others", "news", "problem"],
      consent: "none",
    },
  ],
  actions: [
    { id: "send", summary: "Send an idea in the person's own words.", effect: "others", agent: true },
    { id: "want", summary: "Say the person wants somebody else's idea, or not any more.", effect: "others", agent: true },
    { id: "report", summary: "Hide somebody else's idea and tell whoever runs the board.", effect: "others", agent: true },
    { id: "yes", summary: "Answer yes to: is this what you meant?", effect: "others", agent: true },
    { id: "change-words", summary: "Replace the words of one of the person's ideas.", effect: "others", agent: true },
    { id: "take-down", summary: "Take down one of the person's ideas.", effect: "others", agent: true },
    { id: "take-all-back", summary: "Delete everything the person sent and wanted.", effect: "others", agent: true },
    { id: "show", summary: "Go to a finished idea, where it is in the app.", effect: "private", agent: true },
  ],
});

/** What the question's drawing rests on. @internal */
const screenClass = "flex h-115 max-h-[70svh] items-center-safe justify-center overflow-y-auto rounded-ouro-lg bg-muted p-3 wrap-anywhere *:min-w-0 *:text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]";
