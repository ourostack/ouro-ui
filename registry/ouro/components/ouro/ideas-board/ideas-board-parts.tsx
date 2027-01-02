"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent, type JSX, type KeyboardEvent, type ReactNode, type RefObject, type SVGProps } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { frameClass, handwritingClass, matClass, onPaperClass, paperClass, paperSentClass, pinClass, quietClass, screenClass, sheetClass } from "@/registry/ouro/components/ouro/ideas-board/ideas-board-styles";
import { TextArea } from "@/registry/ouro/components/ouro/text-field/text-area";
import { AFTER_ACTION_MS, announce } from "@/registry/ouro/lib/ouro/announce";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import { ideaPhoto } from "@/registry/ouro/lib/ouro/idea-photo";
import type { Ideas, IdeasSnapshot } from "@/registry/ouro/lib/ouro/ideas";
import { ideasWords, nameFor, statusFor, wantedCount, type IdeaMine, type IdeaOther } from "@/registry/ouro/lib/ouro/ideas-page";
import { whenInView } from "@/registry/ouro/lib/ouro/in-view";
import { NativeButton } from "@/registry/ouro/lib/ouro/native-button";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useKeyboardScrollable } from "@/registry/ouro/lib/ouro/use-keyboard-scrollable";
import { useIdeas } from "@/registry/ouro/lib/ouro/use-ideas";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

type IconProps = SVGProps<SVGSVGElement>;

function Icon({ children, ...rest }: IconProps): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}
const ArrowUp = (props: IconProps) => <Icon {...props}><path d="M12 19V5M5 12l7-7 7 7" /></Icon>;
const Check = (props: IconProps) => <Icon {...props}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>;
const ChevronDown = (props: IconProps) => <Icon {...props}><path d="m6 9 6 6 6-6" /></Icon>;

/**
 * The lightbulb on the row.
 *
 * @internal
 */
export function Lightbulb(props: IconProps): JSX.Element {
  return (
    <Icon {...props}>
      <path d="M9 18h6M10 21.5h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-1 1.2-1 2v1.5h-5v-1.5c0-.8-.4-1.5-1-2Z" />
    </Icon>
  );
}

/**
 * The row's chevron, which points the way the page reads.
 *
 * @internal
 */
export function ChevronEnd(): JSX.Element {
  return <Icon data-slot="ideas-board-chevron" className="size-ouro-4 shrink-0 text-muted-foreground rtl:-scale-x-100"><path d="m9 6 6 6-6 6" /></Icon>;
}

// A button that is off for a moment keeps focus: the board ignores the press itself.
// Stryker disable next-line StringLiteral: data-disabled is a presence marker; its text is never read.
const off = (isOff: boolean) => (isOff ? { "aria-disabled": true, "data-disabled": "" } : {});

// Paper looks the same in the dark, on purpose.
const isPaper = { "data-ouro-allow": "dark-miss", "data-ouro-allow-why": "paper is the same in light and dark, and sets the colours of what is on it" };

/** Tells the board the news on an idea has been seen, once what says it has been on the screen. */
function useSeen(place: RefObject<HTMLElement | null>, ideas: Ideas, news: string | undefined): void {
  useEffect(() => {
    if (news === undefined) return;
    return whenInView(place.current!, () => ideas.saw([news]));
  }, [place, ideas, news]);
}

const takeFocus = (element: HTMLElement | null): void => element?.focus();

// The board object stays the same as what it says changes, so a part that asks it as it draws opts out of React Compiler
// with "use no memo": the compiler would keep the first answer.
interface PartProps {
  ideas: Ideas;
  snap: IdeasSnapshot;
}

/**
 * What went wrong, in words, said aloud once when it appears.
 *
 * @internal
 */
export function Problem({ says }: { says: string | undefined }): JSX.Element | null {
  useEffect(() => (says ? announce(says, { delayMs: AFTER_ACTION_MS }) : undefined), [says]);
  return says ? <p data-slot="ideas-board-problem" className="m-0 text-sm text-destructive wrap-break-word">{says}</p> : null;
}

/**
 * A drawing. While it loads, and if it can't, its words stand in for it. `isSaid` is for one whose words are already
 * beside it. `onShown` runs once the drawing, or its words, can be seen.
 *
 * @internal
 */
export function Drawing({ ideas, name, says, isSaid = false, onShown, className }: { ideas: Ideas; name: string; says: string; isSaid?: boolean; onShown?: () => void; className?: string }): JSX.Element | null {
  const [address, setAddress] = useState<string | null>();
  const [isAgain, setIsAgain] = useState(false);
  useEffect(() => {
    let isHere = true;
    const show = (found: string | null) => {
      if (isHere) setAddress(found || null);
    };
    ideas.picture(name).then(show, () => show(null));
    return () => {
      isHere = false;
    };
  }, [ideas, name, isAgain]);
  useEffect(() => {
    if (address === null) onShown?.();
  });
  if (address === null) return isSaid ? null : <p data-slot="ideas-board-drawing-words" className={quietClass}>{says}</p>;
  if (address === undefined) return <div data-slot="ideas-board-drawing-space" {...(isSaid ? {} : { role: "img", "aria-label": says })} className="h-20" />;
  return (
    <img
      data-slot="ideas-board-drawing"
      src={address}
      alt={isSaid ? "" : says}
      className={cn("block max-w-full object-contain", className)}
      onLoad={onShown}
      onError={() => {
        // Its address may have run out, so it's asked for once more.
        ideas.forgetPicture(name);
        setAddress(isAgain ? null : undefined);
        setIsAgain(true);
      }}
    />
  );
}

/**
 * The paper, on its pin.
 *
 * @internal
 */
export function Paper({ isSent = false, onSettled, className, children }: { isSent?: boolean; onSettled?: () => void; className?: string; children: ReactNode }): JSX.Element {
  return (
    <div
      data-slot="ideas-board-paper"
      {...isPaper}
      className={cn(paperClass, isSent && paperSentClass, className)}
      onTransitionEnd={(event) => {
        // The buttons on the paper have transitions of their own.
        if (event.target === event.currentTarget) onSettled?.();
      }}
    >
      <span data-slot="ideas-board-sheet" aria-hidden="true" className={sheetClass} data-ouro-allow="clearance" data-ouro-allow-why="this is the sheet everything on the paper lies on, focus outlines too" />
      <div data-slot="ideas-board-on-paper" className={onPaperClass}>{children}</div>
      <span data-slot="ideas-board-pin" aria-hidden="true" className={pinClass} style={{ borderRadius: "50%" }} />
    </div>
  );
}

/** The app's questions for the empty paper, one after another, until the person starts. */
function useQuestion(questions: readonly string[], isStill: boolean): string | undefined {
  const [at, setAt] = useState(0);
  const count = questions.length;
  useEffect(() => {
    if (isStill) return;
    if (count < 2) return;
    const timer = setInterval(() => setAt((now) => now + 1), 4500);
    return () => clearInterval(timer);
  }, [isStill, count]);
  return questions[at % count];
}

// While sending is shut an empty paper goes, with any focus it still holds. That stays on the board, on its title when nothing
// else there takes it.
function inTheBoard(paper: HTMLElement): { within: HTMLElement; fallback: HTMLElement } {
  const board = paper.parentElement!;
  return { within: board, fallback: board.querySelector<HTMLElement>("h1, h2")! };
}

/**
 * The paper the person writes on, with Send.
 *
 * @internal
 */
export function Writer({ ideas, snap }: PartProps): JSX.Element {
  "use no memo";
  const { draft, photo, isSending, isAddingPicture, pictureFailed, screen } = snap;
  const isRewording = screen.at === "rewording";
  const [isWriting, setIsWriting] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const handoff = useFocusHandoff<HTMLDivElement>(inTheBoard);
  const beforeSendId = useId();
  const reduced = useReducedMotion();
  const question = useQuestion(ideas.options.questions, draft !== "" || isWriting || reduced);

  function addPicture({ currentTarget }: ChangeEvent<HTMLInputElement>): void {
    const picked = currentTarget.files![0];
    // Emptied, so picking the same file again is a change.
    currentTarget.value = "";
    if (picked) void ideas.addPhoto(ideaPhoto(picked));
  }

  // The person is on the paper from when they come to it until they press or type somewhere else. Focus alone can't say
  // so: it's nowhere for a moment on its way from the words to a button here. A press elsewhere is heard once it's over,
  // so nothing moves from under it.
  const paper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Kept, because the page that takes the board's place can take focus while this still listens.
    const own = paper.current!;
    const isHere = (target: EventTarget | null) => own.contains(target as Node | null);
    const here = ({ target }: Event) => {
      if (isHere(target)) ideas.takePaper();
    };
    const elsewhere = ({ target }: Event) => {
      if (!isHere(target)) ideas.leavePaper();
    };
    const heard = new AbortController();
    const { signal } = heard;
    // Heard on the way down, before a button here does what it does.
    for (const type of ["focusin", "pointerdown", "click", "input"]) document.addEventListener(type, here, { capture: true, signal });
    for (const type of ["click", "keyup"]) document.addEventListener(type, elsewhere, { signal });
    if (isHere(document.activeElement)) ideas.takePaper();
    else ideas.leavePaper();
    return () => heard.abort();
  }, [ideas]);
  useEffect(() => {
    if (!ideas.isOnPaper) ideas.leavePaper();
  });

  function sendByKey(event: KeyboardEvent): void {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    void ideas.send();
  }

  return (
    <div data-slot="ideas-board-writer" ref={useMergedRef(handoff, paper)} className="flex flex-col gap-4">
      <Paper>
        {/* A square focus outline stays outside the unpadded writing area. */}
        <div
          data-slot="ideas-board-writing"
          className={cn(
            handwritingClass,
            "grid grid-cols-[minmax(0,1fr)] items-start *:[grid-area:1/1] [&_textarea]:[font-family:inherit] [&_textarea]:text-[1.5rem] [&_textarea]:leading-[1.25] [&_textarea]:font-semibold [&_textarea]:placeholder:font-normal [&_textarea]:caret-[#c8001e] forced-colors:[&_textarea]:outline forced-colors:[&_textarea]:outline-solid forced-colors:[&_textarea]:outline-[CanvasText]",
            isWriting && "[&_textarea]:rounded-none",
          )}
        >
          {/* Room for the longest question, so the paper stays as tall while they change and once the person writes. */}
          {ideas.options.questions.map((asks) => (
            <span key={asks} data-slot="ideas-board-question-room" aria-hidden className="invisible text-[1.5rem] leading-[1.25] wrap-break-word">{asks}</span>
          ))}
          <TextArea
            label={ideasWords.yourIdea}
            hideLabel
            variant="plain"
            size="lg"
            rows={2}
            maxRows={8}
            autoGrow
            placeholder={question}
            value={draft}
            onValueChange={(words) => ideas.setDraft(words)}
            readOnly={isSending}
            onKeyDown={sendByKey}
            onFocus={() => setIsWriting(true)}
            onBlur={() => setIsWriting(false)}
          />
        </div>
        {photo && !isRewording && <p data-slot="ideas-board-picture-added" className="m-0 mt-3 text-sm text-[#706a60]">{ideasWords.pictureAdded}</p>}
        <div data-slot="ideas-board-writer-actions" className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {!isRewording && (
            <>
              <Button
                variant="plain"
                data-ouro-control="ideas-board"
                data-ouro-part="picture"
                loading={isAddingPicture}
                {...off(isSending)}
                onClick={() => {
                  if (isSending) return;
                  if (photo) ideas.setPhoto(undefined);
                  else file.current!.click();
                }}
                className="-ms-(--ouro-button-px) me-auto"
              >
                {photo ? ideasWords.removePicture : ideasWords.addPicture}
              </Button>
              <input
                ref={file}
                data-ouro-control="ideas-board"
                data-ouro-part="input"
                type="file"
                accept="image/*"
                aria-label={ideasWords.addPicture}
                tabIndex={-1}
                hidden
                onChange={addPicture}
              />
            </>
          )}
          <Button
            data-ouro-control="ideas-board"
            data-ouro-part="send"
            data-ax-action="send"
            startIcon={ArrowUp}
            loading={isSending}
            loadingLabel={ideasWords.sending}
            aria-describedby={isRewording || draft.trim() !== "" ? beforeSendId : undefined}
            {...off(!ideas.canSend)}
            style={ideas.canSend || isSending ? undefined : { opacity: "var(--ouro-action-disabled-opacity, 0.5)" }}
            onClick={() => void ideas.send()}
          >
            {ideasWords.send}
          </Button>
        </div>
      </Paper>
      {pictureFailed && <Problem says={ideasWords.pictureFailed} />}
      <Problem says={ideas.problem("send")} />
      {isRewording ? (
        <>
          <p data-slot="ideas-board-before-send" id={beforeSendId} className={quietClass}>{ideasWords.replaces}</p>
          <Button variant="plain" data-ouro-control="ideas-board" data-ouro-part="leave-it" {...off(isSending)} onClick={() => ideas.backToBoard()} className="self-start">
            {ideasWords.leaveIt}
          </Button>
        </>
      ) : (
        draft.trim() !== "" && <p data-slot="ideas-board-before-send" id={beforeSendId} className={quietClass}>{ideas.beforeSend}</p>
      )}
    </div>
  );
}

/**
 * One of the person's own ideas, and what came back on it.
 *
 * @internal
 */
export function MineRow({ ideas, snap, idea, offersNews }: PartProps & { idea: IdeaMine; offersNews?: boolean }): JSX.Element {
  "use no memo";
  const handoff = useFocusHandoff<HTMLLIElement>();
  const row = useRef<HTMLLIElement>(null);
  // A question's news is the question itself, which this row only leads to.
  useSeen(row, ideas, idea.unseen && idea.state !== "asked" ? idea.id : undefined);
  const drawing = ideas.drawing(idea);
  const line = ideas.line(idea);
  const answer = ideas.answer(idea);
  const isOff = off(snap.busy.has(idea.id) || snap.isTakingBack);
  // The question's drawing is fetched while its button is here, so it's there when the question opens.
  const ahead = idea.state === "asked" ? drawing?.screen : undefined;
  useEffect(() => {
    if (ahead === undefined) return;
    ideas.picture(ahead).then(
      (address) => {
        if (address) new Image().src = address;
      },
      () => {},
    );
  }, [ideas, ahead]);
  return (
    <li data-slot="ideas-board-mine" ref={useMergedRef(handoff, row)} data-idea={idea.id} className="flex min-w-0 flex-col gap-2">
      <Paper isSent={snap.justSent === idea.id} onSettled={() => ideas.settled(idea.id)} className="mb-2">
        <p data-slot="ideas-board-words" className={cn(handwritingClass, "m-0")}>{idea.words}</p>
        {drawing?.alone && <Drawing ideas={ideas} name={drawing.alone} says={drawing.says} className="mt-3 max-h-35" />}
      </Paper>
      {line && <p data-slot="ideas-board-line" className={quietClass}>{line}</p>}
      {answer && <p data-slot="ideas-board-answer" className="m-0 text-base wrap-break-word">{answer}</p>}
      <div data-slot="ideas-board-mine-actions" className="flex flex-wrap items-center gap-2 empty:hidden">
        {idea.state === "asked" && (
          <Button size="sm" data-ouro-control="ideas-board" data-ouro-part="ask" aria-label={nameFor(ideasWords.meant, idea)} {...isOff} onClick={() => ideas.ask(idea.id)}>
            {ideasWords.meant}
          </Button>
        )}
        <ShowMe ideas={ideas} idea={idea} />
        {idea.state !== "in" && (
          <>
            {idea.canChange && (
              <Button
                size="sm"
                variant="plain"
                data-ouro-control="ideas-board"
                data-ouro-part="change-words"
                data-ax-action="change-words"
                aria-label={nameFor(ideasWords.changeWords, idea)}
                {...isOff}
                onClick={() => ideas.changeWords(idea.id)}
              >
                {ideasWords.changeWords}
              </Button>
            )}
            <Button
              size="sm"
              variant="plain"
              data-ouro-control="ideas-board"
              data-ouro-part="take-down"
              data-ax-action="take-down"
              aria-label={nameFor(ideasWords.takeDown, idea)}
              {...isOff}
              onClick={() => void ideas.takeDown(idea.id)}
            >
              {ideasWords.takeDown}
            </Button>
            {offersNews && (
              <Button size="sm" variant="plain" data-ouro-control="ideas-board" data-ouro-part="tell-me" onClick={() => void ideas.askToNotify()}>
                {ideasWords.tellMe}
              </Button>
            )}
          </>
        )}
      </div>
      <Problem says={ideas.problem(idea)} />
    </li>
  );
}

function ShowMe({ ideas, idea }: { ideas: Ideas; idea: IdeaMine | IdeaOther }): JSX.Element | null {
  "use no memo";
  if (!ideas.spot(idea.id)) return null;
  return (
    <Button
      size="sm"
      variant={"state" in idea ? undefined : "soft"}
      data-ouro-control="ideas-board"
      data-ouro-part="show"
      data-ax-action="show"
      aria-label={nameFor(ideasWords.showMe, idea)}
      onClick={() => ideas.show(idea.id)}
    >
      {ideasWords.showMe}
    </Button>
  );
}

/**
 * Somebody else's idea, and the button that says you want it too.
 *
 * @internal
 */
export function OtherRow({ ideas, snap, idea }: PartProps & { idea: IdeaOther }): JSX.Element {
  "use no memo";
  const handoff = useFocusHandoff<HTMLLIElement>();
  const row = useRef<HTMLLIElement>(null);
  useSeen(row, ideas, idea.unseen ? idea.id : undefined);
  const [isOpen, setIsOpen] = useState(false);
  const noteId = useId();
  const drawing = ideas.drawing(idea);
  const line = ideas.line(idea);
  // A no's reason is always on the row, and so isn't also behind it.
  const note = idea.place === "no" ? undefined : idea.answer;
  const status = statusFor(idea);
  const isOff = off(snap.busy.has(idea.id) || snap.isTakingBack);
  const canWant = idea.place === "idea" || idea.place === "building";
  // Its sender took it back and there's no line, so the drawing's words are the idea, or there are none left.
  const isOnlyDrawing = !idea.words && !line;
  const says = (
    <>
      {idea.words && <span data-slot="ideas-board-other-words" className="text-base">{idea.words}</span>}
      {line && <span data-slot="ideas-board-other-line" className={quietClass}>{line}</span>}
      {isOnlyDrawing && <span data-slot="ideas-board-other-words" className="text-base">{idea.drawing?.says || ideasWords.anIdea}</span>}
    </>
  );

  function want(): void {
    void ideas.want(idea.id, !idea.wanted).then(() => {
      const [count] = ideas.problem(idea) ? [] : ideas.others.filter(({ id }) => id === idea.id).map(wantedCount);
      if (count) announce(count, { delayMs: AFTER_ACTION_MS });
    });
  }

  return (
    <li data-slot="ideas-board-other" ref={useMergedRef(handoff, row)} data-idea={idea.id} className="flex min-w-0 flex-col items-start gap-2">
      <div data-slot="ideas-board-other-head" className={cn("flex w-full min-w-0 gap-2", idea.place === "building" ? "flex-col items-start" : "items-start justify-between")}>
        {note || idea.canReport ? (
          <NativeButton
            data-slot="ideas-board-more"
            data-ouro-control="ideas-board"
            data-ouro-part="more"
            aria-expanded={isOpen}
            aria-controls={noteId}
            onClick={() => setIsOpen(!isOpen)}
            className="m-0 flex min-h-ouro-8 min-w-0 cursor-pointer items-start gap-2 rounded-ouro-md border-0 border-solid bg-transparent p-0 py-1 text-start text-foreground font-[inherit] outline-ring forced-colors:border forced-colors:px-2 outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid pointer-coarse:min-h-ouro-11"
          >
            <span data-slot="ideas-board-says" className="flex min-w-0 flex-col gap-0.5 wrap-break-word">{says}</span>
            <ChevronDown data-slot="ideas-board-more-icon" className={cn("mt-1 size-ouro-4 shrink-0 text-muted-foreground", isOpen && "rotate-180")} />
          </NativeButton>
        ) : (
          <div data-slot="ideas-board-says" className="flex min-w-0 flex-col gap-0.5 py-1 wrap-break-word">{says}</div>
        )}
        {canWant && (
          <Button
            size="sm"
            variant={idea.wanted ? undefined : "soft"}
            startIcon={idea.wanted ? Check : undefined}
            data-ouro-control="ideas-board"
            data-ouro-part="want"
            data-ax-action="want"
            aria-pressed={idea.wanted}
            aria-label={nameFor(idea.place === "building" ? ideasWords.wantBuilding : ideasWords.want, idea)}
            {...isOff}
            onClick={want}
            className="shrink-0"
          >
            {idea.place === "building" ? ideasWords.wantBuilding : ideasWords.want}
          </Button>
        )}
      </div>
      <div data-slot="ideas-board-behind" id={noteId} hidden={!isOpen} className={isOpen ? "flex flex-col items-start gap-2" : undefined}>
        {note && <p data-slot="ideas-board-note" className={quietClass}>{note}</p>}
        {idea.canReport && (
          <Button
            size="sm"
            variant="plain"
            data-ouro-control="ideas-board"
            data-ouro-part="report"
            data-ax-action="report"
            aria-label={nameFor(ideasWords.report, idea)}
            {...isOff}
            onClick={() => void ideas.report(idea.id)}
          >
            {ideasWords.report}
          </Button>
        )}
      </div>
      {drawing?.alone && (
        <div data-slot="ideas-board-drawing-paper" {...isPaper} className="box-border max-w-full bg-[#fffdf6] p-2.5 text-[#2c2c2c]">
          <Drawing ideas={ideas} name={drawing.alone} says={drawing.says} isSaid={isOnlyDrawing} className="max-h-27.5" />
        </div>
      )}
      {status && <p data-slot="ideas-board-status" className={quietClass}>{status}</p>}
      <ShowMe ideas={ideas} idea={idea} />
      <Problem says={ideas.problem(idea)} />
    </li>
  );
}

/**
 * "Is this what you meant?" for one idea, on its own.
 *
 * @internal
 */
export function Question({ ideas, snap, idea }: PartProps & { idea: IdeaMine }): JSX.Element {
  "use no memo";
  const drawing = ideas.drawing(idea);
  const line = ideas.line(idea);
  const isOff = off(snap.busy.has(idea.id));
  const scroll = useKeyboardScrollable<HTMLDivElement>(true);
  // The question is asked with its drawing, so it hasn't been seen until that has.
  const [isShown, setIsShown] = useState(!drawing);
  const asked = useRef<HTMLDivElement>(null);
  const screen = useMergedRef(scroll, asked);
  useSeen(asked, ideas, isShown && idea.unseen ? idea.id : undefined);
  return (
    <div ref={drawing ? undefined : asked} data-slot="ideas-board-question" className="flex flex-col gap-5">
      <p data-slot="ideas-board-question-title" className="m-0 text-lg font-semibold wrap-break-word">{ideasWords.question}</p>
      <Paper>
        <p data-slot="ideas-board-words" className={cn(handwritingClass, "m-0")}>{idea.words}</p>
      </Paper>
      {drawing && (
        // As tall before the drawing is here as after, so the answers under it never move.
        <div ref={screen} data-slot="ideas-board-screen" className={screenClass}>
          <Drawing ideas={ideas} name={drawing.screen} says={drawing.says} onShown={() => setIsShown(true)} className="max-h-full min-w-0 rounded-ouro-md" />
        </div>
      )}
      {line && <p data-slot="ideas-board-question-line" className="m-0 text-base wrap-break-word">{line}</p>}
      <div data-slot="ideas-board-question-actions" className="flex flex-col gap-2">
        <Button size="lg" fullWidth data-ouro-control="ideas-board" data-ouro-part="yes" data-ax-action="yes" {...isOff} onClick={() => void ideas.yes(idea.id)}>
          {ideasWords.yes}
        </Button>
        {idea.canChange && (
          <Button size="lg" fullWidth variant="soft" data-ouro-control="ideas-board" data-ouro-part="change-words" data-ax-action="change-words" {...isOff} onClick={() => ideas.changeWords(idea.id)}>
            {ideasWords.changeWords}
          </Button>
        )}
        <Button size="lg" fullWidth variant="plain" data-ouro-control="ideas-board" data-ouro-part="see-others" onClick={() => ideas.backToBoard()}>
          {ideas.others.length > 0 ? ideasWords.seeOthers : ideasWords.notNow}
        </Button>
      </div>
      <Problem says={ideas.problem(idea)} />
    </div>
  );
}

/**
 * "Take back my ideas", which says what it does before it does it.
 *
 * @internal
 */
export function TakeBack({ ideas, snap }: PartProps): JSX.Element {
  "use no memo";
  const [isAsking, setIsAsking] = useState(false);
  const handoff = useFocusHandoff<HTMLDivElement>();
  const saysId = useId();
  const isOff = off(snap.isTakingBack);
  if (!isAsking)
    return (
      <Button size="sm" variant="plain" data-ouro-control="ideas-board" data-ouro-part="take-back" onClick={() => setIsAsking(true)} className="self-start">
        {ideasWords.takeBack}
      </Button>
    );
  return (
    <div data-slot="ideas-board-take-back" ref={handoff} role="group" aria-label={ideasWords.takeBack} aria-describedby={saysId} className="flex flex-col items-start gap-2">
      <p data-slot="ideas-board-take-back-says" id={saysId} className="m-0 text-base">{ideasWords.takeBackSays}</p>
      <div data-slot="ideas-board-take-back-actions" className="flex flex-wrap gap-2">
        <Button
          size="sm"
          tone="destructive"
          data-ouro-control="ideas-board"
          data-ouro-part="take-back-yes"
          data-ax-action="take-all-back"
          {...isOff}
          onClick={() => void ideas.takeAllBack()}
        >
          {ideasWords.takeBackYes}
        </Button>
        {/* Focus lands on the button that changes nothing, so a second press never deletes. */}
        <Button ref={takeFocus} size="sm" variant="plain" data-ouro-control="ideas-board" data-ouro-part="take-back-no" {...isOff} onClick={() => snap.isTakingBack || setIsAsking(false)}>
          {ideasWords.takeBackNo}
        </Button>
      </div>
      <Problem says={ideas.problem("takeAllBack")} />
    </div>
  );
}

/** Runs `arrive` once `key` is set and `leave` once it goes, which React's second run in development doesn't count as. */
function usePresence(key: string | undefined, arrive: () => void, leave: () => void): void {
  const isHere = useRef<boolean>(undefined);
  const latest = useRef<{ arrive: () => void; leave: () => void }>(undefined);
  useEffect(() => {
    latest.current = { arrive, leave };
  });
  useEffect(() => {
    if (key === undefined) return;
    const { arrive: arriving, leave: leaving } = latest.current!;
    isHere.current = true;
    arriving();
    return () => {
      isHere.current = false;
      queueMicrotask(() => {
        if (!isHere.current) leaving();
      });
    };
  }, [key]);
}

/**
 * What goes under a finished thing: the person's words in a frame, or one line about something new in the app.
 *
 * @internal
 */
export function SpotCaption({ ideas, spot }: { ideas: Ideas; spot: string }): JSX.Element | null {
  "use no memo";
  const { landing } = useIdeas(ideas);
  const here = landing?.spot === spot ? landing : undefined;
  const made = here ? undefined : ideas.newAt(spot);
  usePresence(here?.id, () => {}, () => ideas.left(spot));
  usePresence(made?.id, () => ideas.met(made!), () => ideas.leftNew(made!));
  if (here)
    return (
      <div data-slot="ideas-board-frame" className="flex max-w-full flex-col items-center gap-2.5 ouro-arrive">
        {here.words && ideas.has("frame") && (
          <div data-slot="ideas-board-wood" {...isPaper} className={frameClass}>
            <p data-slot="ideas-board-mat" className={cn(handwritingClass, matClass)}>{here.words}</p>
          </div>
        )}
        <p data-slot="ideas-board-caption" className="m-0 text-base font-semibold">{here.isYours ? ideasWords.yourIdea : ideasWords.wantedIn}</p>
      </div>
    );
  return made ? <p data-slot="ideas-board-new" className={quietClass}>{`${ideasWords.isNew}: ${made.name}`}</p> : null;
}

/**
 * The finished thing, which the pencil drawing of it colours in when its person arrives.
 *
 * @internal
 */
export function ColouringIn({ ideas, spot, children }: { ideas: Ideas | undefined; spot: string; children: ReactNode }): JSX.Element {
  const [pencil, setPencil] = useState<{ address: string; isIn: boolean }>();
  const reduced = useReducedMotion();
  const landing = useIdeas(ideas)?.landing;
  const alone = landing?.spot === spot ? landing.drawing?.alone : undefined;
  useEffect(() => {
    if (!ideas || !alone || reduced) return;
    let isHere = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const image = new Image();
      // Only once there's a drawing to look at, so a slow or missing one never hides the thing.
      const load = async () => {
        image.src = await ideas.picture(alone);
        await image.decode();
      };
      await load().catch(() => {
        // Its address may have run out, so it's asked for once more.
        ideas.forgetPicture(alone);
        return load();
      });
      if (!isHere) return;
      setPencil({ address: image.src, isIn: false });
      timer = setTimeout(() => setPencil({ address: image.src, isIn: true }), 900);
    })().catch(() => {});
    return () => {
      isHere = false;
      clearTimeout(timer);
      setPencil(undefined);
    };
  }, [ideas, alone, reduced]);
  const isPencil = pencil?.isIn === false;
  return (
    <div data-slot="ideas-board-place" className="relative max-w-full">
      <div data-slot="ideas-board-thing" className={cn(pencil && "transition-opacity duration-900 ease-(--ouro-ease-in-out)", isPencil && "opacity-0 duration-0")}>{children}</div>
      {pencil && (
        <img
          data-slot="ideas-board-pencil"
          src={pencil.address}
          alt=""
          className={cn("pointer-events-none absolute inset-0 size-full object-contain transition-opacity duration-900 ease-(--ouro-ease-in-out)", !isPencil && "opacity-0")}
        />
      )}
    </div>
  );
}
