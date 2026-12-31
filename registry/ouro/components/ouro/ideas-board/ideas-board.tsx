"use client";

import { useEffect, useId, useRef, type HTMLAttributes, type JSX, type ReactNode, type Ref } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ChevronEnd, ColouringIn, Lightbulb, MineRow, OtherRow, Problem, Question, SpotCaption, TakeBack, Writer } from "@/registry/ouro/components/ouro/ideas-board/ideas-board-parts";
import { quietClass } from "@/registry/ouro/components/ouro/ideas-board/ideas-board-styles";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { SectionHeader } from "@/registry/ouro/components/ouro/section-header/section-header";
import { Spinner } from "@/registry/ouro/components/ouro/spinner/spinner";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { UnreadDot } from "@/registry/ouro/components/ouro/unread-dot/unread-dot";
import { AFTER_ACTION_MS, announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import type { Ideas } from "@/registry/ouro/lib/ouro/ideas";
import { ideasWords } from "@/registry/ouro/lib/ouro/ideas-page";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useIdeas } from "@/registry/ouro/lib/ouro/use-ideas";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

const appearanceHint =
  process.env.NODE_ENV !== "production"
    ? (token: string) => `remove "${token}"; the board takes its look from the theme`
    : // Stryker disable next-line StringLiteral: production only; the check never runs there.
      /* istanbul ignore next @preserve -- production only */ "";

/** Props for {@link IdeasRow}. */
export interface IdeasRowProps {
  /** The app's board, made with `createIdeas`. While it is undefined the row isn't there, and nothing is called. */
  ideas: Ideas | undefined;
  /** Goes to the page with the `IdeasBoard` on it. It doesn't run when the person's idea is finished: they go to the idea instead. */
  onOpen: () => void;
  /** Layout only: margins, width. Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;

  /** Not a prop. Going to the board is `onOpen`: `<IdeasRow onOpen={() => navigate("/ideas")} />`. */
  href?: { 'Use onOpen={() => navigate("/ideas")}': never };
  /** Not a prop. Going to the board is `onOpen`: `<IdeasRow onOpen={() => navigate("/ideas")} />`. */
  onClick?: { 'Use onOpen={() => navigate("/ideas")}': never };
}

/**
 * "Got an idea?", the row in an app's settings that opens its idea board. When there's news on something the person
 * sent or wanted, the row says it in a line, with a dot until they've seen it.
 *
 * Use `Item` instead for any other row that opens a page.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/ideas-board
 *
 * @example
 * <IdeasRow ideas={ideas} onOpen={() => navigate("/ideas")} />
 * @claim "with a dot until they've seen it" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasRow > says the news with a dot, until the board has been seen)
 * @claim "opens its idea board" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasRow > opens the board, asks first about an idea with a question, and goes to a finished one)
 */
export function IdeasRow({ ideas, ...rest }: IdeasRowProps): JSX.Element | null {
  return ideas ? <Row {...rest} ideas={ideas} /> : null;
}

function Row({ ideas, onOpen, href, onClick, className, ref }: IdeasRowProps & { ideas: Ideas }): JSX.Element {
  "use no memo";
  useIdeas(ideas);
  useAppearanceClassNameCheck("IdeasRow", className, appearanceHint);
  useDevWarnings(
    "IdeasRow",
    process.env.NODE_ENV !== "production"
      ? () => [
          href !== undefined && ["href is not a prop", '<IdeasRow onOpen={() => navigate("/ideas")} />'],
          onClick !== undefined && ["onClick is not a prop", '<IdeasRow onOpen={() => navigate("/ideas")} />'],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  useEffect(() => void ideas.refresh(), [ideas]);
  return (
    <Item
      ref={ref}
      className={className}
      media={<Lightbulb />}
      mediaSize="icon"
      title={ideasWords.title}
      description={ideas.news}
      actions={
        <span data-slot="ideas-board-row-end" className="pointer-events-none flex items-center gap-2">
          {ideas.hasUnseen && <UnreadDot label={ideasWords.isNew} />}
          <ChevronEnd />
        </span>
      }
      onSelect={() => {
        if (ideas.open()) onOpen();
      }}
    />
  );
}

/** The props IdeasBoard adds to the `<section>` attributes it passes through. */
export interface IdeasBoardOwnProps {
  /** The app's board, made with `createIdeas`. While it is undefined the board isn't there, and nothing is called. */
  ideas: Ideas | undefined;
  /** The title's heading level: the first when the board is the page, the second under a page title of the app's own. @default 1 */
  headingLevel?: 1 | 2 | (number & { "Use 1 when the board is the page, or 2 under the app's own title": never }) | undefined;
  /** Layout only: margins, width. Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;

  /** Not a prop. The board is a page: show it on one of its own. */
  open?: { "Show <IdeasBoard ideas={ideas} /> on a page of its own": never };
  /** Not a prop. Where an idea goes is the store's `send`: `createIdeas({ store: { send, … } })`. */
  onSend?: { "Use createIdeas({ store: { send } })": never };
}

/** Props for {@link IdeasBoard}: its own props and the `<section>` attributes it passes through. */
export type IdeasBoardProps = Omit<HTMLAttributes<HTMLElement>, keyof IdeasBoardOwnProps | "title" | "children"> & IdeasBoardOwnProps;

/**
 * An app's idea board: paper to write an idea on, what came back on the ones the person sent, and everybody else's
 * ideas, without names. The app says where ideas are kept with `createIdeas`; the board itself keeps nothing and calls
 * only that. Put it on a page of its own, with the app's way back above it.
 *
 * Use `Composer` instead for a message to somebody.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/ideas-board
 *
 * @example
 * const ideas = createIdeas({ app: "Weeknights", questions: ["what bugs you every single time?"], readBy: [], store });
 *
 * <IdeasBoard ideas={ideas} />
 * @claim "keeps nothing and calls only that" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasBoard > makes no request of its own and keeps nothing in the browser)
 */
export function IdeasBoard({ ideas, ...rest }: IdeasBoardProps): JSX.Element | null {
  return ideas ? <Board {...rest} ideas={ideas} /> : null;
}

function Board({ ideas, headingLevel: levelProp = 1, className, ref, open, onSend, ...rest }: IdeasBoardProps & { ideas: Ideas }): JSX.Element {
  "use no memo";
  const headingLevel = levelProp === 2 ? 2 : 1;
  useAppearanceClassNameCheck("IdeasBoard", className, appearanceHint);
  useDevWarnings(
    "IdeasBoard",
    process.env.NODE_ENV !== "production"
      ? () => [
          headingLevel !== levelProp && [`headingLevel={${String(levelProp)}} is not a level; use 1 or 2`, "<IdeasBoard ideas={ideas} headingLevel={2} />"],
          open !== undefined && ["open is not a prop, because the board is a page and never a popup", "<IdeasBoard ideas={ideas} />"],
          onSend !== undefined && ["onSend is not a prop", "createIdeas({ store: { send } })"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const snap = useIdeas(ideas);
  const { screen, justSent, opensAt } = snap;
  const root = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const reduced = useReducedMotion();

  useEffect(() => void ideas.refresh(), [ideas]);

  // The row named news further down, so that's where the board opens.
  useEffect(() => {
    if (opensAt === undefined) return;
    root.current!.querySelector(`[data-idea="${CSS.escape(opensAt)}"]`)?.scrollIntoView({ block: "center" });
    ideas.opened();
  }, [ideas, opensAt]);

  // Another screen takes the place of the one that held focus, so its start does, unless the person is elsewhere in the app.
  const shown = useRef(screen.at);
  useEffect(() => {
    if (shown.current === screen.at) return;
    shown.current = screen.at;
    const active = document.activeElement;
    if (active && active !== document.body && !root.current!.contains(active)) return;
    (screen.at === "rewording" ? root.current!.querySelector("textarea")! : title.current!).focus();
  }, [screen.at]);

  useEffect(() => {
    const sent = justSent && ideas.mine(justSent);
    if (!sent) return;
    announce(ideas.answer(sent) ?? ideasWords.sent, { delayMs: AFTER_ACTION_MS });
    // Nothing swings, so nothing says when it has settled.
    if (reduced) ideas.settled(sent.id);
  }, [ideas, justSent, reduced]);

  const subject = ideas.subject;
  return (
    <section data-slot="ideas-board" aria-labelledby={titleId} {...rest} ref={useMergedRef(ref, root)} data-ouro="ideas-board" className={cn("flex min-w-0 flex-col gap-7 text-foreground", className)}>
      <Heading data-slot="ideas-board-title" ref={title} id={titleId} level={headingLevel} size="xl" tabIndex={-1} className="outline-none">
        {screen.at === "board" ? ideasWords.title : ideasWords.yourIdea}
      </Heading>
      {screen.at === "question" && subject ? (
        <Question key={subject.id} ideas={ideas} snap={snap} idea={subject} />
      ) : screen.at === "rewording" ? (
        <Writer ideas={ideas} snap={snap} />
      ) : (
        <List ideas={ideas} level={headingLevel === 1 ? 2 : 3} />
      )}
    </section>
  );
}

function List({ ideas, level }: { ideas: Ideas; level: 2 | 3 }): JSX.Element {
  "use no memo";
  const snap = useIdeas(ideas);
  // Shutting never takes away what they've written.
  const hasPaper = ideas.hasPaper;
  const { waiting, arrived, isNew, building, ideas: others, isCut } = ideas.sections;
  // One offer to tell them, on the first idea there's still something to hear about.
  const offered = snap.canNotify ? waiting.find((idea) => idea.state !== "no")?.id : undefined;
  return (
    <>
      {!ideas.isOpen && <p data-slot="ideas-board-shut" className="m-0 text-base">{ideasWords.shut}</p>}
      {hasPaper && <Writer ideas={ideas} snap={snap} />}
      {/* A Send that didn't go says so by itself, and sending again loads the page too. */}
      {snap.didNotLoad && !snap.isSending && !snap.sendFailure ? (
        <div data-slot="ideas-board-did-not-load" className="flex flex-col items-start gap-2">
          <Problem says={ideasWords.didNotLoad} />
          <Button variant="soft" data-ouro-control="ideas-board" data-ouro-part="again" loading={snap.isLoading} onClick={() => void ideas.refresh()}>
            {ideasWords.tryAgain}
          </Button>
        </div>
      ) : (
        ideas.needsLoad && !snap.isSending && !snap.sendFailure && <Spinner label="Loading ideas" className="self-center" />
      )}
      <Section title={ideasWords.yours} level={level}>
        {waiting.map((idea) => <MineRow key={idea.id} ideas={ideas} snap={snap} idea={idea} offersNews={idea.id === offered} />)}
      </Section>
      <Section title={`New in ${ideas.options.app}`} level={level}>
        {[
          ...arrived.map((idea) => <MineRow key={idea.id} ideas={ideas} snap={snap} idea={idea} offersNews={false} />),
          ...isNew.map((idea) => <OtherRow key={idea.id} ideas={ideas} snap={snap} idea={idea} />),
        ]}
      </Section>
      <Section title={ideasWords.building} level={level}>
        {building.map((idea) => <OtherRow key={idea.id} ideas={ideas} snap={snap} idea={idea} />)}
      </Section>
      <Section title={ideasWords.ideas} level={level}>
        {others.map((idea) => <OtherRow key={idea.id} ideas={ideas} snap={snap} idea={idea} />)}
      </Section>
      {isCut && hasPaper && <p data-slot="ideas-board-find-rest" className={quietClass}>{ideasWords.findRest}</p>}
      {waiting.length + arrived.length > 0 && <TakeBack ideas={ideas} snap={snap} />}
    </>
  );
}

function Section({ title, level, children }: { title: string; level: 2 | 3; children: readonly JSX.Element[] }): JSX.Element | null {
  // Its last idea takes the whole section with it, and focus with that.
  const handoff = useFocusHandoff<HTMLDivElement>();
  if (children.length === 0) return null;
  return (
    <div data-slot="ideas-board-section" ref={handoff} className="flex min-w-0 flex-col gap-4">
      <SectionHeader title={title} level={level} divider={false} />
      <ul data-slot="ideas-board-list" role="list" className="m-0 flex list-none flex-col gap-5 p-0">
        {children}
      </ul>
    </div>
  );
}

/** Props for {@link IdeasSpot}. */
export interface IdeasSpotProps {
  /** The app's board, made with `createIdeas`. While it is undefined only the thing itself shows. */
  ideas: Ideas | undefined;
  /** The place's name, the one a finished idea's `spot` has. */
  spot: string;
  /** The finished thing. It stays the same element whoever is looking, and nothing covers it. */
  children: ReactNode;
  /** Layout only: margins, width. Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;

  /** Not a prop. The place's name is `spot`: `<IdeasSpot spot="recipe.timer">`. */
  name?: { 'Use <IdeasSpot spot="recipe.timer">': never };
}

/**
 * Goes around a finished idea, where it is in the app. When the person who asked for it is taken there, a pencil
 * drawing of it colours in and their own words hang under it in a frame, once. Everybody else gets one line under the
 * newest thing in the app, until they've met it.
 *
 * Use `Badge` instead for a lasting label on something new.
 *
 * @group Feedback
 * @see https://ui.ouroboros.bot/docs/ideas-board
 *
 * @example
 * <IdeasSpot ideas={ideas} spot="recipe.timer">
 *   <StepTimer minutes={2} />
 * </IdeasSpot>
 * @claim "their own words hang under it in a frame, once" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasSpot > frames the person's words under the thing once, and not after they leave)
 * @claim "one line under the newest thing in the app" registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx verify:testExists(registry/ouro/components/ouro/ideas-board/ideas-board.test.tsx::IdeasSpot > gives everybody else one line under the newest thing, until they've met it)
 */
export function IdeasSpot({ ideas, spot, children, name, className, ref }: IdeasSpotProps): JSX.Element {
  useAppearanceClassNameCheck("IdeasSpot", className, appearanceHint);
  useDevWarnings(
    "IdeasSpot",
    process.env.NODE_ENV !== "production"
      ? () => [name !== undefined && ["name is not a prop", '<IdeasSpot spot="recipe.timer">']]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  useEffect(() => {
    // The row and the board read the page too, and a place in the app needs it only to know what's new.
    if (ideas?.needsLoad && !ideas.getSnapshot().didNotLoad) void ideas.refresh();
  }, [ideas]);
  return (
    <div ref={ref} data-slot="ideas-board-spot" data-ouro="ideas-board" className={cn("flex min-w-0 flex-col items-center gap-3", className)}>
      <ColouringIn ideas={ideas} spot={spot}>{children}</ColouringIn>
      {ideas && <SpotCaption ideas={ideas} spot={spot} />}
    </div>
  );
}
