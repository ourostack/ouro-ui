import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Menu as BaseUiMenu } from "@base-ui/react/menu";
import { createPortal, flushSync } from "react-dom";
import { spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";

// A list that holds its rows hidden while its code loads, then shows them while its opening scroll is still owed, then
// finishes: what MessageList does for a find. Its rows are in no look until the boot has ended. With `never`, it never ends.
// `only` names the one wait the list makes, so each of the sweep's two waits fails a test of its own.
function HeldList({ holdMs, owedMs, never = false, only }: { holdMs: number; owedMs: number; never?: boolean; only?: "hidden" | "owed" }) {
  const [phase, setPhase] = useState<"hidden" | "owed" | "done">("hidden");
  useEffect(() => {
    const first = setTimeout(() => setPhase("owed"), holdMs);
    const second = setTimeout(() => setPhase(never ? "owed" : "done"), holdMs + owedMs);
    return () => {
      clearTimeout(first);
      clearTimeout(second);
    };
  }, [holdMs, owedMs, never]);
  // Each phase draws more rows, so a first look taken before the boot ended names fewer rows than the finished list has.
  const rows = phase === "hidden" ? [1, 2, 3] : phase === "owed" ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6];
  return (
    <div data-ouro-scroll-owed={phase === "done" || only === "hidden" ? undefined : ""} style={{ height: 200, overflow: "auto" }}>
      <div data-ouro-message-list-content style={{ visibility: phase === "hidden" && only !== "owed" ? "hidden" : undefined }}>
        {rows.map((row) => <button key={row} type="button" data-fixture="held-row">Row {row}</button>)}
      </div>
    </div>
  );
}

function StalledFrame() {
  useLayoutEffect(() => {
    const original = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    return () => { window.requestAnimationFrame = original; };
  }, []);
  return <p>Frame never arrives</p>;
}

/** Frames stop in one motion preference only, so that pass never ends and the other one does. */
function Stalled({ reduced }: { reduced: boolean }) {
  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches !== reduced) return;
    const original = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    return () => { window.requestAnimationFrame = original; };
  }, [reduced]);
  return <button type="button" data-ouro-control="fixture">{reduced ? "Stalls with reduced motion" : "Stalls with motion on"}</button>;
}

function StalledRender() {
  useLayoutEffect(() => {
    for (;;) { /* A renderer that cannot respond to page.close(). */ }
  }, []);
  return <p>Renderer never returns</p>;
}

function Motion({ property }: { property: "width" | "opacity" }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" data-ouro-control="fixture" onClick={() => setOpen(!open)}
      style={property === "width"
        ? { width: open ? 180 : 100, transition: "width 200ms ease" }
        : { opacity: open ? 0.5 : 1, transition: "opacity 200ms ease" }}>
      Toggle
    </button>
  );
}

// Presses animate a custom property, whose visible effect the probe cannot see: motionProperties is unmeasured, never 0.
function CustomProperty() {
  return (
    <button type="button" data-ouro-control="fixture"
      onClick={(event) => event.currentTarget.animate([{ "--feel-tint": "0%" }, { "--feel-tint": "20%" }], { duration: 200 })}>
      Tint
    </button>
  );
}

function Drag() {
  const start = useRef(0);
  return (
    <button type="button" data-feel-drag="" data-ouro-control="fixture"
      style={{ width: 100, height: 40 }}
      onPointerDown={(event) => {
        const element = event.currentTarget;
        const transform = getComputedStyle(element).transform;
        for (const animation of element.getAnimations()) animation.cancel();
        element.style.transform = transform;
        start.current = event.clientX;
        element.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (event.buttons) event.currentTarget.style.transform = `translateX(${event.clientX - start.current}px)`;
      }}
      onPointerUp={(event) => {
        const element = event.currentTarget;
        const transform = getComputedStyle(element).transform;
        element.animate([{ transform }, { transform: "translateX(0px)" }], { duration: 400, fill: "forwards" });
      }}>
      Drag
    </button>
  );
}

/** Dragged and let go, it returns to where it started: with Ouro's spring, or, with `jump`, all at once. */
function Settle({ jump }: { jump: boolean }) {
  const start = useRef(0);
  const offset = useRef(0);
  const settling = useRef<SpringHandle | null>(null);
  const place = (element: HTMLElement, value: number) => {
    offset.current = value;
    element.style.transform = `translateX(${value}px)`;
  };
  return (
    <button type="button" data-feel-drag="" data-ouro-control="fixture"
      style={{ width: 100, height: 40, touchAction: "none" }}
      onPointerDown={(event) => {
        if (settling.current) offset.current = settling.current.stop().value;
        settling.current = null;
        start.current = event.clientX - offset.current;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (event.buttons) place(event.currentTarget, event.clientX - start.current);
      }}
      onPointerUp={(event) => {
        const element = event.currentTarget;
        if (jump) return place(element, 0);
        settling.current = spring({ from: offset.current, to: 0, element, onUpdate: (value) => place(element, value), onRest: () => void (settling.current = null) });
      }}>
      {jump ? "Jumps back" : "Springs back"}
    </button>
  );
}

function Menu() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>Menu</button>
      {open && <div role="menu"><button type="button" role="menuitem">Choose</button></div>}
      <label>Search <input type="text" /></label>
      <input type="range" aria-label="Volume" />
    </div>
  );
}

function ReducedTransform() {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" onClick={() => setOpen((value) => !value)}
      style={{ transform: open ? "translateX(20px)" : "translateX(0)", transition: "transform 200ms ease" }}>
      Move
    </button>
  );
}

/** The sr-only pattern Tailwind and Base UI use: a 1px box that clips what it holds. */
const visuallyHidden = { position: "absolute", width: 1, height: 1, padding: 0, margin: -1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap", border: 0 } as const;

/**
 * A part of a component that only a key shows, as a list's Jump to latest shows once a key scrolls it: Space on Scroll shows
 * Jump, a part of the same component, and a press of Jump hides it again. No other Jump is on the page before the key.
 */
function KeyShownPart() {
  const [shown, setShown] = useState(false);
  return (
    <div data-ouro="keyshown" style={{ display: "flex", gap: 8 }}>
      <button type="button" data-ouro-control="keyshown" data-ouro-part="scroll" onKeyDown={(event) => { if (event.key === " ") setShown(true); }}>Scroll</button>
      {shown ? <button type="button" data-ouro-control="keyshown" data-ouro-part="jump" onClick={() => setShown(false)}>Jump</button> : null}
    </div>
  );
}

/**
 * A catalogue only a key shows: Space on Scroll shows 14 alike options, which go as focus leaves Scroll, as a picker's
 * submenu closes. Gone, whose press takes it away, makes the sweep render afresh before it reaches Scroll, and After takes
 * focus from Scroll, so the options are gone by the sweep's last look.
 */
function KeyShownCatalogue() {
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(false);
  return (
    <div data-ouro="keycat" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {gone ? null : <button type="button" data-ouro-control="keycat" data-ouro-part="gone" onClick={() => setGone(true)}>Gone</button>}
      <button type="button" data-ouro-control="keycat" data-ouro-part="scroll" onKeyDown={(event) => { if (event.key === " ") setShown(true); }} onBlur={() => setShown(false)}>Scroll</button>
      {shown ? Array.from({ length: 14 }, (_, index) => <button key={index} type="button" tabIndex={-1} data-ouro-control="keycat" data-ouro-part="option">{`Option ${index + 1}`}</button>) : null}
      <button type="button" data-ouro-control="keycat" data-ouro-part="after">After</button>
    </div>
  );
}

/**
 * One catalogue two controls' keys show, in parts: Enter on First shows options 5 to 12, Space on First 1 to 8, and Space on
 * Second 9 to 14, each in its own slot, and every option goes as focus leaves the control that showed it. Gone makes the
 * sweep render afresh before it reaches First, and After takes focus from Second.
 */
function KeyShownShared() {
  const [shown, setShown] = useState<number[]>([]);
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
  const [gone, setGone] = useState(false);
  return (
    <div data-ouro="keyshared" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      {gone ? null : <button type="button" data-ouro-control="keyshared" data-ouro-part="gone" onClick={() => setGone(true)}>Gone</button>}
      <button type="button" data-ouro-control="keyshared" data-ouro-part="first" onKeyDown={(event) => { if (event.key === "Enter") setShown(range(5, 12)); if (event.key === " ") setShown(range(1, 8)); }} onBlur={() => setShown([])}>First</button>
      <button type="button" data-ouro-control="keyshared" data-ouro-part="second" onKeyDown={(event) => { if (event.key === " ") setShown(range(9, 14)); }} onBlur={() => setShown([])}>Second</button>
      {range(1, 14).map((slot) => shown.includes(slot) ? <button key={slot} type="button" tabIndex={-1} data-ouro-control="keyshared" data-ouro-part="option">{`Option ${slot}`}</button> : <span key={slot} />)}
      <button type="button" data-ouro-control="keyshared" data-ouro-part="after">After</button>
    </div>
  );
}

/**
 * A picker whose menu a choice changes, as a model picker's does. A press on a choice chooses it and closes the menu. Once B
 * is chosen the menu holds, in place of the choices, Model, whose menu holds the same choices and separator, and Effort and
 * Speed, alike rows whose menus each hold the same three levels. A press on any of those closes everything. Each menu is an unmarked
 * control itself, as Base UI's popups are. A fresh render chooses A again. With `other`, every item is a menu's plain item,
 * and B brings one row, Move, whose menu holds commands of its own. With `twice`, a choice takes two presses, so its menu
 * is gone only after the second. With `stuck`, the menu opens no more once B is chosen.
 */
function ChoiceChangesMenu({ other = false, twice = false, stuck = false }: { other?: boolean; twice?: boolean; stuck?: boolean }) {
  const pressed = useRef<string | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState("A");
  const [row, setRow] = useState<string>();
  const plain: Record<string, string> = { choice: "item", level: "item", row: "submenu-trigger" };
  const part = (name: string) => ({ "data-ouro-control": other ? "menu" : "changes", "data-ouro-part": other ? (plain[name] ?? name) : name });
  const close = () => { setRow(undefined); setOpen(false); };
  const levels: Record<string, string[]> = other ? { Move: ["Up", "Down"] } : { Model: [], Effort: ["Low", "Medium", "High"], Speed: ["Low", "Medium", "High"] };
  const choice = (name: string) => <button key={name} type="button" role="menuitem" {...part("choice")} onClick={() => {
    if (twice && pressed.current !== name) { pressed.current = name; return; }
    pressed.current = undefined;
    setChosen(name);
    close();
  }}>{name}</button>;
  // The separator is between them, so a press on the middle of the menu itself chooses nothing.
  const choices = [choice("A"), <div key="separator" role="separator" style={{ minWidth: 24, height: 12 }} />, choice("B")];
  return (
    <div data-ouro="changes" style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="changes-menu" onClick={() => { setRow(undefined); setOpen((was) => !was && !(stuck && chosen === "B")); }}>Picker</button>
      {open ? (
        <div data-ouro="changes-menu" id="changes-menu" role="menu" tabIndex={-1} style={{ display: "grid", gap: 4, padding: 12 }}>
          {chosen === "A" ? choices : Object.entries(levels).map(([name, items]) => (
            <div key={name} style={{ display: "flex", gap: 4 }}>
              <button type="button" role="menuitem" {...part(name === "Model" ? "model" : "row")} aria-haspopup="menu" aria-expanded={row === name} aria-controls={`changes-${name}`} onClick={() => setRow((was) => (was === name ? undefined : name))}>{name}</button>
              {row === name ? (
                <div data-ouro="changes-menu" id={`changes-${name}`} role="menu" tabIndex={-1} style={{ display: "flex", gap: 4, padding: 12 }}>
                  {name === "Model" ? choices : items.map((level) => <button key={level} type="button" role="menuitem" {...part("level")} onClick={close}>{level}</button>)}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A picker whose list a choice joins, as a model picker's More models do: More's menu holds C and D, and the one chosen moves
 * to the end of the picker's own list. A press on a choice closes everything. A fresh render chooses A.
 */
function ChoiceJoinsList() {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [chosen, setChosen] = useState("A");
  const part = (name: string) => ({ "data-ouro-control": "joins", "data-ouro-part": name });
  const choice = (name: string) => <button key={name} type="button" role="menuitem" {...part("choice")} onClick={() => { setChosen(name); setMore(false); setOpen(false); }}>{name}</button>;
  const later = ["C", "D"].filter((name) => name !== chosen);
  return (
    <div data-ouro="joins" style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="joins-menu" onClick={() => { setMore(false); setOpen((was) => !was); }}>Picker</button>
      {open ? (
        <div data-ouro="joins-menu" id="joins-menu" role="menu" tabIndex={-1} style={{ display: "grid", gap: 4, padding: 12 }}>
          {["A", "B", "C", "D"].filter((name) => !later.includes(name)).map(choice)}
          <div style={{ display: "flex", gap: 4 }}>
            <button type="button" role="menuitem" {...part("more")} aria-haspopup="menu" aria-expanded={more} aria-controls="joins-more" onClick={() => setMore((was) => !was)}>More</button>
            {more ? <div data-ouro="joins-menu" id="joins-more" role="menu" tabIndex={-1} style={{ display: "flex", gap: 4, padding: 12 }}>{later.map(choice)}</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A picker whose More menu holds what is not chosen, while the picker's own list stays A and B: a choice from More only
 * leaves the rest behind in More, one of two under a name of its own, or two of three under names already met. With `after`,
 * More holds those once C is chosen: two in place of C alone, both under names of their own, or a third beside C and D.
 * Once a choice from More is made, More ignores its first `ignores` presses.
 */
function ChoiceLeavesRest({ names, after, ignores = 0 }: { names: string[]; after?: string[]; ignores?: number }) {
  const ignoring = useRef(0);
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [chosen, setChosen] = useState("A");
  const part = (name: string) => ({ "data-ouro-control": "rest", "data-ouro-part": name });
  const choice = (name: string) => <button key={name} type="button" role="menuitem" {...part("choice")} onClick={() => { if (name !== "A" && name !== "B") ignoring.current = ignores; setChosen(name); setMore(false); setOpen(false); }}>{name}</button>;
  return (
    <div data-ouro="rest" style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="rest-menu" onClick={() => { setMore(false); setOpen((was) => !was); }}>Picker</button>
      {open ? (
        <div data-ouro="rest-menu" id="rest-menu" role="menu" tabIndex={-1} style={{ display: "grid", gap: 4, padding: 12 }}>
          {["A", "B"].map(choice)}
          <div style={{ display: "flex", gap: 4 }}>
            <button type="button" role="menuitem" {...part("more")} aria-haspopup="menu" aria-expanded={more} aria-controls="rest-more" onClick={() => { if (ignoring.current > 0) ignoring.current--; else setMore((was) => !was); }}>More</button>
            {more ? <div data-ouro="rest-menu" id="rest-more" role="menu" tabIndex={-1} style={{ display: "flex", gap: 4, padding: 12 }}>{(after ? (chosen === "C" ? after : names) : names.filter((name) => name !== chosen)).map(choice)}</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A short list of options, not menu items, that a choice adds one more to, as a picker keeps one chosen elsewhere. With
 * `twice`, an option closes the list on its second press, so each is exercised without its list going under its first.
 */
function ChoiceJoinsOptions({ names = ["Small", "Large"], twice = false }: { names?: string[]; twice?: boolean }) {
  const pressed = useRef<string | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const part = (name: string) => ({ "data-ouro-control": "options", "data-ouro-part": name });
  return (
    <div data-ouro="options" style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="listbox" aria-expanded={open} aria-controls="options-list" onClick={() => setOpen((was) => !was)}>Size</button>
      {open ? (
        <div data-ouro="options-list" id="options-list" role="listbox" aria-label="Size" tabIndex={-1} style={{ display: "grid", gap: 4, padding: 12 }}>
          {[...names, ...(chosen ? ["Custom"] : [])].map((name) => (
            <button key={name} type="button" role="option" aria-selected={name === chosen} {...part("option")} onClick={() => {
              if (twice && pressed.current !== name) { pressed.current = name; return; }
              pressed.current = undefined;
              setChosen(name);
              setOpen(false);
            }}>{name}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A menu every choice adds `by` more items to, as Duplicate does: followed without end, it would never be done. With
 * `plain`, nothing in it says which part it is, as in an app's own menu.
 */
function ChoiceGrowsMenu({ by = 1, plain = false }: { by?: number; plain?: boolean }) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(2);
  const part = (name: string) => (plain ? {} : { "data-ouro-control": "grows", "data-ouro-part": name });
  const root = (name: string) => (plain ? {} : { "data-ouro": name });
  return (
    <div {...root("grows")} style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="grows-menu" onClick={() => setOpen((was) => !was)}>Duplicate</button>
      {open ? (
        <div {...root("grows-menu")} id="grows-menu" role="menu" tabIndex={-1} style={{ display: "grid", gridTemplateColumns: "repeat(6, auto)", gap: 4, padding: 12 }}>
          {Array.from({ length: count }, (_, index) => (
            <button key={index} type="button" role="menuitem" {...part("item")} onClick={() => { setCount((was) => was + by); setOpen(false); }}>{`Copy ${index + 1}`}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A palette whose three rows come on their own `after` milliseconds from its opening, as a search's first results do, or
 * with it at 0. With `opens`, each row opens a dialog of its own with a Close button. With `picks`, the rows are options that
 * fill the palette but for its field and its padding, and choosing one closes it; with `done`, choosing one leaves it open,
 * and a Done button below them closes it.
 */
function PopupRowsLate({ after, done = false, opens = false, picks = false }: { after: number; done?: boolean; opens?: boolean; picks?: boolean }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<string>();
  const [found, setFound] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setFound(true), after);
    return () => { clearTimeout(timer); setFound(false); setShown(undefined); };
  }, [open, after]);
  const opener = (name: string) => (opens ? { "aria-haspopup": "dialog" as const, "aria-expanded": shown === name, "aria-controls": `arrives-${name}`, onClick: () => setShown((was) => (was === name ? undefined : name)) } : {});
  const part = (name: string) => ({ "data-ouro-control": "arrives", "data-ouro-part": name });
  return (
    <div data-ouro="arrives" style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="dialog" aria-expanded={open} aria-controls="arrives-palette" onClick={() => setOpen((was) => !was)}>Search</button>
      {open ? (
        <div data-ouro="arrives-palette" id="arrives-palette" {...(picks ? {} : { role: "dialog", "aria-label": "Search" })}>
        <div {...(picks ? { role: "dialog", "aria-label": "Search", tabIndex: -1 } : {})} style={{ display: "grid", gap: picks ? 0 : 8, padding: picks ? 4 : 12 }}>
          <input aria-label="Query" {...part("input")} />
          <div style={{ display: "flex", gap: picks ? 0 : 8 }}>
            {found || after === 0 ? ["One", "Two", "Three"].map((name) => <button key={name} type="button" {...part("row")} {...opener(name)} {...(picks ? { role: "option", "aria-selected": false, style: { width: 80, height: 240 }, onClick: () => { if (!done) setOpen(false); } } : {})}>{name}</button>) : null}
          </div>
          {done ? <button type="button" {...part("done")} style={{ height: 80 }} onClick={() => setOpen(false)}>Done</button> : null}
        </div>
        </div>
      ) : null}
      {open && shown ? (
        <div data-ouro="arrives-detail" id={`arrives-${shown}`} role="dialog" aria-label={shown} style={{ padding: 12 }}>
          <button type="button" {...part("close")} onClick={() => setShown(undefined)}>Close</button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A picker with a text field whose rows come `after` milliseconds from each opening, or with it at 0. A choice adds Four to
 * its rows. With `inner`, a last row, More, opens a menu of what is not chosen, and a choice there closes both. With
 * `adds`, only what a choice adds is late, by that many milliseconds from each opening: Four, or Seven in More.
 */
function LateRowsChoice({ after = 0, inner = false, adds }: { after?: number; inner?: boolean; adds?: number }) {
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [found, setFound] = useState(false);
  const [chosen, setChosen] = useState<string>();
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setFound(true), after);
    return () => { clearTimeout(timer); setFound(false); setMore(false); };
  }, [open, after]);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!open || !adds) return;
    const timer = setTimeout(() => setAdded(true), adds);
    return () => { clearTimeout(timer); setAdded(false); };
  }, [open, adds]);
  const joined = added || !adds;
  const inMore = adds === undefined ? ["Five", "Six"].filter((name) => name !== chosen) : ["Five", "Six", ...(joined && chosen && !["One", "Two"].includes(chosen) ? ["Seven"] : [])];
  const part = (name: string) => ({ "data-ouro-control": "laterows", "data-ouro-part": name });
  const choice = (name: string) => <button key={name} type="button" role="menuitem" {...part("choice")} onClick={() => { setChosen(name); setOpen(false); }}>{name}</button>;
  return (
    <div data-ouro="laterows" style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="laterows-menu" onClick={() => setOpen((was) => !was)}>Picker</button>
      {open ? (
        <div data-ouro="laterows-menu" id="laterows-menu" role="menu" tabIndex={-1} style={{ display: "grid", gap: 8, padding: 12 }}>
          <input aria-label="Filter" {...part("input")} />
          {found || after === 0 ? (
            <div style={{ display: "flex", gap: 8 }}>
              {(inner ? ["One", "Two"] : ["One", "Two", "Three", ...(chosen && joined ? ["Four"] : [])]).map(choice)}
              {inner ? <button type="button" role="menuitem" {...part("more")} aria-haspopup="menu" aria-expanded={more} aria-controls="laterows-more" onClick={() => setMore((was) => !was)}>More</button> : null}
              {inner && more ? <div data-ouro="laterows-menu" id="laterows-more" role="menu" tabIndex={-1} style={{ display: "flex", gap: 4, padding: 12 }}>{inMore.map(choice)}</div> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A menu whose choices close it and change nothing, and that gains a row no choice brings: Manage, another part than the
 * choices, `manage` milliseconds from each opening, or, with `opening`, from that opening of the menu on, whatever was
 * chosen; or, with none of it marked, Three, which ArrowDown on One adds. With `swaps`, Help takes Manage's place once Two is
 * chosen, there as soon as the menu opens. With `chip`, a chip after the menu goes when it is
 * pressed, so its keys need a fresh page.
 */
function MenuGainsAlone({ chip = false, manage, opening, swaps = false }: { chip?: boolean; manage?: number; opening?: number; swaps?: boolean }) {
  const [swapped, setSwapped] = useState(false);
  const [chipThere, setChipThere] = useState(chip);
  const [openings, setOpenings] = useState(0);
  const [open, setOpen] = useState(false);
  const [late, setLate] = useState(false);
  const [three, setThree] = useState(false);
  useEffect(() => {
    if (!open || manage === undefined) return;
    const timer = setTimeout(() => setLate(true), manage);
    return () => { clearTimeout(timer); setLate(false); };
  }, [open, manage]);
  const marked = manage !== undefined || opening !== undefined;
  const part = (name: string) => (marked ? { "data-ouro-control": "alone", "data-ouro-part": name } : {});
  const root = (name: string) => (marked ? { "data-ouro": name } : {});
  return (
    <div {...root("alone")} style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="alone-menu" onClick={() => { if (!open) setOpenings((was) => was + 1); setOpen(!open); }}>Account</button>
      {open ? (
        <div {...root("alone-menu")} id="alone-menu" role="menu" tabIndex={-1} style={{ display: "grid", gap: 4, padding: 12 }}>
          {["One", "Two", ...(three ? ["Three"] : [])].map((name) => (
            <button key={name} type="button" role="menuitem" {...part("choice")} onClick={() => { if (swaps && name === "Two") setSwapped(true); setOpen(false); }} onKeyDown={(event) => { if (!marked && name === "One" && event.key === "ArrowDown") setThree(true); }}>{name}</button>
          ))}
          {late || swapped || (opening !== undefined && openings >= opening) ? <button type="button" role="menuitem" {...part("manage")}>{swapped ? "Help" : "Manage"}</button> : null}
        </div>
      ) : null}
      {chipThere ? <button type="button" {...part("chip")} onClick={() => setChipThere(false)}>Remove draft</button> : null}
    </div>
  );
}

/**
 * A menu whose choices close it, and that gains a row of another kind only from a choice made again, or from one behind
 * another. Choosing One a second time adds Undo, which with `clears` a choice of Two takes away. With `behind`, One adds
 * Three, and Three adds Speed, which opens a panel. With `undoes`, Undo takes itself away and closes the menu; with
 * `alone`, One is the only choice, in a menu tall enough that a press on its middle is not one on One. With `sticks`, the menu
 * never opens again once Undo is used. With `either`, one choice of Two adds Undo as well, and Three takes it away. With
 * `plain`, nothing says which part it is. With `arrow`, ArrowDown on Two adds Undo as well, or puts Help where
 * Undo would be. With `confirms`, Undo opens a dialog with a text field whose Confirm takes Undo away. With `help`, Two puts
 * Help where Undo would be; or One does, and Two chosen again puts Undo there; or One does and, chosen again, puts Undo there.
 */
function ChoiceAgainAdds({ alone = false, arrow, behind = false, confirms = false, help, clears = false, either = false, plain = false, sticks = false, undoes = false }: { alone?: boolean; arrow?: "Undo" | "Help"; behind?: boolean; confirms?: boolean; help?: "One" | "Two" | "OneThenUndo"; clears?: boolean; either?: boolean; plain?: boolean; sticks?: boolean; undoes?: boolean }) {
  const [keyed, setKeyed] = useState(false);
  const [open, setOpen] = useState(false);
  const [ones, setOnes] = useState(0);
  const [twos, setTwos] = useState(0);
  const [last, setLast] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [three, setThree] = useState(false);
  const [speed, setSpeed] = useState(false);
  const part = (name: string) => (plain ? {} : { "data-ouro-control": "again", "data-ouro-part": name });
  const root = (name: string) => (plain ? {} : { "data-ouro": name });
  const choose = (name: string) => {
    if (name === "One") setOnes((was) => was + 1);
    if (name === "Two") setTwos((was) => was + 1);
    setLast(name);
    setAsking(false);
    setKeyed(false);
    if (name === "Two" && clears) setOnes(0);
    if (name === "Two" && either) setOnes(2);
    if (name === "Three" && either) setOnes(0);
    if (name === "Three" && behind) setThree(true);
    setSpeed(false);
    setOpen(false);
  };
  const row = keyed ? "Help" : help === "OneThenUndo" ? (ones > 1 ? "Undo" : ones === 1 ? "Help" : undefined) : help === undefined ? (!behind && ones > 1 ? "Undo" : undefined)
    : last === help ? "Help"
      : (help === "Two" ? ones : twos) > 1 ? "Undo" : undefined;
  // Kept outside the page's own state, so a fresh render has it too.
  const stuck = () => document.documentElement.dataset.againStuck !== undefined;
  const undo = () => { if (sticks) document.documentElement.dataset.againStuck = ""; setOnes(0); setAsking(false); setOpen(false); };
  return (
    <div {...root("again")} style={{ display: "grid", gap: 8, justifyItems: "start", paddingBottom: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="again-menu" onClick={() => setOpen((was) => !was && !(sticks && stuck()))}>Model</button>
      {open ? (
        <div {...root("again-menu")} id="again-menu" role="menu" tabIndex={-1} style={{ display: "grid", gap: 4, padding: 12, ...(alone ? { paddingBottom: 120 } : {}) }}>
          {["One", ...(alone ? [] : ["Two"]), ...(either || (behind && ones > 0) ? ["Three"] : [])].map((name) => <button key={name} type="button" role="menuitem" {...part("choice")} onClick={() => choose(name)} onKeyDown={(event) => { if (arrow && name === "Two" && event.key === "ArrowDown") { if (arrow === "Help") setKeyed(true); else setOnes(2); } }}>{name}</button>)}
          {row ? <a href="#undo" role="menuitem" {...part("undo")} {...(confirms ? { "aria-haspopup": "dialog" as const, "aria-expanded": asking, "aria-controls": "again-ask" } : {})} onClick={(event) => { event.preventDefault(); if (undoes) undo(); if (confirms) setAsking((was) => !was); }}>{row}</a> : null}
          {row && asking ? <div {...root("again-ask")} id="again-ask" role="dialog" aria-label="Undo" style={{ padding: 12 }}><input aria-label="Why" {...part("why")} /><button type="button" {...part("confirm")} onClick={undo}>Confirm</button></div> : null}
          {behind && three ? <a href="#speed" role="menuitem" {...part("speed")} aria-haspopup="dialog" aria-expanded={speed} aria-controls="again-speed" onClick={(event) => { event.preventDefault(); setSpeed((was) => !was); }}>Speed</a> : null}
          {speed ? <div {...root("again-speed")} id="again-speed" role="dialog" aria-label="Speed" style={{ padding: 12 }}><button type="button" {...part("fast")}>Fast</button></div> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Two pickers side by side, nothing in them saying which part it is, each with four more items once one of its own is chosen. */
function ChoiceGrowsTwoPlainMenus() {
  const picker = (name: string) => <PlainPicker key={name} name={name} />;
  return <div style={{ display: "flex", gap: 160, paddingBottom: 200 }}>{["Font", "Size"].map(picker)}</div>;
}

function PlainPicker({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(false);
  return (
    <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={`plain-${name}`} onClick={() => setOpen((was) => !was)}>{name}</button>
      {open ? (
        <div id={`plain-${name}`} role="menu" tabIndex={-1} style={{ display: "grid", gap: 4, padding: 12 }}>
          {Array.from({ length: chosen ? 6 : 2 }, (_, index) => <button key={index} type="button" role="menuitem" onClick={() => { setChosen(true); setOpen(false); }}>{`${name} ${index + 1}`}</button>)}
        </div>
      ) : null}
    </div>
  );
}

/** A search whose three results come 1.2 seconds after its text, on a list marked busy until then. */
function TypedRowsLate() {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setFound(query), 1200);
    return () => clearTimeout(timer);
  }, [query]);
  const part = (name: string) => ({ "data-ouro-control": "late", "data-ouro-part": name });
  return (
    <div data-ouro="late" style={{ display: "grid", gap: 8, justifyItems: "start" }}>
      <input aria-label="Search" {...part("input")} value={query} onChange={(event) => setQuery(event.target.value)} />
      <div aria-busy={query !== found} style={{ display: "flex", gap: 8 }}>
        {query !== "" && query === found ? ["One", "Two", "Three"].map((name) => <button key={name} type="button" {...part("row")}>{name}</button>) : null}
      </div>
    </div>
  );
}

/**
 * A menu that closes as the pointer leaves it and whose choices leave its list, as a model picker's More models do: a press
 * on one chooses it, closes the menu and leaves the other two in it. Moving the pointer out and back in, as each hover does,
 * opens the menu anew while a choice is visited, so it shows the other choices again. A fresh render lists all three.
 */
function ChoiceLeavesList() {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const part = (name: string) => ({ "data-ouro-control": "leaves", "data-ouro-part": name });
  return (
    <div data-ouro="leaves" style={{ minHeight: 240 }}>
      <button type="button" {...part("trigger")} aria-haspopup="menu" aria-expanded={open} aria-controls="leaves-menu" onClick={() => setOpen((was) => !was)}>More</button>
      {open && createPortal(
        <div data-ouro="leaves-menu" id="leaves-menu" role="menu" onPointerLeave={() => setOpen(false)} style={{ position: "fixed", left: 24, top: 80, width: 160, display: "grid", gap: 4, background: "var(--popover)" }}>
          {["One", "Two", "Three"].filter((name) => name !== chosen).map((name) => (
            <button key={name} type="button" role="menuitem" {...part("option")} onClick={() => { setChosen(name); setOpen(false); }}>{name}</button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * Jump, as in `KeyShownPart`, shown by two keys: first Space on Actions, which also opens Actions' menu over Jump (as a
 * message's menu opens over a list's Jump to latest), then Space on Scroll, which opens nothing. The menu's items and End
 * hide Jump again, as a scroll back to the end does, so the sweep comes back to Jump through a key; it closes no popup its
 * own presses opened, so it reaches Jump through Scroll's key.
 */
function KeyShownUnderMenu() {
  const [shown, setShown] = useState(false);
  return (
    <div data-ouro="keyshown" style={{ position: "relative", display: "flex", gap: 8, paddingBottom: 96 }}>
      <BaseUiMenu.Root modal={false}>
        <BaseUiMenu.Trigger data-ouro-control="keyshown" data-ouro-part="trigger" onKeyDown={(event) => { if (event.key === " ") setShown(true); }}>Actions</BaseUiMenu.Trigger>
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner side="bottom" align="start" sideOffset={4}>
            <BaseUiMenu.Popup className="feel-menu-popup" style={{ minWidth: 200 }}>
              <BaseUiMenu.Item onClick={() => setShown(false)}>Rename</BaseUiMenu.Item>
              <BaseUiMenu.Item onClick={() => setShown(false)}>Archive</BaseUiMenu.Item>
              <BaseUiMenu.Item onClick={() => setShown(false)}>Delete</BaseUiMenu.Item>
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
      {/* Its press hides Jump, as a press on a row brings a list back to its end, so its own Space shows Jump afresh. */}
      <button type="button" data-ouro-control="keyshown" data-ouro-part="scroll" onPointerDown={() => setShown(false)} onKeyDown={(event) => { if (event.key === " ") setShown(true); }}>Scroll</button>
      <button type="button" data-ouro-control="keyshown" data-ouro-part="end" onClick={() => setShown(false)}>End</button>
      {shown ? <button type="button" data-ouro-control="keyshown" data-ouro-part="jump" onClick={() => setShown(false)} style={{ position: "absolute", left: 0, top: 40 }}>Jump</button> : null}
    </div>
  );
}

/** A skip link, hidden until it takes focus, before a control a pointer reaches. */
function HiddenUntilFocus() {
  const [focused, setFocused] = useState(false);
  return (
    <div>
      <a href="#main" style={focused ? {} : visuallyHidden} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>Skip to content</a>
      <button type="button" id="main">Main</button>
    </div>
  );
}

/**
 * A field whose Clear button shows only once it holds more than spaces: typing reveals it, not the sweep's Space key. Reset,
 * pressed after the field, empties it, so the sweep reaches Clear only by rendering afresh and typing on the field again.
 */
function TypedReveal() {
  const [text, setText] = useState("");
  return (
    <div>
      <div>
        <input type="text" aria-label="Search" value={text} onChange={(event) => setText(event.target.value)} />
        {text.trim() ? <button type="button" onClick={() => setText("")}>Clear</button> : null}
      </div>
      {/* A paragraph, not a div like Clear's, so the sweep does not take Clear for one more of Reset's kind. */}
      <p><button type="button" onClick={() => setText("")}>Reset</button></p>
    </div>
  );
}

/**
 * Two fields and a Clear that shows once either holds more than spaces. The first hands focus to the second, which the sweep
 * never visits on its own, when it is focused without a pointer press since it mounted, as the sweep's replay focuses it:
 * typing there would reveal the same Clear from the wrong field, so the sweep must not credit the first field's typing with it.
 * Reset, pressed after the fields, empties both, so Clear is reached only through that replay.
 */
function TypedElsewhere() {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const pressed = useRef(false);
  const other = useRef<HTMLInputElement>(null);
  return (
    <div>
      <input type="text" aria-label="First" value={first} onChange={(event) => setFirst(event.target.value)}
        onPointerDown={() => { pressed.current = true; }}
        onFocus={() => { if (!pressed.current) other.current?.focus(); }} />
      <div aria-hidden="true">
        <input ref={other} type="text" aria-label="Second" tabIndex={-1} value={second} onChange={(event) => setSecond(event.target.value)} />
      </div>
      {first.trim() || second.trim() ? <button type="button" onClick={() => { setFirst(""); setSecond(""); }}>Clear</button> : null}
      <p><button type="button" onClick={() => { setFirst(""); setSecond(""); }}>Reset</button></p>
    </div>
  );
}

/**
 * A story that renders with its menu open, as a "row menu" story does: the menu's layer covers the button beside it, and a
 * person closes the menu with Escape to reach it.
 */
function OpenMenuCovers() {
  return (
    <div style={{ display: "flex", gap: 8 }}>
      {/* Before the trigger, so the sweep reaches it while the story's menu is still open, not after its own presses shut it. */}
      <button type="button" data-ouro-control="fixture" data-ouro-part="beside">Beside</button>
      <BaseUiMenu.Root defaultOpen>
        <BaseUiMenu.Trigger>Actions</BaseUiMenu.Trigger>
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner sideOffset={4}>
            <BaseUiMenu.Popup className="feel-menu-popup">
              <BaseUiMenu.Item closeOnClick={false}>Rename</BaseUiMenu.Item>
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
    </div>
  );
}

/**
 * Rows of a long list, each a MessageList slot that draws no box, sharing one action bar that follows the pointer, under a
 * menu the story renders open, as a "row menu" story does: its backdrop covers the rows, and every fresh render opens it
 * again. Row b's Dismiss takes row b away until a fresh render, so each key on it goes back through a fresh render and a
 * hover of row b under the story's menu, which a person closes with Escape first.
 */
function SharedBarUnderMenu() {
  const [active, setActive] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <BaseUiMenu.Root defaultOpen>
        <BaseUiMenu.Trigger>Actions</BaseUiMenu.Trigger>
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner sideOffset={4}>
            <BaseUiMenu.Popup className="feel-menu-popup">
              <BaseUiMenu.Item closeOnClick={false}>Rename</BaseUiMenu.Item>
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
      <div onPointerLeave={() => setActive(null)}>
        {(dismissed ? ["a"] : ["a", "b"]).map((id) => (
          <div key={id} data-ouro-message-list-slot={id} style={{ display: "contents" }}>
            <div style={{ display: "flex", gap: 8, padding: 8, minHeight: 44 }} onPointerOver={() => setActive(id)}>
              <button type="button">Row {id}</button>
              {active === id ? (
                <span>
                  <button type="button" data-ouro-control="fixture" data-ouro-part="dismiss" onClick={() => { if (id === "b") setDismissed(true); setActive(null); }}>Dismiss</button>
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A plain layer over a button, while an unrelated menu stands open beside it without a backdrop: the layer is no popup's,
 * so the sweep presses no Escape and says the button is covered.
 */
function UnrelatedPopupCover() {
  return (
    <div style={{ display: "flex", gap: 8 }}>
      <div style={{ position: "relative", width: 160, height: 60 }}>
        <button type="button" style={{ width: 120, height: 40 }}>Covered</button>
        <div style={{ position: "absolute", inset: 0, background: "var(--background)" }} />
      </div>
      <BaseUiMenu.Root defaultOpen modal={false}>
        <BaseUiMenu.Trigger>Actions</BaseUiMenu.Trigger>
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner side="right" sideOffset={4}>
            <BaseUiMenu.Popup className="feel-menu-popup">
              <BaseUiMenu.Item closeOnClick={false}>Rename</BaseUiMenu.Item>
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
    </div>
  );
}

/**
 * A dialog over the page, open as the story renders, that Toggle closes and opens again on the same node at once: once the
 * sweep's press has reopened it, it is no longer the story's, and an Escape it then took would show "Wrong".
 */
function ReopenedPopup() {
  const [open, setOpen] = useState(true);
  const [wrong, setWrong] = useState(false);
  const reopened = useRef(false);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (reopened.current) setWrong(true);
      setOpen(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, []);
  const toggle = () => {
    flushSync(() => setOpen(false));
    flushSync(() => setOpen(true));
    reopened.current = true;
  };
  return (
    <div style={{ display: "flex", gap: 8 }}>
      <button type="button" data-ouro-control="fixture" data-ouro-part="toggle" style={{ position: "relative", zIndex: 1 }} onClick={toggle}>Toggle</button>
      <button type="button" data-ouro-control="fixture" data-ouro-part="beside">Beside</button>
      {wrong ? <button type="button" data-ouro-control="fixture" data-ouro-part="wrong">Wrong</button> : null}
      <div role="dialog" aria-label="Layer" data-open={open ? "" : undefined} style={{ position: "fixed", inset: 0, display: open ? "block" : "none" }} />
    </div>
  );
}

/** Layers over the whole page, each a dialog that Escape closes from the top, or, with `ignored`, one Escape never closes. */
function PopupLayers({ layers, ignored = false }: { layers: number; ignored?: boolean }) {
  const [open, setOpen] = useState(layers);
  useEffect(() => {
    if (ignored) return undefined;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen((count) => Math.max(0, count - 1));
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [ignored]);
  return (
    <div>
      <button type="button">Beside</button>
      <button type="button">Below</button>
      {Array.from({ length: open }, (_, index) => (
        <div key={index} role="dialog" aria-label={`Layer ${index + 1}`} data-open="" style={{ position: "fixed", inset: 0, background: "transparent" }} />
      ))}
    </div>
  );
}

// Per variant, and kept across fresh renders, as the page keeps them.
const sharedBar = { plain: { acted: false }, ambiguous: { acted: false } };
/**
 * Rows of a long list (each a MessageList slot by its key, which draws no box of its own) sharing one action bar that follows the pointer, as a message
 * list's does. Until the bar's Act is first pressed on the page, hovering row a shows the bar in row b, so the sweep finds row
 * b's bar shown by row a; from then on a hover shows it in the hovered row, in fresh renders too. The bar's Pin item closes
 * its menu and hides the bar, so each key on Pin goes back through a hover of row b. With `ambiguous`, Act's first press also
 * draws a row c that says it is row b, on every render after it.
 */
function SharedBarRows({ ambiguous = false }: { ambiguous?: boolean }) {
  const page = sharedBar[ambiguous ? "ambiguous" : "plain"];
  const [acted, setActed] = useState(page.acted);
  const [active, setActive] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const rows = ambiguous && acted ? [["a", "a"], ["b", "b"], ["c", "b"]] : [["a", "a"], ["b", "b"]];
  return (
    <div onPointerLeave={() => { setActive(null); setMenu(false); }}>
      {rows.map(([id, slot]) => (
        <div key={id} data-ouro-message-list-slot={slot} style={{ display: "contents" }}>
          <div style={{ display: "flex", gap: 8, padding: 8, minHeight: 44 }}
            onPointerOver={() => {
              const shown = !acted && id === "a" ? "b" : id!;
              if (shown !== active) setMenu(false);
              setActive(shown);
            }}>
            <button type="button">Row {id}</button>
            {active === id ? (
              <span>
                <button type="button" data-ouro-control="fixture" data-ouro-part="act" onClick={() => { page.acted = true; setActed(true); setMenu((open) => !open); }}>Act</button>
                {menu ? (
                  <div role="menu" data-open="">
                    <button type="button" role="menuitem" data-ouro-control="fixture" data-ouro-part="pin" onClick={() => { setMenu(false); setActive(null); }}>Pin</button>
                  </div>
                ) : null}
              </span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

// Kept across fresh renders, as the page keeps it.
const recycledRows = { wrong: false };
/**
 * Two rows of a windowed list in a scroller, each a MessageList slot that draws no box, sharing one action bar that follows
 * the pointer. Row b's Act scrolls the list away from row b, and from then on the next scroll recycles row b's node as row
 * c, as a windowed list reuses a row's node for another key: bringing row b back into view to show its bar again gives its
 * node to row c. Moving the pointer onto row c puts a Wrong button on the page for good, so a sweep that hovered the node it
 * found before scrolling, now row c, would find it.
 */
function RecycledRows() {
  const [active, setActive] = useState<string | null>(null);
  const [recycled, setRecycled] = useState(false);
  const [wrong, setWrong] = useState(recycledRows.wrong);
  const armed = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const away = () => {
    scroller.current!.scrollTop = 300;
    // Armed once the scroll away has been delivered, so only a later scroll recycles the node.
    requestAnimationFrame(() => requestAnimationFrame(() => { armed.current = true; }));
  };
  return (
    <div>
      <div ref={scroller} style={{ height: 120, overflowY: "auto" }} onScroll={() => { if (armed.current) setRecycled(true); }}>
        <div onPointerLeave={() => setActive(null)}>
          {(recycled ? ["a", "c"] : ["a", "b"]).map((id, index) => (
            <div key={index} data-ouro-message-list-slot={id} style={{ display: "contents" }}>
              <div style={{ display: "flex", gap: 8, padding: 8, minHeight: 44 }}
                onPointerOver={() => setActive(id)}
                // A pointer moved onto row c, not one row c slid under as the list scrolled back.
                onPointerMove={() => { if (id === "c") { recycledRows.wrong = true; setWrong(true); } }}>
                {/* Row c holds no control and shows no bar, so only a hover meant for another row ever reaches it. */}
                {id === "c" ? <span>Row c</span> : <button type="button">Row {id}</button>}
                {active === id && id !== "c" ? (
                  <span>
                    <button type="button" data-ouro-control="fixture" data-ouro-part="act" onClick={() => { if (id === "b") away(); setActive(null); }}>Act</button>
                  </span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <div style={{ height: 400 }} />
      </div>
      {wrong ? <p><button type="button" data-ouro-control="fixture" data-ouro-part="wrong">Wrong</button></p> : null}
    </div>
  );
}

// Kept across fresh renders, as the page keeps it.
const shiftingRow = { acted: false };
/**
 * Two rows of a long list, each a MessageList slot that draws no box, sharing one action bar that follows the pointer.
 * Until the bar's Act is first pressed, row a's hover shows row b's bar, so the sweep finds row b's Act shown by row a; row
 * b holds no control. Act's press hides the bar, and from then on row b changes its size every frame, on every render, so
 * it never holds still: the bar shows in row b only on a hover of row b, which a sweep must not make on a row still moving.
 */
function ShiftingRow() {
  const [acted, setActed] = useState(shiftingRow.acted);
  const [active, setActive] = useState<string | null>(null);
  // After Act's press the bar stays away until the pointer has left the list, so a row moving under a resting pointer
  // never shows it again: only a hover from outside does.
  const [away, setAway] = useState(false);
  const moving = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!acted) return;
    let id = 0;
    let wide = false;
    const step = () => {
      wide = !wide;
      if (moving.current) moving.current.style.paddingBlock = wide ? "12px" : "8px";
      id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [acted]);
  return (
    <div onPointerLeave={() => { setActive(null); setAway(false); }}>
      {["a", "b"].map((id) => (
        <div key={id} data-ouro-message-list-slot={id} style={{ display: "contents" }}>
          <div ref={id === "b" ? moving : undefined} style={{ display: "flex", gap: 8, padding: 8, minHeight: 44 }}
            onPointerOver={() => { if (!away) setActive(!acted && id === "a" ? "b" : id); }}>
            {id === "a" ? <button type="button">Row a</button> : <span>Row b</span>}
            {active === id ? (
              <span>
                <button type="button" data-ouro-control="fixture" data-ouro-part="act" onClick={() => { shiftingRow.acted = true; setActed(true); setActive(null); setAway(true); }}>Act</button>
              </span>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A real menu, open as the story renders, beside nothing it covers: its bar trigger and its submenu trigger open menus, so
 * the repeated presses open and close them; its items and its checkbox item act and close the menu, so they are only
 * hovered again, never pressed as if they opened one. In it, a button that says it opens a menu and never does.
 */
function MenuOpeners() {
  return (
    <div style={{ display: "flex", gap: 8 }}>
      <BaseUiMenu.Root defaultOpen modal={false}>
        <BaseUiMenu.Trigger data-ouro-control="menu" data-ouro-part="bar-trigger">Actions</BaseUiMenu.Trigger>
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner side="bottom" align="start" sideOffset={4}>
            <BaseUiMenu.Popup className="feel-menu-popup">
              <BaseUiMenu.Item data-ouro-control="menu" data-ouro-part="item">Rename</BaseUiMenu.Item>
              <BaseUiMenu.Item data-ouro-control="menu" data-ouro-part="item">Archive</BaseUiMenu.Item>
              <BaseUiMenu.CheckboxItem data-ouro-control="menu" data-ouro-part="checkbox-item">Pin</BaseUiMenu.CheckboxItem>
              {/* Says it opens a menu but never does: its presses land and open or close nothing, which the sweep says. In the
                  menu, whose own presses leave it open, and before the submenu, whose trigger's presses close the menu. */}
              <button type="button" aria-haspopup="menu" aria-expanded="false" data-ouro-control="fixture" data-ouro-part="stuck">Stuck</button>
              <BaseUiMenu.SubmenuRoot>
                <BaseUiMenu.SubmenuTrigger data-ouro-control="menu" data-ouro-part="submenu-trigger">Move to</BaseUiMenu.SubmenuTrigger>
                <BaseUiMenu.Portal>
                  <BaseUiMenu.Positioner side="right" sideOffset={4}>
                    <BaseUiMenu.Popup className="feel-menu-popup">
                      <BaseUiMenu.Item data-ouro-control="menu" data-ouro-part="item">Inbox</BaseUiMenu.Item>
                    </BaseUiMenu.Popup>
                  </BaseUiMenu.Positioner>
                </BaseUiMenu.Portal>
              </BaseUiMenu.SubmenuRoot>
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
    </div>
  );
}

/**
 * Ouro's tooltip content wrapper beside two controls that also sit at `tabindex="-1"`: the wrapper, which Base UI makes
 * focusable only to manage focus and which has no semantics of its own, is pointed at and pressed but takes no keys; the
 * same markup given a role of its own, or marked as an Ouro control without a role, and a plain button role, are real
 * controls and take every key.
 */
function TooltipContentKeys() {
  const [said, setSaid] = useState("");
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <div data-ouro="tooltip" data-slot="tooltip-content" tabIndex={-1} style={{ padding: 8, border: "1px solid var(--border)" }}>Like (1)</div>
      <div data-ouro="tooltip" data-slot="tooltip-content" tabIndex={-1} role="button" data-ouro-control="fixture" data-ouro-part="roled"
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") setSaid("roled"); }} onClick={() => setSaid("roled")} style={{ padding: 8 }}>Pin</div>
      <div data-ouro="tooltip" data-slot="tooltip-content" tabIndex={-1} data-ouro-control="fixture" data-ouro-part="marked"
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") setSaid("marked"); }} onClick={() => setSaid("marked")} style={{ padding: 8 }}>Star</div>
      <div tabIndex={-1} role="button" data-ouro-control="fixture" data-ouro-part="plain"
        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") setSaid("plain"); }} onClick={() => setSaid("plain")} style={{ padding: 8 }}>Mark</div>
      <span>{said}</span>
    </div>
  );
}

function ChartTooltipWrapper() {
  return (
    <div>
      <div className="recharts-tooltip-wrapper" tabIndex={-1} style={{ pointerEvents: "none", padding: 8 }}>
        <div data-ouro-chart-tooltip="" role="status">January</div>
      </div>
      <div className="recharts-tooltip-wrapper" tabIndex={-1} role="button" data-ouro-part="role" style={{ padding: 8 }}>
        <div data-ouro-chart-tooltip="" role="status">A control</div>
      </div>
      <div className="recharts-tooltip-wrapper" tabIndex={-1} data-ouro-control="fixture" data-ouro-part="marked" style={{ padding: 8 }}>
        <div data-ouro-chart-tooltip="" role="status">Another control</div>
      </div>
      <button type="button" data-ouro-control="fixture" data-ouro-part="blocked" style={{ pointerEvents: "none" }}>Blocked</button>
    </div>
  );
}

let focusMisses = 0;
/**
 * A button that refuses the first two times it is focused by anything but a pointer press, then takes focus: a key's focus
 * missed once, which must not stop the sweep pressing the keys after it. A press's own focus comes between its pointerdown
 * and pointerup, so no timing decides which focus is the press's, however slow the runner.
 */
function FocusMissOnce() {
  const pressing = useRef(false);
  return (
    <button type="button" data-ouro-control="fixture" data-ouro-part="miss"
      onPointerDown={() => { pressing.current = true; }}
      // A press leaves it unfocused (Chromium focuses a pressed button, WebKit does not), so the first key's focus is a
      // focus of its own in both engines, the one it refuses.
      onPointerUp={(event) => {
        pressing.current = false;
        event.currentTarget.blur();
      }}
      onPointerCancel={() => { pressing.current = false; }}
      onFocus={(event) => {
        if (pressing.current || focusMisses >= 2) return;
        focusMisses++;
        event.currentTarget.blur();
      }}>
      Miss once
    </button>
  );
}

/** A control in plain sight that a layer covers: no pointer reaches it, and the sweep says so. */
function Covered() {
  return (
    <div style={{ position: "relative", width: 160, height: 60 }}>
      <button type="button" style={{ width: 120, height: 40 }}>Covered</button>
      <div style={{ position: "absolute", inset: 0, background: "var(--background)" }} />
    </div>
  );
}

/** Dismiss takes Keep away, as a prompt's "Not now" takes its other button: the sweep renders the story afresh to reach it. */
function Dismissed() {
  const [shown, setShown] = useState(true);
  return shown ? (
    <div>
      <button type="button" onClick={() => setShown(false)}>Dismiss</button>
      <button type="button">Keep</button>
    </div>
  ) : <p>Dismissed</p>;
}

/** A menu trigger with a focus guard beside it while open, as Base UI's are: the guard does not rename the trigger. */
function Guarded({ covers }: { covers: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      {open && <span data-base-ui-focus-guard="" tabIndex={0} aria-hidden="true" style={visuallyHidden} />}
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>Menu</button>
      {open && (
        <div role="menu" style={covers ? { position: "fixed", inset: 0, background: "var(--background)" } : undefined}>
          <button type="button" role="menuitem" onClick={() => setOpen(false)}>Choose</button>
        </div>
      )}
    </div>
  );
}

/** A label that shows 600ms after the pointer rests on its trigger, then fades in, as a tooltip does. */
function DelayedOpen() {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div>
      <button type="button" onPointerEnter={() => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(true), 600); }}
        onPointerLeave={() => { clearTimeout(timer.current); setOpen(false); }}>Hover me</button>
      <span role="tooltip" style={{ display: "inline-block", opacity: open ? 1 : 0, transition: "opacity 150ms ease" }}>A label</span>
    </div>
  );
}

/** A bar that steps forward every 200ms with a 300ms transition, for as long as it shows, as a route's progress bar trickles. */
function Trickle() {
  const [value, setValue] = useState(0.1);
  useEffect(() => {
    const timer = setInterval(() => setValue((current) => current + (0.9 - current) * 0.2), 200);
    return () => clearInterval(timer);
  }, []);
  return (
    <div style={{ width: 200, height: 4, background: "var(--muted)" }}>
      <div style={{ height: "100%", background: "var(--primary)", transformOrigin: "left", transform: `scaleX(${value})`, transition: "transform 300ms ease" }} />
    </div>
  );
}

/** A control only its play function reveals, through a button no one sees, as a story's play brings it to the state it shows. */
function Revealed() {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <button type="button" data-feel-reveal="" hidden onClick={() => setShown(true)}>Reveal</button>
      {shown && <button type="button">Revealed</button>}
    </div>
  );
}

/** `count` alike parts, each in a cell of its own, as a picker's emoji are: a catalogue past 12, which the sweep samples. */
function AlikeList({ count, jumpAt, opensAt }: { count: number; jumpAt?: number; opensAt?: number }) {
  const [open, setOpen] = useState(false);
  const pressed = (n: number, button: HTMLElement) => {
    if (n + 1 === jumpAt) jump(button);
    if (n + 1 === opensAt) setOpen(true);
  };
  return (
    <div data-ouro="fixture-grid" style={{ display: "flex", flexWrap: "wrap" }}>
      {Array.from({ length: count }, (_, n) => (
        <div key={n}>
          <button type="button" data-ouro-control="fixture" data-ouro-part="item" onClick={(event) => pressed(n, event.currentTarget)}>Item {n + 1}</button>
        </div>
      ))}
      {/* With `opensAt`, that item opens details of its own, past the catalogue's first ones. */}
      {open && <button type="button" onClick={() => setOpen(false)}>Close details</button>}
    </div>
  );
}

/**
 * A find field over a list of 14 alike buttons, whose Enter shows a status line above the list and draws 14 more, as a
 * long conversation's find draws the rows it jumps to: they show up while the sweep presses the field's keys, after its
 * presses' look, under the list's new place.
 */
function KeyDraws() {
  const [found, setFound] = useState(false);
  return (
    <div>
      <input aria-label="Find" onKeyDown={(event) => event.key === "Enter" && setFound(true)} />
      {found && <span role="status">Found</span>}
      <div data-ouro="fixture-grid" style={{ display: "flex", flexWrap: "wrap" }}>
        {Array.from({ length: found ? 28 : 14 }, (_, n) => (
          <div key={n}>
            <button type="button" data-ouro-control="fixture" data-ouro-part="item">Item {n + 1}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * `count` alike rows that show from row `first` on when they mount, then draw the rows above it, one every second frame, as
 * a long conversation fills in the rows above the one it opens at: each row slides down a place as each row above it comes.
 */
function FillsUpward({ count, first }: { count: number; first: number }) {
  const [from, setFrom] = useState(first);
  useEffect(() => {
    let frames = 0;
    let left = first;
    let next = 0;
    const step = () => {
      frames += 1;
      if (frames % 2 === 0) setFrom((left -= 1));
      if (left > 0) next = requestAnimationFrame(step);
    };
    next = requestAnimationFrame(step);
    return () => cancelAnimationFrame(next);
  }, [first]);
  return (
    <div data-ouro="fixture-grid" style={{ display: "flex", flexWrap: "wrap" }}>
      {Array.from({ length: count - from }, (_, n) => (
        <div key={from + n}>
          <button type="button" data-ouro-control="fixture" data-ouro-part="item">Row {from + n + 1}</button>
        </div>
      ))}
    </div>
  );
}

/**
 * A Clear button over 18 rows that mount as their last 2 and fill in upward: Clear takes the rows away, so the sweep renders
 * the story afresh to reach each, and the rows fill in again there.
 */
function FillsAfterReset() {
  const [cleared, setCleared] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setCleared(true)}>Clear</button>
      {!cleared && <FillsUpward count={18} first={16} />}
    </div>
  );
}

/**
 * A Show button whose panel holds a Hide button over 16 rows that mount as their last 2 and fill in upward each time the
 * panel opens: Hide closes the panel, so the sweep presses Show again to reach each row, and the rows fill in again after it.
 * A Ready button comes a few frames after the story mounts, so the page draws of its own accord after its first paint.
 */
function FillsAfterPress() {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let next = requestAnimationFrame(() => (next = requestAnimationFrame(() => (next = requestAnimationFrame(() => setReady(true))))));
    return () => cancelAnimationFrame(next);
  }, []);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((now) => !now)}>Show</button>
      {open && (
        <div>
          <button type="button" onClick={() => setOpen(false)}>Hide</button>
          <FillsUpward count={16} first={14} />
        </div>
      )}
      {ready && <button type="button">Ready</button>}
    </div>
  );
}

/**
 * A button, held moving for 800 ms after it mounts, over a list that draws its 14 alike rows a frame at a time from two frames
 * after it mounts, as a long conversation draws the rows past its view after its first paint.
 */
function DrawsLate() {
  const [count, setCount] = useState(0);
  const [moving, setMoving] = useState(true);
  useEffect(() => {
    let drawn = 0;
    let next = 0;
    const step = () => {
      drawn += 1;
      setCount(drawn);
      if (drawn < 14) next = requestAnimationFrame(step);
    };
    next = requestAnimationFrame(() => (next = requestAnimationFrame(step)));
    const still = setTimeout(() => setMoving(false), 800);
    return () => {
      cancelAnimationFrame(next);
      clearTimeout(still);
    };
  }, []);
  return (
    <div>
      <div data-ouro-moving={moving ? "" : undefined}>
        <button type="button">Open</button>
      </div>
      <AlikeList count={count} />
    </div>
  );
}

/**
 * A button over a list that draws 14 alike rows at the pointer's first move, after the sweep's first look, and takes them
 * away at the button's first press: rows no step revealed, gone before the sweep's last look.
 */
function DrawnBetweenLooks() {
  const [phase, setPhase] = useState<"none" | "drawn" | "gone">("none");
  useEffect(() => {
    const draw = () => flushSync(() => setPhase((now) => (now === "none" ? "drawn" : now)));
    window.addEventListener("pointermove", draw);
    return () => window.removeEventListener("pointermove", draw);
  }, []);
  return (
    <div>
      <button type="button" onClick={() => setPhase("gone")}>Open</button>
      {phase === "drawn" && <AlikeList count={14} />}
    </div>
  );
}

/**
 * A Jump button over the first 10 rows of 30, each row in a slot that says which row it holds, as a MessageList's slot
 * does: Jump draws rows 21 to 30 in the slots that held rows 1 to 10, as a long list draws the rows a jump brings into view.
 */
function SlotsTakenOver() {
  const [from, setFrom] = useState(0);
  return (
    <div>
      <button type="button" onClick={() => setFrom(20)}>Jump</button>
      <div data-ouro="fixture-list">
        {Array.from({ length: 10 }, (_, n) => (
          <div key={from + n} data-ouro-message-list-slot={`.$${from + n}`} style={{ display: "contents" }}>
            <button type="button" data-ouro-control="fixture" data-ouro-part="item">Row {from + n + 1}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The same with a windowed ConversationList's rows: each row's place in the list (`aria-posinset`) and its conversation's
 * id (`data-chat-id`) on the button in it.
 */
function ChatRowsTakenOver() {
  const [from, setFrom] = useState(0);
  return (
    <div>
      <button type="button" onClick={() => setFrom(20)}>Jump</button>
      <ul data-ouro="fixture-list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {Array.from({ length: 10 }, (_, n) => (
          <li key={from + n} aria-posinset={from + n + 1} aria-setsize={30}>
            <button type="button" data-ouro-control="fixture" data-ouro-part="item" data-chat-id={`chat-${from + n}`}>Chat {from + n + 1}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 10 rows in a scroller that holds its reader's place at the top, as a MessageList holds it against a scroll it did not
 * make: a scroll to a place more than 50 px down that it has not taken back before is taken back to the top two frames
 * later, and the same scroll again is let through, as a person who scrolls there again means it. So the scroll that brings
 * a row past the second into view is taken back while the sweep waits for the row to rest, and leaves the row below the
 * scroller, clipped, over the story's padding.
 */
function HoldsItsPlace() {
  const scroller = useRef<HTMLDivElement>(null);
  const own = useRef(false);
  const taken = useRef(new Set<number>());
  const onScroll = () => {
    const element = scroller.current!;
    const top = Math.round(element.scrollTop);
    if (own.current) {
      own.current = false;
      return;
    }
    if (top <= 50 || taken.current.has(top)) return;
    taken.current.add(top);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      own.current = true;
      element.scrollTo({ top: 0, behavior: "instant" });
    }));
  };
  return (
    <div style={{ paddingBlock: 200 }}>
      <div ref={scroller} data-ouro="fixture-scroller" onScroll={onScroll} style={{ height: 120, width: 160, overflowY: "auto" }}>
        {Array.from({ length: 10 }, (_, n) => (
          <div key={n} style={{ height: 80 }}>
            <button type="button" data-ouro-control="fixture" data-ouro-part="item" style={{ height: 80, width: "100%" }}>Row {n + 1}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 14 alike buttons, each of whose Tab draws one more, as a long list draws the next row a key scrolls to: more of a kind
 * the sweep already sampled, which it leaves to that sample.
 */
function KeyMore() {
  const [count, setCount] = useState(14);
  return (
    <div data-ouro="fixture-grid" style={{ display: "flex", flexWrap: "wrap" }}>
      {Array.from({ length: count }, (_, n) => (
        <div key={n}>
          <button type="button" data-ouro-control="fixture" data-ouro-part="item" onKeyDown={(event) => event.key === "Tab" && setCount((drawn) => drawn + 1)}>Item {n + 1}</button>
        </div>
      ))}
    </div>
  );
}

/**
 * 14 alike rows, each of whose pointer presses draws 8 more at the list's end, up to 120, as pressing a long conversation's
 * rows scrolls it and draws the rows it scrolls to, over a Latest button after the list: the rows the presses reveal pass
 * the sweep's 100-control discovery cap before it reaches that button, which its first look found.
 */
function RevealsPastCap() {
  const [count, setCount] = useState(14);
  return (
    <div>
      <div data-ouro="fixture-grid" style={{ display: "flex", flexWrap: "wrap" }}>
        {Array.from({ length: count }, (_, n) => (
          <div key={n}>
            {/* Only a pointer's press draws more (a key's click has no detail), so every row drawn is one a press revealed. */}
            <button type="button" data-ouro-control="fixture" data-ouro-part="item" onClick={(event) => event.detail > 0 && setCount((drawn) => Math.min(drawn + 8, 120))}>Item {n + 1}</button>
          </div>
        ))}
      </div>
      <button type="button" data-ouro-control="fixture" data-ouro-part="latest">Latest</button>
    </div>
  );
}

/**
 * A column of alike rows that slides down by one row the first time the pointer comes onto a row past the first three,
 * as a list settling under the pointer does, so a press aimed at that row lands on the row above it.
 */
function SlidesUnderPointer() {
  const [slid, setSlid] = useState(false);
  return (
    <div data-ouro="fixture-grid" style={{ paddingTop: slid ? 40 : 0 }}>
      {Array.from({ length: 14 }, (_, n) => (
        <div key={n} style={{ height: 40 }}>
          <button type="button" data-ouro-control="fixture" data-ouro-part="item" style={{ height: 40 }} onPointerEnter={() => { if (n >= 4) setSlid(true); }}>Item {n + 1}</button>
        </div>
      ))}
    </div>
  );
}

/**
 * A column of alike rows where a transient cover (a shield a press removes) sits over one row past the first three, so the
 * first press at that row goes to the cover and the row, still at the same point, takes the next.
 */
function CoveredOnce() {
  const [covered, setCovered] = useState(true);
  return (
    <div data-ouro="fixture-grid" style={{ position: "relative" }}>
      {Array.from({ length: 14 }, (_, n) => (
        <div key={n} style={{ height: 40, position: "relative" }}>
          <button type="button" data-ouro-control="fixture" data-ouro-part="item" style={{ height: 40 }}>Item {n + 1}</button>
          {n === 6 && covered ? <div data-test-harness style={{ position: "absolute", inset: 0 }} onPointerDown={() => setCovered(false)} /> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * A focusable scroller whose middle is a thumbnail that opens a viewer over the page, as a message list's attachment does:
 * a press at the scroller's middle opens the viewer, so the sweep presses the scroller in the gap beside the thumbnail.
 */
function ScrollerWithViewer() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div data-ouro="fixture-scroller" data-ouro-control="fixture-scroller" data-ouro-part="scroller" tabIndex={0} style={{ width: 240, height: 160, overflowY: "auto", padding: 40 }}>
        <button type="button" data-ouro-control="fixture-scroller" data-ouro-part="thumbnail" aria-haspopup="dialog" style={{ width: 160, height: 80 }} onClick={() => setOpen(true)}>Thumbnail</button>
        <div style={{ height: 200 }} />
      </div>
      {open ? (
        <div data-test-harness role="dialog" aria-label="Viewer" style={{ position: "fixed", inset: 0, background: "rgb(0 0 0 / 0.5)" }} onClick={() => setOpen(false)}>
          <button type="button" data-test-harness autoFocus onKeyDown={(event) => event.stopPropagation()}>Viewer</button>
        </div>
      ) : null}
    </div>
  );
}

/** A button that opens a viewer on Enter alone, so only its keys reveal the viewer's button. */
function KeyOpensViewer() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        data-ouro-control="fixture-key-opener"
        data-ouro-part="opener"
        aria-haspopup="dialog"
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        Opener
      </button>
      {open ? (
        <div data-test-harness role="dialog" aria-label="Viewer" style={{ position: "fixed", inset: 0, background: "rgb(0 0 0 / 0.5)" }}>
          <button type="button" data-test-harness autoFocus onClick={() => setOpen(false)}>Close viewer</button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Rows whose alike buttons each open a menu of the same commands, as a reorderable list's handles do; each command closes
 * its menu.
 */
function RowMenus() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul data-ouro="fixture-rows" style={{ listStyle: "none", padding: 0, margin: 0 }}>
      {[0, 1, 2, 3, 4].map((row) => (
        <li key={row}>
          <button type="button" data-ouro-control="fixture-rows" data-ouro-part="trigger" aria-haspopup="menu" aria-expanded={open === row} onClick={() => setOpen(open === row ? null : row)}>Row {row + 1}</button>
          {open === row && (
            <div role="menu">
              {["Up", "Down"].map((command) => <button key={command} type="button" role="menuitem" onClick={() => setOpen(null)}>{command}</button>)}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * A button that opens six alike choices, drawn by another component as a picker's emoji are (each carries a component root
 * of its own), and each closes the choices on its press, as a picker's emoji close it. With `menu`, they are a menu's
 * items, each a command of its own.
 */
function ClosingChoices({ menu = false, count = 6 }: { menu?: boolean; count?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-ouro="fixture-picker">
      <button type="button" onClick={() => setOpen(true)}>Open choices</button>
      {open && (
        <div role={menu ? "menu" : undefined}>
          {Array.from({ length: count }, (_, n) => (
            <span key={n}><button type="button" role={menu ? "menuitem" : undefined} data-ouro="fixture-badge" data-ouro-control="fixture-picker" data-ouro-part="choice" onClick={() => setOpen(false)}>Choice {n + 1}</button></span>
          ))}
        </div>
      )}
    </div>
  );
}

/** A choice closes its popup, then either covers its trigger or fails to reappear when the trigger is pressed again. */
function ReplayFailure({ cover }: { cover: boolean }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div style={{ position: "relative", width: "max-content" }}>
      <button type="button" data-ouro-control="replay" data-ouro-part="trigger" onClick={() => setOpen(true)}>Open</button>
      {failed && cover && <div data-fixture="replay-cover" style={{ position: "absolute", inset: 0 }} />}
      {open && (!failed || cover) && (
        <button type="button" data-ouro-control="replay" data-ouro-part="choice" onClick={() => { setOpen(false); setFailed(true); }}>Choice</button>
      )}
    </div>
  );
}

/**
 * Marks an element settling, then moves it 40px in one frame: a settle that jumps. It moves back on the next jump, or
 * with `onward`, 40px further, so two jumps in one frame still move it.
 */
function jump(element: HTMLElement, onward = false) {
  element.setAttribute("data-ouro-settling", "");
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const x = onward ? Number(element.dataset["feelX"] ?? 0) + 40 : element.style.transform ? 0 : 40;
    element.dataset["feelX"] = String(x);
    element.style.transform = x ? `translateX(${x}px)` : "";
    element.removeAttribute("data-ouro-settling");
  }));
}

/** A chart's plot: an SVG element that takes focus and has a role. */
function SvgControl() {
  return (
    <svg role="application" aria-label="Plot" tabIndex={0} width={160} height={60}>
      <rect width={160} height={60} fill="var(--muted)" />
    </svg>
  );
}

/** Base UI's Menu, its popup fading in and out, so a quick close and open leaves it marked closing for a frame. */
function BaseMenu() {
  return (
    <>
      <style>{".feel-menu-popup { transition: opacity 150ms ease; background: var(--background) } .feel-menu-popup[data-starting-style], .feel-menu-popup[data-ending-style] { opacity: 0 }"}</style>
      <BaseUiMenu.Root>
        <BaseUiMenu.Trigger>Actions</BaseUiMenu.Trigger>
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner sideOffset={4}>
            <BaseUiMenu.Popup className="feel-menu-popup">
              {["Rename", "Duplicate", "Archive", "Delete"].map((label) => <BaseUiMenu.Item key={label} closeOnClick={false}>{label}</BaseUiMenu.Item>)}
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
    </>
  );
}

/** A menu trigger that says it opened, and opens nothing. */
function EmptyMenu() {
  const [open, setOpen] = useState(false);
  return <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>Opens nothing</button>;
}

/**
 * A button that says it has a popup only while it is open, as a calendar event does once its details show, and whose
 * popup shows no control: opening it shows nothing to visit, which the sweep says rather than dropping it silently.
 */
function LateEmptyPopup() {
  const [open, setOpen] = useState(false);
  return <button type="button" aria-haspopup={open ? "dialog" : undefined} aria-expanded={open} onClick={() => setOpen((value) => !value)}>Details</button>;
}

/**
 * A modal whose backdrop covers its trigger, and a press on the backdrop closes it, again while it is closing. With
 * `jump`, each press throws the panel 40px further in one frame while it is marked settling, as a close that cuts an
 * opening short can. (The sweep's second and third presses both land on the backdrop within a frame, and a press ends
 * any settle before it, so the probe watches the last press's settle, over which the panel moves 80px in one frame.)
 */
function Modal({ jump: jumps, hides = false }: { jump: boolean; hides?: boolean }) {
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const close = () => {
    if (jumps && panel.current) jump(panel.current, true);
    setPhase("closing");
    // The panel stays a moment, so a settle it started is watched to rest before it goes.
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPhase("closed"), 500);
  };
  return (
    <div>
      {/* With `hides`, the page behind is hidden from assistive technology while the modal shows, as Base UI's modal does. */}
      <div aria-hidden={hides && phase !== "closed" ? true : undefined}>
        <button type="button" onClick={() => setPhase("open")}>Open dialog</button>
      </div>
      {phase !== "closed" && (
        <div style={{ position: "fixed", inset: 0, background: "color-mix(in oklab, var(--foreground) 20%, transparent)" }} onClick={close}>
          <div ref={panel} role="dialog" aria-label="Dialog" style={{ position: "absolute", insetInlineStart: 300, top: 200, width: 200, height: 100, background: "var(--background)" }} onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

/**
 * Two buttons that each open their own sheet in the body, in the same spot; opening one while the other shows sends the
 * other away, playing its exit (`data-ending-style`) beside the new one for `leaveMs`, as Base UI's sheets do. A sheet's
 * own button is hidden from the rest of the page while its sheet shows, as a modal sheet hides what is behind it.
 */
function TwoSheets({ leaveMs }: { leaveMs: number }) {
  const [open, setOpen] = useState<"a" | "b" | null>(null);
  const [leaving, setLeaving] = useState<"a" | "b" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (next: "a" | "b" | null) => {
    if (open && open !== next && leaveMs > 0) {
      setLeaving(open);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setLeaving(null), leaveMs);
    }
    setOpen(next);
  };
  const sheet = (id: "a" | "b", ending: boolean) => createPortal(
    <div key={id} data-ending-style={ending ? "" : undefined} style={{ position: "fixed", insetInlineStart: 300, top: 200 }}>
      <div role="dialog" aria-label={`Sheet ${id}`}>
        <button type="button" onClick={() => show(null)}>Close</button>
      </div>
    </div>,
    document.body,
  );
  return (
    <div>
      {(["a", "b"] as const).map((id) => (
        <button key={id} type="button" aria-haspopup="dialog" aria-expanded={open === id} aria-hidden={open === id ? true : undefined} onClick={() => show(open === id ? null : id)}>Open {id}</button>
      ))}
      {leaving && leaving !== open && sheet(leaving, true)}
      {open && sheet(open, false)}
    </div>
  );
}

/**
 * Two triggers sharing one dialog portal (as `time-grid/BackgroundEvents`'s popover does): closing the
 * dialog leaves the portal in `data-ending-style` for 1500 ms before unmounting, so pressing the second
 * trigger immediately cancels the exit and reuses the same DOM elements under the second trigger's
 * `aria-expanded="true"`.
 */
function ReusedOwnedPopup() {
  const [open, setOpen] = useState<"a" | "b" | null>(null);
  const [mounted, setMounted] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const show = (next: "a" | "b" | null) => {
    clearTimeout(timer.current);
    if (next !== null) {
      setMounted(true);
      setOpen(next);
    } else {
      setOpen(null);
      timer.current = setTimeout(() => setMounted(false), 1500);
    }
  };
  return (
    <div>
      {(["a", "b"] as const).map((id) => (
        <button key={id} type="button" aria-haspopup="dialog" aria-expanded={open === id} onClick={() => show(open === id ? null : id)}>
          Event {id}
        </button>
      ))}
      {mounted && createPortal(
        <div data-ending-style={open === null ? "" : undefined} style={{ position: "fixed", insetInlineStart: 300, top: 200 }}>
          <div role="dialog" aria-label={open ? `Event ${open}` : "Closing"}>
            <button type="button" onClick={() => show(null)}>Close</button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * A 14-item catalogue in a gapped scroller where Space on the 3rd item starts a multi-frame scroll right
 * before the 4th item's catalogue quick press (as Chromium's smooth PageDown scroll does in `thread-rail/LongThread`).
 */
function CatalogueScrolls() {
  const scroller = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const drift = () => {
    let remaining = 10;
    const step = () => {
      if (scroller.current) scroller.current.scrollTop += 5;
      if (--remaining > 0) raf.current = requestAnimationFrame(step);
    };
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(step);
  };
  return (
    <div data-ouro="fixture-scroll" ref={scroller} style={{ height: 220, overflowY: "auto" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 24, padding: 16 }}>
        {Array.from({ length: 14 }, (_, index) => (
          <button
            key={index}
            type="button"
            data-ouro-control="fixture-scroll"
            data-ouro-part="item"
            style={{ height: 24, flexShrink: 0 }}
            onKeyDown={(event) => {
              if (index === 2 && event.key === " ") {
                event.preventDefault();
                drift();
              }
            }}
          >
            Item {index + 1}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * A button that opens a panel in the body which closes on its own a moment later, as a popup that goes while the sweep
 * judges its control: its Close button, gone from the page, is no visually hidden control.
 */
function ClosesItself() {
  const [open, setOpen] = useState(0);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(0), 80);
    return () => clearTimeout(timer);
  }, [open]);
  return (
    <div>
      <button type="button" onClick={() => setOpen((count) => count + 1)}>Open panel</button>
      {open > 0 && createPortal(
        <div style={{ position: "fixed", insetInlineStart: 300, top: 200, overflow: "hidden" }}>
          <button type="button" onClick={() => setOpen(0)}>Close</button>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * Three items sharing one action bar, drawn in the item the pointer last came into, as a message list's is. Its Done
 * takes the bar away, and the bar comes back only when the pointer comes into an item again, 600ms later, as on a slow
 * runner; the first time, it shows at once.
 */
function HoverBar() {
  const [shown, setShown] = useState<number | null>(null);
  const first = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const enter = (item: number) => {
    clearTimeout(timer.current);
    if (first.current) {
      first.current = false;
      setShown(item);
      return;
    }
    timer.current = setTimeout(() => setShown(item), 600);
  };
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      {[0, 1, 2].map((item) => (
        <li key={item} tabIndex={0} onPointerEnter={() => enter(item)} style={{ height: 80, position: "relative" }}>
          Item {item}
          {shown === item && <button type="button" style={{ position: "absolute", insetInlineEnd: 8, top: 8 }} onClick={() => setShown(null)}>Done</button>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Items with an action bar that a hover shows, as a message list's is: pressing an item selects it and hides the bar until
 * the pointer comes into an item again. The bar's More opens a menu whose choices close it.
 */
function BarMenu() {
  const [over, setOver] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 360 }}>
      {[0, 1].map((item) => (
        <li key={item} tabIndex={0} onPointerEnter={() => setOver(item)} onClick={(event) => { if (event.target === event.currentTarget) setOver(null); }} style={{ height: 80, position: "relative" }}>
          Item {item}
          {over === item && (
            <span style={{ position: "absolute", insetInlineEnd: 8, top: 8 }}>
              <button type="button" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>More</button>
              {menu && (
                <span role="menu" style={{ display: "flex", flexDirection: "column" }}>
                  {["Pin", "Mark unread"].map((label) => <button key={label} type="button" role="menuitem" onClick={() => setMenu(false)}>{label}</button>)}
                </span>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * A button whose press, or Enter or Space, opens a modal that hides the page behind it, as a lightbox's thumbnail does;
 * Escape closes it and hands focus back to the button.
 */
function ModalEscape() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      requestAnimationFrame(() => trigger.current?.focus());
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div>
      <div aria-hidden={open ? true : undefined}>
        <button ref={trigger} type="button" onClick={() => setOpen(true)}>Open picture</button>
      </div>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="Picture" style={{ position: "fixed", inset: 0, background: "color-mix(in oklab, var(--foreground) 20%, transparent)" }} />
      )}
    </div>
  );
}

/** Whether a stuck modal was opened: it stays open through a fresh render of the story, as a page's own state does. */
let stuckOpened = false;

/** A modal that hides the trigger, closes on Escape over 2.5 s of fade, or (`stuck`) ignores Escape and stays open through a fresh render. */
function SlowModalEscape({ stuck }: { stuck: boolean }) {
  const [state, setState] = useState<"closed" | "open" | "closing">(stuck && stuckOpened ? "open" : "closed");
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (state !== "open" || stuck) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setState("closing");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [state, stuck]);
  return (
    <div>
      <div aria-hidden={state === "closed" ? undefined : true}>
        <button ref={trigger} type="button" onClick={() => { stuckOpened = stuck; setState("open"); }}>Open picture</button>
      </div>
      {state !== "closed" && (
        <div role="dialog" aria-modal="true" aria-label="Picture"
          style={{ position: "fixed", inset: 0, background: "color-mix(in oklab, var(--foreground) 20%, transparent)", opacity: state === "open" ? 1 : 0, transition: "opacity 2500ms linear" }}
          onTransitionEnd={() => { setState("closed"); requestAnimationFrame(() => trigger.current?.focus()); }} />
      )}
    </div>
  );
}

/**
 * Two buttons that each open a panel in the body, from their own side, in place of any panel open: its Close button is
 * one name, found by each.
 */
function SameDoorTwice() {
  const [side, setSide] = useState<"start" | "end" | null>(null);
  return (
    <div>
      <button type="button" onClick={() => setSide("start")}>Open from the start</button>
      <button type="button" onClick={() => setSide("end")}>Open from the end</button>
      {side && createPortal(
        <div key={side} data-side={side} style={{ position: "fixed", insetInlineStart: 300, top: 200 }}>
          <button type="button" onClick={() => setSide(null)}>Close</button>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** A button that adds a row above itself, so each press pushes it down from under the pointer. */
function GrowsAbove() {
  const [rows, setRows] = useState(0);
  return (
    <div>
      {Array.from({ length: rows }, (_, n) => <div key={n}><button type="button" style={{ height: 40 }}>Row {n + 1}</button></div>)}
      <button type="button" style={{ height: 40 }} onClick={() => setRows((count) => count + 1)}>Add a row</button>
    </div>
  );
}

/**
 * Four alike boxes, and a button below them that adds another, which grows in over 200 ms as a checklist's row does: each
 * press carries the button down a little each frame, under the pointer a moment after the press and gone from under it by
 * the next. Under reduced motion a row appears at once.
 */
function GrowsIn() {
  const [rows, setRows] = useState(4);
  const [ticked, setTicked] = useState<number[]>([]);
  return (
    <div data-ouro="fixture-list">
      <style>{".fixture-grows-in { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 200ms cubic-bezier(0.23, 1, 0.32, 1); } @starting-style { .fixture-grows-in { grid-template-rows: 0fr; } } @media (prefers-reduced-motion: reduce) { .fixture-grows-in { transition: none; } }"}</style>
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="fixture-grows-in">
          <div style={{ minHeight: 0, overflow: "hidden" }}>
            <button type="button" aria-pressed={ticked.includes(n)} data-ouro-control="fixture-list" data-ouro-part="box" style={{ height: 48 }}
              onClick={() => setTicked((list) => (list.includes(n) ? list.filter((m) => m !== n) : [...list, n]))}>Item {n + 1}</button>
          </div>
        </div>
      ))}
      <button type="button" style={{ height: 32 }} onClick={() => setRows((count) => count + 1)}>Add an item</button>
    </div>
  );
}

/** A native button that hands focus away whenever it gets it. */
function StealsFocus() {
  return <button type="button" onFocus={(event) => event.currentTarget.blur()}>Refuses focus</button>;
}

/**
 * A trigger whose menu puts focus in its search two frames after it opens, unless focus is in the menu already, as a
 * filterable Base UI menu does, and whose list hands focus back to the search when focus comes to it from there: once the
 * menu has opened, no key reaches the list. A press on the list chooses, which closes the menu.
 */
function SearchFocusesLate() {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => {
        if (!menu.current?.contains(document.activeElement)) search.current?.focus();
      });
    });
    return () => cancelAnimationFrame(id);
  }, [open]);
  return (
    <div>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((value) => !value)}>Model</button>
      {open && (
        <div ref={menu} style={{ width: 200 }}>
          <input ref={search} aria-label="Search models" />
          <div role="menu" tabIndex={-1} data-ouro-control="fixture" data-ouro-part="list" style={{ padding: 8 }}
            onClick={() => setOpen(false)}
            onFocus={(event) => {
              if (event.target === event.currentTarget && event.relatedTarget === search.current) search.current?.focus();
            }}>
            <span>Sonnet</span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A list that opens a viewer over the page when it is pressed, as a channel's photo opens a lightbox. The viewer hides the
 * page from the rest while it is open; its Close plays a 250 ms exit over the list (`data-ending-style`) and then gives
 * focus to the photo's thumbnail, whatever has focus by then, as a dialog with a return focus does. The list takes focus
 * only by script, so a control focused during that exit loses focus to the thumbnail when it ends.
 */
function ViewerReturnsFocus() {
  const [shown, setShown] = useState<"closed" | "open" | "leaving">("closed");
  const viewer = useRef<HTMLDivElement>(null);
  const thumbnail = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (shown !== "leaving") return;
    const exit = viewer.current!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250 });
    exit.onfinish = () => {
      flushSync(() => setShown("closed"));
      thumbnail.current?.focus();
    };
    return () => exit.cancel();
  }, [shown]);
  return (
    <div>
      <div inert={shown === "open"}>
        <div role="region" aria-label="Channel" tabIndex={-1} data-ouro-control="fixture" data-ouro-part="list" style={{ width: 240, height: 120, padding: 40 }}
          onClick={(event) => event.target === event.currentTarget && setShown("open")}>
          <button ref={thumbnail} type="button" onClick={() => setShown("open")}>Photo</button>
        </div>
      </div>
      {shown !== "closed" && (
        <div ref={viewer} data-ending-style={shown === "leaving" ? "" : undefined} style={{ position: "fixed", inset: 0, background: "rgb(0 0 0 / 0.5)" }}>
          <button type="button" data-ouro-control="fixture" data-ouro-part="close" onClick={() => setShown("leaving")}>Close</button>
        </div>
      )}
    </div>
  );
}

// A live region the page makes once and keeps, as an announcer does; the sweep's fresh render takes it out of the body.
let live: HTMLElement | undefined;

/** A popup in the body, beside the page's live region, whose two choices are gone once either is used, until a fresh render. */
function PortalBesideLiveRegion() {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => {
        if (!live) document.body.append(live = Object.assign(document.createElement("div"), { ariaLive: "polite" }));
        setOpen((value) => !value);
      }}>Open</button>
      {open && createPortal(
        <div>{!used && ["First", "Second"].map((label) => <button key={label} type="button" onClick={() => setUsed(true)}>{label}</button>)}</div>,
        document.body,
      )}
    </div>
  );
}

/** A panel that slides up from below the window over 500ms, with its button at the bottom. */
function SlideIn() {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => {
        setOpen(!open);
        setShown(false);
        if (!open) requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      }}>Open panel</button>
      {open && (
        <div style={{ position: "fixed", insetInline: 0, bottom: 0, height: 160, background: "var(--background)", transform: shown ? "translateY(0)" : "translateY(100%)", transition: "transform 500ms ease" }}>
          <button type="button" style={{ position: "absolute", bottom: 8, insetInlineStart: 8 }} onClick={() => setOpen(false)}>Close panel</button>
        </div>
      )}
    </div>
  );
}

/**
 * A panel that slides up over 600ms, as a sheet does, whose every choice closes it: each choice after the first is reached
 * by opening the panel again, and is in the window while the panel still slides.
 */
function ReopenSlide() {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const toggle = (next: boolean) => {
    setOpen(next);
    setShown(false);
    if (next) requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
  };
  return (
    <div>
      <button type="button" onClick={() => toggle(!open)}>Open choices</button>
      {open && (
        <div style={{ position: "fixed", insetInline: 0, bottom: 0, height: 600, display: "flex", alignItems: "flex-start", gap: 8, padding: 8, background: "var(--background)", transform: shown ? "translateY(0)" : "translateY(100%)", transition: "transform 600ms linear" }}>
          {["A", "B", "C", "D"].map((choice) => <button key={choice} type="button" onClick={() => toggle(false)}>Choose {choice}</button>)}
        </div>
      )}
    </div>
  );
}

/**
 * Two buttons with tooltips in one group (the fixture page's OuroProvider): once one tooltip has shown, hovering the other
 * opens its tooltip at once, and a press closes it, so only a fresh hover that rests past the open delay shows one to visit.
 */
function TooltipGroup() {
  return (
    <div style={{ display: "flex", gap: 48, padding: 48 }}>
      <Tooltip content="First tip"><button type="button">First</button></Tooltip>
      <Tooltip content="Second tip"><button type="button">Second</button></Tooltip>
    </div>
  );
}

/**
 * One button with a tooltip and none beside it, so the tooltip opens only after its whole delay: the sweep's two quick
 * hovers end before it shows, as they do on a slow runner, and only a resting pointer shows it to visit.
 */
function TooltipLate() {
  return (
    <div style={{ padding: 48 }}>
      <Tooltip content="Late tip"><button type="button">Alone</button></Tooltip>
    </div>
  );
}

/**
 * A Send button whose press puts an off one in its place, under the pointer, as a composer's does once its message has
 * gone: the new button's tooltip says why. It opens only once the page hears that the pointer is on the new button, and
 * after its whole delay, as nothing else has just shown one.
 */
function TipTakesPlace() {
  const [sent, setSent] = useState(false);
  return (
    <div style={{ padding: 48 }}>
      {sent ? (
        <Tooltip content="Write a message first"><button type="button" aria-disabled="true">Send</button></Tooltip>
      ) : (
        <button type="button" onClick={() => setSent(true)}>Send</button>
      )}
    </div>
  );
}

/**
 * A menu trigger wrapped in a Tooltip (as a toolbar's More button is): its three presses leave the menu open
 * (`aria-expanded="true"`), while `Tooltip` keeps itself shut while its trigger's own popup is open. Resting on the
 * trigger closes the menu with Escape first so the tooltip can open and be visited in full before the menu's items.
 */
function TooltipOnMenuTrigger() {
  return (
    <div style={{ display: "flex", gap: 16, padding: 48 }}>
      <Tooltip content="First tip">
        <button type="button">First</button>
      </Tooltip>
      <BaseUiMenu.Root>
        <BaseUiMenu.Trigger
          render={
            <Tooltip content="More actions">
              <button type="button">More</button>
            </Tooltip>
          }
        />
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner sideOffset={4}>
            <BaseUiMenu.Popup style={{ background: "var(--popover)", border: "1px solid var(--border)", padding: 4 }}>
              <BaseUiMenu.Item>Copy</BaseUiMenu.Item>
              <BaseUiMenu.Item>Paste</BaseUiMenu.Item>
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
    </div>
  );
}

/**
 * An enabled tooltipped Quick button placed first in DOM order (so it is visited more than `GROUP_TIMEOUT` before the fourth
 * alike button is clicked) and visually after the row via flex `order`: pressing Add inserts a static badge before Quick
 * (shifting Quick's sibling index) and a fourth alike button directly to Quick's left. Pressing that fourth alike button
 * (capped to one press under the alike rule) removes it and slides the already-visited Quick button under the resting
 * pointer, where its tooltip opens only after its full `OPEN_DELAY` (as clicking a capped reaction in a reaction bar slides
 * a shifted quick button under the pointer after `GROUP_TIMEOUT` has elapsed). With `glide`, Quick glides there from well
 * to the right, as a reaction bar's buttons do, so nothing is under the pointer until the glide ends.
 */
function CappedTipTakesPlace({ glide = false }: { glide?: boolean }) {
  const [stage, setStage] = useState<"idle" | "added" | "removed">("idle");
  const quick = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (glide && stage === "removed") quick.current?.animate({ transform: ["translateX(300px)", "none"] }, { duration: 600, easing: "linear" });
  }, [glide, stage]);
  return (
    <div data-ouro="fixture-reactions" style={{ display: "flex", gap: 8, padding: 48 }}>
      {stage !== "idle" && <span style={{ order: 1 }}>Kept</span>}
      <Tooltip content="Slides under pointer">
        <button ref={quick} type="button" style={{ order: 3 }}>Quick</button>
      </Tooltip>
      {["One", "Two", "Three"].map((label) => (
        <button key={label} type="button" data-ouro-control="fixture-reactions" data-ouro-part="item" style={{ order: 1 }}>{label}</button>
      ))}
      {stage === "added" && (
        <button type="button" data-ouro-control="fixture-reactions" data-ouro-part="item" style={{ order: 2 }} onClick={() => setStage("removed")}>Four</button>
      )}
      {stage === "idle" && (
        <button type="button" style={{ order: 4 }} onClick={() => setStage("added")}>Add</button>
      )}
    </div>
  );
}

/**
 * A trigger whose portalled panel opens on hover, stays open while the pointer is on the trigger or panel, and closes on
 * leave with an exiting `pointer-events: none` state, as a navigation menu's hover-opened panel does once its close delay
 * elapses. A link inside closes the panel when pressed, so the next link is reached by hovering the trigger again; moving
 * to the page's corner (0, 0) before hovering the link leaves the menu and closes the panel under the pointer.
 */
function HoverPanel() {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const exit = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(exit.current), []);
  const enter = () => {
    clearTimeout(exit.current);
    setLeaving(false);
    setOpen(true);
  };
  const closeNow = () => {
    clearTimeout(exit.current);
    setOpen(false);
    setLeaving(false);
  };
  const leave = (event: { relatedTarget: EventTarget | null }) => {
    const next = event.relatedTarget as Node | null;
    if (trigger.current?.contains(next) || panel.current?.contains(next)) return;
    if (!open) return;
    setOpen(false);
    setLeaving(true);
    clearTimeout(exit.current);
    exit.current = setTimeout(() => setLeaving(false), 200);
  };
  return (
    <div data-ouro="fixture-nav">
      <button ref={trigger} type="button" data-ouro-control="fixture-nav" data-ouro-part="trigger" aria-expanded={open} aria-controls="hover-panel" onPointerEnter={enter} onPointerLeave={leave} onClick={() => (open ? closeNow() : enter())}>
        Topics
      </button>
      {(open || leaving) && createPortal(
        <div
          ref={panel}
          id="hover-panel"
          {...(leaving ? { "data-ending-style": "" } : {})}
          onPointerEnter={enter}
          onPointerLeave={leave}
          style={{
            position: "fixed",
            left: 24,
            top: 68,
            display: "grid",
            gap: 4,
            padding: 8,
            border: "1px solid var(--border)",
            background: "var(--popover)",
            pointerEvents: leaving ? "none" : "auto",
            opacity: leaving ? 0 : 1,
          }}
        >
          <button type="button" data-ouro-control="fixture-nav" data-ouro-part="panel-link" onClick={closeNow}>First</button>
          <button type="button" data-ouro-control="fixture-nav" data-ouro-part="panel-link" onClick={closeNow}>Second</button>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * Two cards stacked as a toaster stacks its toasts: the older card's Dismiss sits under the newer card until a pointer over
 * the stack fans it out, and the stack folds again when the pointer leaves it. A hover that goes out of the way first comes
 * back to a point the folding stack has left, as the second toast's close is left in a toaster.
 */
function FoldsWhenLeft() {
  const [open, setOpen] = useState(false);
  const card = { position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 16px", boxSizing: "border-box", border: "1px solid var(--border)", borderRadius: 12, background: "var(--popover)" } as const;
  return (
    <>
      <style>{".fixture-fold { transition: transform 300ms cubic-bezier(0.23, 1, 0.32, 1); } @media (prefers-reduced-motion: reduce) { .fixture-fold { transition: none; } }"}</style>
      <div onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)} style={{ position: "fixed", insetInlineEnd: 40, bottom: 40, width: 280, height: 64 }}>
        <div className="fixture-fold" style={{ ...card, transform: open ? "translateY(-76px)" : "translateY(-8px) scale(0.95)" }}>
          Older <button type="button">Dismiss</button>
        </div>
        <div style={{ ...card, zIndex: 1 }}>
          Newer <button type="button">Dismiss</button>
        </div>
      </div>
    </>
  );
}

/**
 * Three cards stacked at the top as a toaster at the top stacks its toasts: folded, the middle and back cards peek out below
 * the front one, and a pointer over the stack fans them out downward, the back card furthest. Each card moves itself, and the
 * middle card slides down over the point where the back card peeked out well before the back card has left it, as a stack of
 * toasts slides the second toast over the third. A hover that goes out of the way and comes back finds the middle card there
 * while the back card, still sliding, holds the point (#6267).
 */
function FanSlidesOver() {
  const [open, setOpen] = useState(false);
  const card = { position: "absolute", insetInline: 0, top: 0, height: 64, padding: "0 16px", boxSizing: "border-box", border: "1px solid var(--border)", borderRadius: 12, background: "var(--popover)", color: "inherit", font: "inherit", textAlign: "start" } as const;
  return (
    <>
      <style>{".fixture-slide-back { transition: transform 1200ms linear; } .fixture-slide-middle { transition: transform 150ms cubic-bezier(0.23, 1, 0.32, 1); } @media (prefers-reduced-motion: reduce) { .fixture-slide-back, .fixture-slide-middle { transition: none; } }"}</style>
      <div data-ouro="feel-fixture" onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)} style={{ position: "fixed", insetInlineEnd: 40, top: 40, width: 280, height: open ? 216 : 112 }}>
        <button type="button" className="fixture-slide-back" style={{ ...card, transform: `translateY(${open ? 152 : 48}px)` }}>Oldest</button>
        <button type="button" className="fixture-slide-middle" style={{ ...card, zIndex: 1, transform: `translateY(${open ? 76 : 24}px)` }}>Older</button>
        <button type="button" style={{ ...card, zIndex: 2 }}>Newest</button>
      </div>
    </>
  );
}

/**
 * A card that slides down its tray while a pointer is over the tray, and takes no press until its slide has ended: until then
 * a press goes through it to the tray, which holds another button too, as WebKit sends a press to the page under a toast in
 * the last frame of the toast's transition (#6267). The last 500 ms of its 900 ms slide move it under 1 px a frame, so a card judged at rest by its box
 * alone is pressed while its presses still go through.
 */
function LandsLate() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const card = ref.current!;
    const sliding = () => card.getAnimations().some((animation) => animation.playState === "running");
    card.style.pointerEvents = sliding() ? "none" : "";
    const land = () => {
      if (!sliding()) card.style.pointerEvents = "";
    };
    card.addEventListener("transitionend", land);
    card.addEventListener("transitioncancel", land);
    return () => {
      card.removeEventListener("transitionend", land);
      card.removeEventListener("transitioncancel", land);
    };
  }, [open]);
  return (
    <>
      <style>{".fixture-lands { transition: transform 900ms cubic-bezier(0.23, 1, 0.32, 1); } @media (prefers-reduced-motion: reduce) { .fixture-lands { transition: none; } }"}</style>
      <div data-ouro="feel-fixture" onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)} style={{ position: "fixed", insetInlineEnd: 40, top: 40, width: 280, height: 240 }}>
        <button ref={ref} type="button" className="fixture-lands" style={{ position: "absolute", insetInline: 0, top: 0, height: 64, padding: "0 16px", boxSizing: "border-box", border: "1px solid var(--border)", borderRadius: 12, background: "var(--popover)", color: "inherit", font: "inherit", textAlign: "start", transform: `translateY(${open ? 120 : 0}px)` }}>Lands late</button>
        <button type="button" style={{ position: "absolute", insetInlineEnd: 0, bottom: 0, height: 40 }}>Clear</button>
      </div>
    </>
  );
}

/**
 * A viewer's Zoom button on its picture's corner, beside a backdrop under it that closes the viewer when pressed, as a
 * fitted lightbox's buttons are beside its picture. The picture is drawn at its full size once the pointer first comes
 * onto the button, which moves the button to the new corner after the sweep found it at rest, as a lightbox's move to
 * the next picture's corner once its carousel settles: a press where the button was lands on the backdrop.
 */
function MovesBeforePress() {
  const [open, setOpen] = useState(true);
  const [drawn, setDrawn] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  if (!open) return <p>Closed</p>;
  return (
    <div style={{ position: "fixed", inset: 0 }}>
      <div style={{ position: "absolute", inset: 0, background: "color-mix(in oklab, var(--foreground) 20%, transparent)" }} onClick={() => setOpen(false)} />
      <button type="button" aria-pressed={zoomed} onPointerEnter={() => setDrawn(true)} onClick={() => setZoomed((value) => !value)}
        style={{ position: "absolute", top: drawn ? 200 : 40, insetInlineEnd: drawn ? 240 : 40, height: 40 }}>Zoom</button>
    </div>
  );
}

/**
 * A row's actions menu, as a swipe-actions row's: Remove takes the row away, trigger and all, and Keep closes the menu.
 * The menu plays its exit for 400ms, and a press on the trigger meanwhile does nothing, as WebKit's menu lets a third
 * quick press pass while it is still closing: three quick presses leave it shut, and only a fourth opens it.
 */
function ShutWhileClosing() {
  const [removed, setRemoved] = useState(false);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const close = () => {
    setOpen(false);
    setClosing(true);
    setTimeout(() => setClosing(false), 400);
  };
  if (removed) return <p>Removed</p>;
  return (
    <div style={{ padding: 48 }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls="feel-shut-menu" onClick={() => {
        if (closing) return;
        if (open) close();
        else setOpen(true);
      }}>Actions</button>
      {(open || closing) && (
        <div id="feel-shut-menu" role="menu" data-ending-style={closing ? "" : undefined} style={{ display: "flex", flexDirection: "column", gap: 8, paddingBlock: 8 }}>
          <button type="button" role="menuitem" onClick={() => setRemoved(true)}>Remove</button>
          <button type="button" role="menuitem" onClick={close}>Keep</button>
        </div>
      )}
    </div>
  );
}

/**
 * A panel area, as a navigation menu's: pressing the other trigger while a panel shows switches to its panel, and the
 * panel switched from stays beside it, playing its exit (`data-ending-style`), for 400ms. Panel B's link closes the area,
 * as a link that navigates does, so the sweep opens B again, fresh, to press its keys.
 */
function PanelSwitch() {
  const [panels, setPanels] = useState<{ id: string; leaving: boolean }[]>([]);
  useEffect(() => {
    if (!panels.some((panel) => panel.leaving)) return;
    const timer = setTimeout(() => setPanels((now) => now.filter((panel) => !panel.leaving)), 400);
    return () => clearTimeout(timer);
  }, [panels]);
  const open = (id: string) => setPanels((now) => {
    const current = now.find((panel) => !panel.leaving);
    if (current?.id === id) return now;
    return current ? [{ id: current.id, leaving: true }, { id, leaving: false }] : [{ id, leaving: false }];
  });
  return (
    <div>
      <button type="button" onClick={() => open("A")}>Open A</button>
      <button type="button" onClick={() => open("B")}>Open B</button>
      <div>
        {panels.map((panel) => (
          <div key={panel.id} {...(panel.leaving ? { "data-ending-style": "" } : {})}>
            <button type="button" onClick={panel.id === "B" ? () => setPanels([]) : undefined}>Go to {panel.id}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A toggle and, last on the page, the panel it opens and closes, hidden until found while closed, as a collapsed section
 * of a list is: the page around it (nothing else lies below it) is where its button would be.
 */
function UntilFound() {
  const [open, setOpen] = useState(true);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) panel.current!.removeAttribute("hidden");
    else panel.current!.setAttribute("hidden", "until-found");
  }, [open]);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Toggle</button>
      <div ref={panel}>
        <button type="button">Inside</button>
      </div>
    </div>
  );
}

/**
 * A toggle and, last on the page, the panel it opens and closes, hidden until found while closed, holding a button whose
 * press shows another beside it: a hover or press on the page around the closed panel shows nothing, as a press on a
 * code block in a closed tool call's output does nothing.
 */
function UntilFoundPress() {
  const [open, setOpen] = useState(true);
  const [shown, setShown] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) panel.current!.removeAttribute("hidden");
    else panel.current!.setAttribute("hidden", "until-found");
  }, [open]);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Toggle</button>
      <div ref={panel}>
        <button type="button" onClick={() => setShown(!shown)}>Show</button>
        {shown && <button type="button">Shown</button>}
      </div>
    </div>
  );
}

/**
 * A toggle whose panel starts hidden until found, as a collapsed section of a list does, and below it a panel that stays
 * hidden until found, which nothing on the page opens: the first panel's button is visited once its toggle has opened it,
 * and the second's is left out, as no one can operate it there.
 */
function ClosedUntilFound() {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const shut = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) panel.current!.removeAttribute("hidden");
    else panel.current!.setAttribute("hidden", "until-found");
    shut.current!.setAttribute("hidden", "until-found");
  }, [open]);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Toggle</button>
      <div ref={panel}>
        <button type="button">Opened</button>
      </div>
      <div ref={shut}>
        <button type="button">Never shown</button>
      </div>
    </div>
  );
}

/**
 * A Run button, then a tool call's toggle and its output panel, hidden until found while closed, as a tool call group's
 * is. The output, a code block, arrives in the closed panel after the sweep has read what Run's presses showed (here, on
 * the first key Run takes), so the step before the toggle's never lists it, and only the toggle's press shows it.
 */
function MountsClosed() {
  const [arrived, setArrived] = useState(false);
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) panel.current!.removeAttribute("hidden");
    else panel.current!.setAttribute("hidden", "until-found");
  }, [open]);
  return (
    <div>
      <button type="button" onKeyDown={() => setArrived(true)}>Run</button>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>Output</button>
      <div ref={panel}>
        {arrived && <pre tabIndex={0}>done</pre>}
      </div>
    </div>
  );
}

/**
 * A button that opens a panel sliding up over 300ms, as a picker's sheet does, holding 14 alike choices, each of which
 * closes the panel: every choice after the catalogue's first 3 is pressed once, after the sweep opened the panel again,
 * while it still slides. Each choice is short, so a press made before the panel rests goes to what has slid under the
 * pointer, another choice or the panel.
 */
function SlidingCatalogue() {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  const toggle = (next: boolean) => {
    setOpen(next);
    setShown(false);
    if (next) requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
  };
  return (
    <div>
      <button type="button" onClick={() => toggle(!open)}>Open picker</button>
      {open && (
        <div data-ouro="fixture-sheet" style={{ position: "fixed", insetInline: 0, bottom: 0, height: 600, display: "flex", flexWrap: "wrap", alignContent: "flex-start", padding: 8, background: "var(--background)", transform: shown ? "translateY(0)" : "translateY(100%)", transition: "transform 300ms linear" }}>
          {Array.from({ length: 14 }, (_, n) => (
            <div key={n}>
              <button type="button" data-ouro-control="fixture-sheet" data-ouro-part="choice" style={{ width: 48, height: 12, padding: 0, border: 0, fontSize: 8, lineHeight: "12px" }} onClick={() => toggle(false)}>{n + 1}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A row of two buttons around a close button that no pointer can hit (`pointer-events: none`, see-through until it takes
 * focus), as a popover's close for screen readers is: a pointer over its box is on the row, which holds the other two.
 * Beside it, a button no pointer can hit inside a box that holds only it, as a slider's input is in its thumb.
 */
function PointerlessClose() {
  return (
    <div style={{ display: "flex", gap: 16 }}>
      <div style={{ display: "flex", gap: 16 }}>
        <button type="button">Before</button>
        <button type="button" style={{ width: 80, opacity: 0, pointerEvents: "none" }}>Close</button>
        <button type="button">After</button>
      </div>
      <div style={{ padding: 4 }}>
        <button type="button" style={{ pointerEvents: "none" }}>Held</button>
      </div>
    </div>
  );
}

/**
 * A select's trigger that a closing sheet's backdrop covers once the pointer comes onto it, as an edit sheet's select is
 * covered when the sheet closes after its save: a press goes to the backdrop, which closes the sheet and takes the trigger
 * away, so its list never opens.
 */
function GoneUnderCover() {
  const [open, setOpen] = useState(true);
  const [covered, setCovered] = useState(false);
  const [listed, setListed] = useState(false);
  if (!open) return <p>Closed</p>;
  return (
    <div style={{ position: "relative", width: 200 }}>
      <button type="button" aria-haspopup="listbox" aria-expanded={listed} onPointerEnter={() => setCovered(true)} onClick={() => setListed(!listed)}>Pick one</button>
      {listed && (
        <div role="listbox">
          {["A", "B"].map((choice) => <div key={choice} role="option" aria-selected="false" tabIndex={-1}>{choice}</div>)}
        </div>
      )}
      {covered && <div style={{ position: "absolute", inset: 0, background: "var(--background)" }} onClick={() => setOpen(false)} />}
    </div>
  );
}

/**
 * A button that, once the pointer comes onto it, is covered by a card drawn over it, as a hover card can cover its own
 * trigger: the button's box still holds the pointer, but a press there goes to the card, and the button never gets it.
 */
function CoveredOnHover() {
  const [covered, setCovered] = useState(false);
  return (
    <div style={{ position: "relative", width: 160, height: 40 }}>
      <button type="button" style={{ width: 160, height: 40 }} onPointerEnter={() => setCovered(true)}>Covered</button>
      {covered && <div style={{ position: "absolute", inset: 0, background: "var(--background)" }} />}
    </div>
  );
}

/**
 * A button whose clipping box closes once the pointer comes onto it, as a list that scrolls or shrinks can clip a row out of
 * its view: the button's box still holds the pointer, but the browser hits what lies under the clip, which holds another
 * button too, and the clipped button never gets the press.
 */
function ClippedOnHover() {
  const [clipped, setClipped] = useState(false);
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 16, height: 40 }}>
      <div style={{ height: clipped ? 0 : 40, overflow: "hidden" }}>
        <button type="button" style={{ width: 160, height: 40 }} onPointerEnter={() => setClipped(true)}>Clipped</button>
      </div>
      <button type="button">Beside</button>
    </div>
  );
}

/**
 * A scroll box whose rows sit inside a padded wrapper (`div:0`): pressing Space on the first row starts a multi-frame
 * smooth scroll (as Chromium's Space key does on MessageList) that carries the next row past the scroller's top edge
 * while `locate` waits for it to rest, leaving its clipped box overlapping the wrapper above the scroller (#6276).
 */
function ScrolledOutWhileSettling() {
  const scroller = useRef<HTMLDivElement>(null);
  const frameId = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frameId.current), []);
  const startSmoothScroll = () => {
    const box = scroller.current;
    if (!box) return;
    cancelAnimationFrame(frameId.current);
    let step = 0;
    const tick = () => {
      step += 1;
      // Carry row 2 to top ~ -28..36 (clipped above the scroller's y=36 edge, overlapping the padded wrapper at y=0..36).
      box.scrollTop = Math.min(188, step * 24);
      if (step < 8) frameId.current = requestAnimationFrame(tick);
    };
    frameId.current = requestAnimationFrame(tick);
  };
  return (
    <div style={{ padding: 36 }}>
      <div ref={scroller} style={{ height: 180, overflowY: "auto", display: "grid", gap: 16 }}>
        {Array.from({ length: 8 }, (_, index) => (
          <button
            key={index}
            type="button"
            style={{ height: 64, flexShrink: 0 }}
            onKeyDown={(event) => {
              if (index === 0 && event.key === " ") startSmoothScroll();
            }}
          >
            Row {index + 1}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * A scroll box that once puts its scroll position back on the first scroll away from the bottom (as MessageList's
 * stray-scroll hold can yank back `scrollIntoView` before disarming), leaving a row clipped above the scroller over
 * its padded wrapper until scrolled again (#6276).
 */
function YankedClippedRow() {
  const scroller = useRef<HTMLDivElement>(null);
  const yanked = useRef(false);
  useLayoutEffect(() => {
    const box = scroller.current;
    // Start so Item 1 sits at y = -40..24 (clipped above scroller top y = 36, with its lower sample points at y = 8..14 over the wrapper).
    if (box) box.scrollTop = 76;
  }, []);
  return (
    <div style={{ padding: 36 }}>
      <div
        ref={scroller}
        style={{ height: 180, overflowY: "auto", display: "grid", gap: 16 }}
        onScroll={(event) => {
          const box = event.currentTarget;
          if (!yanked.current && box.scrollTop !== 76) {
            yanked.current = true;
            box.scrollTop = 76;
          }
        }}
      >
        {Array.from({ length: 8 }, (_, index) => (
          <button key={index} type="button" style={{ height: 64, flexShrink: 0 }}>
            Item {index + 1}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Visually hidden, as Tailwind's `sr-only` is: a box of 1 CSS px, clipped. */
const srOnly = { position: "absolute", width: 1, height: 1, margin: -1, padding: 0, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap", border: 0 } as const;

/**
 * A row with a visually hidden close button between two others, as a popover's close for screen readers sits in its
 * popup, so the row is what lies under its 1 px box; and a card whose own checkbox is visually hidden at its corner, just
 * outside its border, as a choice card's radio rounds onto the gap beside the card. Checked, the card shows a button
 * beside it, so only presses on the card, its label, show it.
 */
function HiddenInRow() {
  const [checked, setChecked] = useState(false);
  return (
    <div style={{ position: "relative", display: "flex", gap: 16 }}>
      <button type="button" style={{ width: 80 }}>Before</button>
      <button type="button" style={{ ...srOnly, insetInlineStart: 110, insetBlockStart: 8 }}>Close</button>
      <label style={{ position: "relative", display: "block", marginInlineStart: 60, padding: 12, border: "1px solid var(--border)" }}>
        <input type="checkbox" checked={checked} onChange={() => setChecked(!checked)} style={{ ...srOnly, insetInlineStart: -1, insetBlockStart: -1 }} />
        Card
      </label>
      {checked && <button type="button">Checked</button>}
    </div>
  );
}

/**
 * Two triggers whose panels are drawn in one spot, one at a time, each trigger naming its own with `aria-controls`; a
 * panel's link closes it, as a link that navigates does.
 */
function OwnedPanels() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div>
      {["A", "B"].map((id) => (
        <button key={id} type="button" aria-controls={`owned-panel-${id}`} aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>Open {id}</button>
      ))}
      <div>
        {open !== null && (
          <div key={open} id={`owned-panel-${open}`}>
            <button type="button" onClick={() => setOpen(null)}>Go to {open}</button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Two popups that are opened again in place. The first holds its own state, so opening it again puts that state back:
 * Restore swaps Plain for Extra in the same place and under the same name, and Extra's press closes the popup, which then
 * opens on Plain, which a key moves (#6820). In the second (`toggle`), the control is the same one each time: its own
 * press changes its state and its words (Pin, Unpin), which outlive the popup, and Enter closes the popup. In the third
 * (`swap`), a sibling's presses show Pin and Plain by turns, and Pin's own press changes its words and closes the popup:
 * the popup opens again on Unpin, and one more press on the sibling puts Plain under its name. The fourth (`steady`) is the
 * third with a Pin that stays once shown and keeps its word when pressed.
 */
function InPlace({ toggle = false, swap = false, steady = false }: { toggle?: boolean; swap?: boolean; steady?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [turns, setTurns] = useState(0);
  const close = () => setOpen(false);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200 }}>
      <button type="button" data-ouro-control="fixture-in-place" data-ouro-part="trigger" aria-haspopup="dialog" aria-expanded={open} aria-controls="in-place-popup" style={{ height: 40 }} onClick={() => setOpen((value) => !value)}>Options</button>
      {open && createPortal(
        <div id="in-place-popup" role="dialog" aria-label="Options" style={{ position: "fixed", left: 48, top: 120, width: 200, display: "grid", gap: 8, padding: 8 }}>
          {swap || steady ? <InPlaceSwap steady={steady} turns={turns} turn={() => setTurns((value) => value + 1)} pressed={pressed} press={() => { setPressed((value) => !value); close(); }} /> : toggle ? <InPlaceToggle pressed={pressed} press={() => setPressed((value) => !value)} close={close} /> : <InPlaceOptions close={close} />}
        </div>,
        document.body,
      )}
    </div>
  );
}

function InPlaceOptions({ close }: { close: () => void }) {
  const [extras, setExtras] = useState(true);
  const [restored, setRestored] = useState(false);
  const [current, setCurrent] = useState(false);
  const part = (name: string) => ({ "data-ouro-control": "fixture-in-place", "data-ouro-part": name });
  return (
    <>
      <button type="button" {...part("toggle")} aria-pressed={extras} style={{ height: 40 }} onClick={() => setExtras((value) => !value)}>Extras</button>
      <button type="button" {...part("restore")} style={{ height: 40 }} onClick={() => { setExtras(true); setRestored(true); }}>Restore</button>
      {extras && (restored
        ? <button type="button" {...part("extra")} style={{ height: 40 }} onClick={close}>Extra</button>
        : <button type="button" {...part("extra")} aria-current={current} style={{ height: 40, transform: current ? "scale(0.9)" : "none", transition: "transform 200ms ease-out" }} onClick={() => setCurrent((value) => !value)}>Plain</button>)}
    </>
  );
}

function InPlaceSwap({ steady, turns, turn, pressed, press }: { steady: boolean; turns: number; turn: () => void; pressed: boolean; press: () => void }) {
  const [current, setCurrent] = useState(false);
  const part = (name: string) => ({ "data-ouro-control": "fixture-in-place", "data-ouro-part": name });
  return (
    <>
      <button type="button" {...part("swap")} style={{ height: 40 }} onClick={turn}>Swap</button>
      {turns > 0 && (steady || turns % 2 === 1
        ? <button key="pin" type="button" {...part("extra")} aria-pressed={pressed} style={{ height: 40 }} onClick={press}>{pressed && !steady ? "Unpin" : "Pin"}</button>
        : <button key="plain" type="button" {...part("extra")} aria-current={current} style={{ height: 40, transform: current ? "scale(0.9)" : "none", transition: "transform 200ms ease-out" }} onClick={() => setCurrent((value) => !value)}>Plain</button>)}
    </>
  );
}

/** A calendar's shape: Next shows a day on every second press only, and choosing the day closes the popup, which reopens on that day. */
function InPlacePassing() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState(0);
  const part = (name: string) => ({ "data-ouro-control": "fixture-in-place", "data-ouro-part": name });
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200 }}>
      <button type="button" {...part("trigger")} aria-haspopup="dialog" aria-expanded={open} aria-controls="in-place-passing" style={{ height: 40 }} onClick={() => setOpen(true)}>Date</button>
      {open && createPortal(
        <div id="in-place-passing" role="dialog" aria-label="Date" style={{ position: "fixed", left: 48, top: 120, width: 200, display: "grid", gap: 8, padding: 8 }}>
          <button type="button" {...part("next")} style={{ height: 40 }} onClick={() => setTurns((value) => value + 1)}>Next</button>
          {turns > 0 && turns % 2 === 0 && <button key={turns} type="button" {...part("extra")} style={{ height: 40 }} onClick={() => setOpen(false)}>Day {turns}</button>}
        </div>,
        document.body,
      )}
    </div>
  );
}

const inPlacePart = (name: string) => ({ "data-ouro-control": "fixture-in-place", "data-ouro-part": name });
/** A trigger and what it opens: a popup, or with `inline` a plain block beside it that nothing marks as a popup. */
function InPlacePanel({ label, open, onOpen, inline = false, closing = false, children }: { label: string; open: boolean; onOpen: () => void; inline?: boolean; closing?: boolean; children: ReactNode }) {
  const layout = { width: 200, display: "grid", gap: 8, padding: 8 } as const;
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200 }}>
      <button type="button" {...inPlacePart("trigger")} {...(inline ? {} : { "aria-haspopup": "dialog" as const, "aria-expanded": open, "aria-controls": "in-place-panel" })} style={{ height: 40 }} onClick={onOpen}>{label}</button>
      {open && (inline ? <div style={layout}>{children}</div> : createPortal(
        <div id="in-place-panel" role="dialog" aria-label={label} {...(closing ? { "data-ending-style": "" } : {})} style={{ position: "fixed", left: 48, top: 120, ...layout, opacity: closing ? 0 : 1, transition: "opacity 200ms ease-out" }}>{children}</div>,
        document.body,
      ))}
    </div>
  );
}

/** A button its own press shrinks, as a chosen row does, so a key that reaches it shows as movement. */
function InPlacePlain({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState(false);
  return <button type="button" {...inPlacePart("extra")} aria-current={current} style={{ height: 40, transform: current ? "scale(0.9)" : "none", transition: "transform 200ms ease-out" }} onClick={() => setCurrent((value) => !value)}>{children}</button>;
}

/**
 * One press opens Restore and Plain. Restore puts Extra in Plain's place, and Extra's press closes the popup, which opens
 * again with Plain there. `icons` draws both as one icon without a label, turned for Plain, `inline` opens them in a block
 * that is no popup, and `panels` makes them panels of text that take focus.
 */
function InPlaceOneStep({ icons = false, inline = false, panels = false }: { icons?: boolean; inline?: boolean; panels?: boolean }) {
  const [open, setOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  const icon = (turn: number) => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"><path d="M2 8h12" transform={`rotate(${turn} 8 8)`} /></svg>;
  const close = () => { setOpen(false); setRestored(false); };
  const panel = { ...inPlacePart("extra"), role: "dialog", tabIndex: 0, style: { height: 40 } };
  return (
    <InPlacePanel label="Options" open={open} onOpen={() => setOpen(true)} inline={inline}>
      <button type="button" {...inPlacePart("restore")} style={{ height: 40 }} onClick={() => setRestored(true)}>Restore</button>
      {panels ? (restored ? <div key="extra" {...panel} onClick={close}>Extra</div> : <div key="plain" {...panel}>Plain</div>) : restored
        ? <button key="extra" type="button" {...inPlacePart("extra")} style={{ height: 40 }} onClick={close}>{icons ? icon(0) : "Extra"}</button>
        : <InPlacePlain key="plain">{icons ? icon(90) : "Plain"}</InPlacePlain>}
    </InPlacePanel>
  );
}

/** As InPlaceOneStep's icons, where each button is the SVG itself and the two hold different lines. */
function InPlaceSvgButtons() {
  const [open, setOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  const svg = { role: "button", tabIndex: 0, width: 40, height: 40, viewBox: "0 0 16 16", stroke: "currentColor" };
  return (
    <InPlacePanel label="Options" open={open} onOpen={() => setOpen(true)}>
      <button type="button" {...inPlacePart("restore")} style={{ height: 40 }} onClick={() => setRestored(true)}>Restore</button>
      {restored
        ? <svg key="extra" {...inPlacePart("extra")} {...svg} onClick={() => { setOpen(false); setRestored(false); }}><path d="M2 8h12" /></svg>
        : <svg key="plain" {...inPlacePart("extra")} {...svg}><path d="M8 2v12" /></svg>}
    </InPlacePanel>
  );
}

/** A list that takes focus, with rows of text. Its press closes the popup at once, which opens again with no rows to show. `panel` makes it a panel of text that opens again with a button. */
function InPlaceList({ panel = false }: { panel?: boolean }) {
  const [open, setOpen] = useState(false);
  const [emptied, setEmptied] = useState(false);
  return (
    <InPlacePanel label="Results" open={open} onOpen={() => setOpen(true)}>
      {panel ? <div {...inPlacePart("extra")} role="dialog" tabIndex={0} aria-label="Drinks" style={{ height: 60 }} onClick={() => { setOpen(false); setEmptied(true); }}>
        {emptied ? <button type="button" {...inPlacePart("order")} style={{ height: 20 }}>Order</button> : "Loading"}
      </div> : <ul {...inPlacePart("extra")} tabIndex={0} aria-label="Drinks" style={{ margin: 0, height: 60 }} onClick={() => { setOpen(false); setEmptied(true); }}>
        {emptied ? <li>No results</li> : ["Tea", "Coffee"].map((row) => <li key={row}>{row}</li>)}
      </ul>}
    </InPlacePanel>
  );
}

/** Next shows the next choice. An odd one closes the popup, which opens again with no choice shown, so Next then shows an even one, which moves. */
function InPlaceLate() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState(0);
  const [shown, setShown] = useState(false);
  return (
    <InPlacePanel label="Choices" open={open} onOpen={() => setOpen(true)}>
      <button type="button" {...inPlacePart("next")} style={{ height: 40 }} onClick={() => { setTurns((value) => value + 1); setShown(true); }}>Next</button>
      {shown && (turns % 2 === 1
        ? <button key={turns} type="button" {...inPlacePart("extra")} style={{ height: 40 }} onClick={() => { setOpen(false); setShown(false); }}>Choice {turns}</button>
        : <InPlacePlain key={turns}>Choice {turns}</InPlacePlain>)}
    </InPlacePanel>
  );
}

/** On the page from the start: Extra's press puts Plain in its place at once. */
function InPlaceAtOnce() {
  const [pressed, setPressed] = useState(false);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200 }}>
      {pressed ? <InPlacePlain key="plain">Plain</InPlacePlain> : <button key="extra" type="button" {...inPlacePart("extra")} style={{ height: 40 }} onClick={() => setPressed(true)}>Extra</button>}
    </div>
  );
}

/** Clear's press takes Clear away and enables Send, which was drawn disabled after it, as a composer's Send is while a message waits. */
function InPlaceEnabled() {
  const [waiting, setWaiting] = useState(true);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200 }}>
      {waiting && <button type="button" style={{ height: 40 }} onClick={() => setWaiting(false)}>Clear</button>}
      <button type="button" disabled={waiting} style={{ height: 40 }}>Send</button>
    </div>
  );
}

/**
 * As InPlaceEnabled, with Send an Ouro part in its component, whose own place changes as the block before it goes. Send is
 * held off by `aria-disabled` or `data-disabled` rather than disabled, as a composer's is.
 */
function InPlaceHeldOff({ by }: { by: "aria-disabled" | "data-disabled" }) {
  const [waiting, setWaiting] = useState(true);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200 }}>
      {waiting && <div><button type="button" style={{ height: 40 }} onClick={() => setWaiting(false)}>Clear</button></div>}
      <div data-ouro="fixture-in-place"><button type="button" {...inPlacePart("extra")} {...(waiting ? { [by]: "true" } : {})} style={{ height: 40 }}>Send</button></div>
    </div>
  );
}

/**
 * Send is drawn disabled until Confirm, which the first button's press brings to the place Send was named by, is pressed:
 * before Send, or with `clear` after it, as the first button goes.
 */
function InPlaceConfirm({ clear = false }: { clear?: boolean }) {
  const [asked, setAsked] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const confirm = asked && <button key="confirm" type="button" {...inPlacePart("confirm")} style={{ height: 40 }} onClick={() => setConfirmed(true)}>Confirm</button>;
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 300 }}>
      {!(clear && asked) && <button key="first" type="button" {...inPlacePart("first")} style={{ height: 40 }} onClick={() => setAsked(true)}>{clear ? "Clear" : "Attach"}</button>}
      {!clear && confirm}
      <button key="send" type="button" {...inPlacePart("confirm")} disabled={!confirmed} style={{ height: 40 }}>Send</button>
      {clear && confirm}
    </div>
  );
}

/**
 * Clear's press takes Clear away and draws Filter after Sort, in the place Sort was named by. Each opens a list of its
 * own. With `then`, a choice in Filter's list opens Sort's in its place, and Filter stays or goes. Sort's choices do nothing.
 */
function InPlaceTwoOwners({ then }: { then?: "stays" | "goes" }) {
  const [cleared, setCleared] = useState(false);
  const [gone, setGone] = useState(false);
  const [open, setOpen] = useState<string>();
  const choose = () => { if (!then || open !== "Filter") return; setOpen("Sort"); setGone(then === "goes"); };
  const trigger = (label: string) => <button key={label} type="button" aria-controls={`in-place-${label}`} aria-expanded={open === label} style={{ height: 40 }} onClick={() => setOpen(label)}>{label}</button>;
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 300 }}>
      {!cleared && <button key="clear" type="button" style={{ height: 40 }} onClick={() => setCleared(true)}>Clear</button>}
      {trigger("Sort")}
      {cleared && !gone && trigger("Filter")}
      {open && (
        <div key="list" id={`in-place-${open}`}>
          {["first", "second"].map((choice) => <button key={`${open}-${choice}`} type="button" style={{ height: 40 }} onClick={choose}>{open} {choice}</button>)}
        </div>
      )}
    </div>
  );
}

/**
 * Clear's press takes Clear away and draws Filter in the place Close, in a panel hidden until found, was named by. Show
 * draws that panel, so Filter has a name of its own only once Show is pressed. A choice in Filter's list takes Filter away.
 * With `drawn`, the panel is there from the start, so Filter has the same name on every page.
 */
function InPlaceOwnerHidden({ drawn }: { drawn?: boolean }) {
  const [shown, setShown] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [gone, setGone] = useState(false);
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (shown || drawn) panel.current?.removeAttribute("hidden");
    else panel.current?.setAttribute("hidden", "until-found");
  }, [shown, drawn]);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 300 }}>
      <button key="show" type="button" style={{ height: 40 }} onClick={() => setShown(true)}>Show</button>
      {!cleared && <button key="clear" type="button" style={{ height: 40 }} onClick={() => setCleared(true)}>Clear</button>}
      <div key="panel" ref={panel}><button type="button" style={{ height: 40 }}>Close</button></div>
      {cleared && !gone && <div key="filter"><button type="button" aria-controls="in-place-hidden" aria-expanded={open} style={{ height: 40 }} onClick={() => setOpen(true)}>Filter</button></div>}
      {open && !gone && (
        <div key="list" id="in-place-hidden">
          {["first", "second"].map((choice) => <button key={choice} type="button" style={{ height: 40 }} onClick={() => setGone(true)}>Filter {choice}</button>)}
        </div>
      )}
    </div>
  );
}

/** All, a sibling, gives Pin new words, and Pin's own press closes the popup, which opens again with its first ones. */
function InPlaceSibling() {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  return (
    <InPlacePanel label="Sibling" open={open} onOpen={() => setOpen(true)}>
      <button type="button" {...inPlacePart("all")} style={{ height: 40 }} onClick={() => setAll(true)}>All</button>
      <button type="button" {...inPlacePart("extra")} style={{ height: 40 }} onClick={() => { setOpen(false); setAll(false); }}>{all ? "Pin all" : "Pin"}</button>
    </InPlacePanel>
  );
}

/** A trigger on the page from the start that says what its popup's choice was, as a select does. */
function InPlaceChooser() {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string>();
  return (
    <InPlacePanel label={chosen ?? "Choose a drink"} open={open} onOpen={() => setOpen((value) => !value)}>
      <button type="button" {...inPlacePart("extra")} style={{ height: 40 }} onClick={() => { setChosen("Tea"); setOpen(false); }}>Tea</button>
    </InPlacePanel>
  );
}

let swappedForGood = false;
/**
 * On the page from the start: Swap's press puts Plain in Extra's place, or with `relabel` gives Extra new words. With
 * `forGood`, a fresh render shows Plain too. With `between`, a button that goes when pressed comes before Extra, so its keys
 * need a fresh render. With `options`, both take no focus.
 */
function InPlaceSwapped({ relabel = false, forGood = false, between = false, options = false }: { relabel?: boolean; forGood?: boolean; between?: boolean; options?: boolean }) {
  const [gone, setGone] = useState(false);
  const [swapped, setSwapped] = useState(forGood && swappedForGood);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200, display: "grid", gap: 8 }}>
      <button type="button" {...inPlacePart("next")} style={{ height: 40 }} onClick={() => { setSwapped(true); swappedForGood = true; }}>Swap</button>
      {between && !gone && <button type="button" {...inPlacePart("all")} style={{ height: 40 }} onClick={() => setGone(true)}>Dismiss</button>}
      {options
        ? <div key={String(swapped)} role="option" aria-selected="false" {...inPlacePart("extra")} style={{ height: 40 }}>{swapped ? "Plain" : "Extra"}</div>
        : swapped && !relabel
        ? <InPlacePlain key="plain">Plain</InPlacePlain>
        : <button key="extra" type="button" {...inPlacePart("extra")} style={{ height: 40 }}>{swapped ? "Extra, too" : "Extra"}</button>}
    </div>
  );
}

let keyTaken = false;
/** On the page from the start: its Enter takes it out of the keyboard's reach for the page's life. */
function InPlaceUnreached() {
  const [taken, setTaken] = useState(keyTaken);
  return (
    <div role="button" {...inPlacePart("extra")} {...(taken ? {} : { tabIndex: 0 })} style={{ width: 120, height: 40 }}
      onKeyDown={(event) => { if (event.key === "Enter") { keyTaken = true; setTaken(true); event.currentTarget.blur(); } }}>
      Extra
    </div>
  );
}

let panelSwapped = false;
/** In a popup: Swap's press puts Plain, which takes no focus, in place of Extra, which does, for the page's life. */
function InPlaceUnreachedPanel() {
  const [open, setOpen] = useState(false);
  const [swapped, setSwapped] = useState(panelSwapped);
  return (
    <InPlacePanel label="Unreached" open={open} onOpen={() => setOpen(true)}>
      <button type="button" {...inPlacePart("next")} style={{ height: 40 }} onClick={() => { panelSwapped = true; setSwapped(true); }}>Swap</button>
      {swapped
        ? <div key="plain" role="button" {...inPlacePart("extra")} style={{ height: 40 }}>Plain</div>
        : <div key="extra" role="button" tabIndex={0} {...inPlacePart("extra")} style={{ height: 40 }}>Extra</div>}
    </InPlacePanel>
  );
}

let choicesShown = false;
/**
 * More shows two options once in the page's life, and focuses the field, which keeps focus while they are pressed. They
 * take no focus, and pressing the first puts another in its place.
 */
function InPlaceKeyless() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200, display: "grid", gap: 8 }}>
      <button type="button" {...inPlacePart("next")} style={{ height: 40 }} onClick={() => { if (!choicesShown) setOpen(true); choicesShown = true; field.current?.focus(); }}>More</button>
      <input ref={field} aria-label="Choice" style={{ height: 40 }} />
      {open && <div key={turns} role="option" onMouseDown={(event) => event.preventDefault()} aria-selected="false" {...inPlacePart("extra")} style={{ height: 40 }} onClick={() => setTurns((value) => value + 1)}>Choice {turns}</div>}
      {open && <div role="option" onMouseDown={(event) => event.preventDefault()} aria-selected="false" {...inPlacePart("found")} style={{ height: 40 }}>Last</div>}
    </div>
  );
}

let handedOver = false;
/** Extra's Enter shows Found and hands its place to Plain for the page's life, so a fresh render shows Plain, whose Space shows Found.
 * With `field`, both are text fields, and only the letter the sweep types into Plain shows Found. Found's own press hides it. */
function InPlaceHandover({ field = false }: { field?: boolean }) {
  const [plain, setPlain] = useState(handedOver);
  const [found, setFound] = useState(false);
  const show = (key: string) => (event: { key: string }) => { if (event.key === key) { handedOver = true; setPlain(true); setFound(true); } };
  return (
    <div style={{ position: "fixed", left: 48, top: 48, width: 200, display: "grid", gap: 8 }}>
      {plain
        ? field
          ? <input key="plain" aria-label="Plain" {...inPlacePart("extra")} style={{ height: 40 }} onChange={(event) => { if (event.target.value.includes("a")) setFound(true); }} />
          : <button key="plain" type="button" {...inPlacePart("extra")} style={{ height: 40 }} onKeyDown={show(" ")}>Plain</button>
        // The field takes the button's name only as the same kind of element.
        : field
          ? <input key="extra" aria-label="Extra" {...inPlacePart("extra")} style={{ height: 40 }} onKeyDown={show("Enter")} />
          : <button key="extra" type="button" {...inPlacePart("extra")} style={{ height: 40 }} onKeyDown={show("Enter")}>Extra</button>}
      {found && <button type="button" {...inPlacePart("found")} style={{ height: 40 }} onClick={() => setFound(false)}>Found</button>}
    </div>
  );
}

/**
 * A line without words, caught partway through drawing itself in, at another length on each page. Its press takes it away.
 * `bar` makes it a chart's bar, a part of its drawing that takes focus itself, at another height on each page.
 * `filled` makes it a still icon, filled from a gradient whose id is another on each page.
 */
function InPlaceDrawnIn({ bar = false, filled = false }: { bar?: boolean; filled?: boolean }) {
  const id = useId();
  const [length] = useState(() => performance.timeOrigin + performance.now());
  const [gone, setGone] = useState(false);
  if (gone) return <p>Gone</p>;
  const press = () => setGone(true);
  if (bar) return <svg width="120" height="60" viewBox="0 0 120 60"><g tabIndex={0} {...inPlacePart("extra")} onClick={press}><rect x="10" y="10" width="100" height={20 + (length % 20)} fill="currentColor" /></g></svg>;
  return (
    <button type="button" {...inPlacePart("extra")} style={{ width: 120, height: 40 }} onClick={press}>
      {filled
        ? <svg width="80" height="16" viewBox="0 0 80 16"><linearGradient id={id}><stop stopColor="currentColor" /></linearGradient><path d="M2 2h76v12H2z" fill={`url(#${id})`} /></svg>
        : <svg width="80" height="16" viewBox="0 0 80 16" fill="none" stroke="currentColor"><path d="M2 8h76" strokeDasharray={`${length}px 80px`} strokeDashoffset={length} /></svg>}
    </button>
  );
}

let onceUsed = false;
/** Reveal works once in the page's life, so a fresh render cannot show Pin again. Pin's press changes its words as the popup fades out. */
function InPlaceOnce() {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [shown, setShown] = useState(false);
  const [pinned, setPinned] = useState(false);
  const press = () => {
    setPinned((value) => !value);
    setClosing(true);
    setTimeout(() => { setOpen(false); setClosing(false); }, 200);
  };
  return (
    <InPlacePanel label="Once" open={open} closing={closing} onOpen={() => setOpen(true)}>
      <button type="button" {...inPlacePart("reveal")} style={{ height: 40 }} onClick={() => { if (!onceUsed) setShown(true); onceUsed = true; }}>Reveal</button>
      {shown && <button type="button" {...inPlacePart("extra")} style={{ height: 40 }} onClick={press}>{pinned ? "Unpin" : "Pin"}</button>}
    </InPlacePanel>
  );
}

function InPlaceToggle({ pressed, press, close }: { pressed: boolean; press: () => void; close: () => void }) {
  return <button type="button" data-ouro-control="fixture-in-place" data-ouro-part="extra" aria-pressed={pressed} style={{ height: 40 }} onClick={press} onKeyDown={(event) => { if (event.key === "Enter") close(); }}>{pressed ? "Unpin" : "Pin"}</button>;
}

/**
 * A stand-in for Tooltip's trigger on a control disabled with a reason, as Send is with nothing to send, that shows its
 * tooltip a few frames after keyboard focus, as a page's first tooltip does while its popup's code loads, and hides it as
 * focus leaves. `menu` gives it an open menu, which keeps the tooltip shut, as Tooltip does; `hop` hands focus straight on
 * to the next button; `leave` fades the tooltip in and hands focus on to the next button once it shows; `slow` fades it in
 * for longer than the sweep waits; `stray` adds a second element that says it is an open tooltip trigger, so the tooltip
 * has no one owner and is named by its place, not for this trigger.
 */
function LateTip({ label, menu = false, hop = false, leave = false, slow = false, stray = false }: { label: string; menu?: boolean; hop?: boolean; leave?: boolean; slow?: boolean; stray?: boolean }) {
  const [shown, setShown] = useState(false);
  const frames = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-disabled="true"
        data-base-ui-tooltip-trigger=""
        {...(shown ? { "data-popup-open": "" } : {})}
        {...(menu ? { "aria-haspopup": "menu" as const, "aria-expanded": true } : {})}
        onFocus={(event) => {
          const element = event.currentTarget;
          if (hop) (element.nextElementSibling as HTMLElement | null)?.focus();
          if (!element.matches(":focus-visible") || menu) return;
          let left = 6;
          const step = () => {
            if (document.activeElement !== element) return;
            if (--left > 0) frames.current = requestAnimationFrame(step);
            else setShown(true);
          };
          frames.current = requestAnimationFrame(step);
        }}
        onBlur={() => {
          cancelAnimationFrame(frames.current);
          setShown(false);
        }}
      >
        {label}
      </button>
      {(hop || leave) && <button type="button">Landing</button>}
      {stray && <span data-base-ui-tooltip-trigger="" data-popup-open="">Stray</span>}
      {menu && <div role="menu"><button type="button" role="menuitem">Item</button></div>}
      {shown && createPortal(
        <div style={{ position: "fixed", left: 48, top: 160 }}>
          <div
            data-ouro="tooltip"
            data-slot="tooltip-content"
            tabIndex={-1}
            style={{ padding: 8, background: "var(--popover)" }}
            ref={(tip) => {
              if (tip && slow) tip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 4000 });
              if (!tip || !leave) return;
              tip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
              requestAnimationFrame(() => requestAnimationFrame(() => (trigger.current?.nextElementSibling as HTMLElement | null)?.focus()));
            }}
          >
            {`${label} tip`}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

// How many times FocusTipChanged has mounted, so each fresh render's trigger says something else.
let changedMounts = 0;
/**
 * A held-off trigger after First that says something else on each fresh render, and a button First's Enter puts between
 * them, so the Tab that showed its tooltip lands elsewhere on the page as it stands: its tooltip is reached again only on a
 * fresh render, where the trigger is another, and the exercise says so rather than visiting that one in its place.
 */
function FocusTipChanged() {
  const [mount] = useState(() => ++changedMounts);
  const [between, setBetween] = useState(false);
  return (
    <div style={{ display: "flex", gap: 16, padding: 48 }}>
      <button type="button" onKeyDown={(event) => event.key === "Enter" && setBetween(true)}>First</button>
      {between && <button type="button">Between</button>}
      <Tooltip content="Write a message first"><button type="button" aria-disabled="true" aria-label={`Send, take ${mount}`}>Send</button></Tooltip>
    </div>
  );
}

/** A button before a tooltip's trigger, whose Tab lands on it: the trigger's tooltip is the trigger's, not this key's. */
function FocusTip({ children }: { children: ReactNode }) {
  return (
    <div style={{ display: "flex", gap: 16, padding: 48 }}>
      <button type="button">First</button>
      {children}
    </div>
  );
}

/**
 * Two stacked triggers whose popups are portalled over the row below, as stacked ModelPickers' effort lists sit over the
 * picker underneath them (#6449). Pressing the first popup's list once leaves it open and pressing it a second time closes
 * it, leaving the second trigger directly under the pointer: without stopping after the second press removes its control,
 * the sweep's third press clicks through onto the second trigger and queues the second popup's options under the first
 * trigger's path, where they are later absent from the page.
 */
function ClosesOnSecondPress() {
  const [openA, setOpenA] = useState(false);
  const [openB, setOpenB] = useState(false);
  const clicksA = useRef(0);
  return (
    <div style={{ position: "fixed", left: 48, top: 48, display: "grid", gap: 16, width: 200 }}>
      <button
        type="button"
        data-ouro-control="fixture-second"
        data-ouro-part="trigger"
        aria-haspopup="listbox"
        aria-expanded={openA}
        aria-controls="second-popup-a"
        style={{ height: 40 }}
        onClick={() => {
          clicksA.current = 0;
          setOpenA((v) => !v);
        }}
      >
        First
      </button>
      <button
        type="button"
        data-ouro-control="fixture-second"
        data-ouro-part="trigger"
        aria-haspopup="listbox"
        aria-expanded={openB}
        aria-controls="second-popup-b"
        style={{ height: 40 }}
        onClick={() => setOpenB((v) => !v)}
      >
        Second
      </button>
      {openA && createPortal(
        <div
          id="second-popup-a"
          role="listbox"
          tabIndex={-1}
          style={{ position: "fixed", left: 48, top: 84, width: 200, height: 80, background: "var(--popover)", border: "1px solid var(--border)" }}
          onClick={() => {
            clicksA.current += 1;
            if (clicksA.current >= 2) setOpenA(false);
          }}
        >
          <button type="button" data-ouro-control="fixture-second" data-ouro-part="option" style={{ height: 24 }} onClick={(e) => { e.stopPropagation(); setOpenA(false); }}>First A</button>
        </div>,
        document.body,
      )}
      {openB && createPortal(
        <div
          id="second-popup-b"
          role="listbox"
          tabIndex={-1}
          style={{ position: "fixed", left: 48, top: 152, width: 200, height: 80, background: "var(--popover)", border: "1px solid var(--border)" }}
          onClick={() => setOpenB(false)}
        >
          <button type="button" data-ouro-control="fixture-second" data-ouro-part="option" style={{ height: 24 }} onClick={(e) => { e.stopPropagation(); setOpenB(false); }}>Second A</button>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Hovering Dismiss lays a card over Keep, and pressing it takes Keep away: a fresh render under a resting pointer would cover Keep. */
function HoverCovers() {
  const [hovered, setHovered] = useState(false);
  const [shown, setShown] = useState(true);
  return (
    <div style={{ position: "relative", display: "flex", gap: 16 }}>
      <button type="button" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)} onClick={() => setShown(false)}>Dismiss</button>
      {shown && <button type="button">Keep</button>}
      {hovered && <div style={{ position: "absolute", insetInlineStart: 100, top: 0, width: 120, height: 40, background: "var(--background)" }} />}
    </div>
  );
}

/** A row whose Reply button shows only while the pointer is over the row, as a message's action bar does. */
function HoverReveals() {
  const [hovered, setHovered] = useState(false);
  return (
    <div style={{ display: "flex", gap: 16 }} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <button type="button">Message</button>
      <button type="button" style={{ visibility: hovered ? "visible" : "hidden" }}>Reply</button>
    </div>
  );
}

/** Chips with remove buttons in a row: removing one slides the next under the pointer, as a combobox's chips do. */
function Chips() {
  const [chips, setChips] = useState(["Basil", "Chives", "Dill", "Mint"]);
  return (
    <div style={{ display: "flex", gap: 4 }}>
      {chips.map((chip) => (
        <button key={chip} type="button" style={{ width: 80 }} onClick={() => setChips((left) => left.filter((item) => item !== chip))}>Remove {chip}</button>
      ))}
    </div>
  );
}

/** Two cards stacked one behind the other, which fan out while the pointer rests on them, as a stack of toasts does. */
function FanOut() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative", width: 200, height: 120 }} onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
      <button type="button" style={{ position: "absolute", insetInlineStart: 0, top: open ? 60 : 0, width: 160, height: 40 }}>Behind</button>
      <button type="button" style={{ position: "absolute", insetInlineStart: 0, top: 0, width: 160, height: 40, background: "var(--background)" }}>In front</button>
    </div>
  );
}

/** A field whose clear button sits after its chips, and a layer over the field: the clear button is named by the field. */
function CoveredClear() {
  return (
    <div data-ouro="fixture-field" style={{ position: "relative", display: "flex", gap: 4 }}>
      {["Basil", "Dill"].map((chip) => <span key={chip}>{chip}</span>)}
      <span><button type="button" data-ouro-control="fixture" data-ouro-part="clear">Clear</button></span>
      <div style={{ position: "absolute", inset: 0, background: "var(--background)" }} />
    </div>
  );
}

/**
 * A collapsible frame marked `data-ouro-moving` while its height changes after a two-frame pause, as Composer's
 * expand/collapse animation does: collapsing shifts its buttons up, leaving empty `<html>` where they were.
 */
function CollapsesWhileMoving() {
  const [open, setOpen] = useState(true);
  const [moving, setMoving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const toggle = () => {
    clearTimeout(timer.current);
    setMoving(true);
    const next = !open;
    // Two still frames before moving, then settling — mirrors Composer's paused CSS custom-property animation.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      setOpen(next);
      timer.current = setTimeout(() => setMoving(false), 120);
    }));
  };
  return (
    <div data-ouro-moving={moving ? (open ? "grow" : "shrink") : undefined}>
      <div style={{ height: open ? 80 : 0 }} />
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" aria-expanded={open} onClick={toggle}>Toggle</button>
        <Tooltip content="Send"><button type="button">Send</button></Tooltip>
      </div>
    </div>
  );
}

/**
 * A multi-select chip field whose default chip starts selected (reversing option parity on reset), whose clear button
 * hides when empty, and whose listbox shifts down when a second chip wraps onto a new line, as Combobox's multiple
 * stories do.
 */
function ShiftingChips() {
  const options = ["First", "Second", "Third"];
  const [picked, setPicked] = useState<string[]>(["First"]);
  const [open, setOpen] = useState(false);
  const toggle = (item: string) => setPicked((now) => (now.includes(item) ? now.filter((value) => value !== item) : [...now, item]));
  const remove = (item: string) => setPicked((now) => now.filter((value) => value !== item));
  return (
    <div data-ouro="fixture-chips" style={{ padding: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, width: 160 }}>
        {picked.map((item) => (
          <div key={item} tabIndex={-1} style={{ display: "flex", alignItems: "center", width: 100, height: 36 }} onClick={() => setOpen(true)}>
            <span>{item}</span>
            <button type="button" data-ouro-control="fixture-chips" data-ouro-part="chip-remove" onClick={(event) => { event.stopPropagation(); remove(item); }}>
              Remove {item}
            </button>
          </div>
        ))}
        <input type="text" role="combobox" aria-expanded={open} aria-controls="fixture-chips-list" readOnly onClick={() => setOpen((was) => !was)} style={{ width: 60, height: 32 }} />
        {picked.length > 0 && (
          <button type="button" data-ouro-control="fixture-chips" data-ouro-part="clear" onClick={() => setPicked([])}>Clear</button>
        )}
      </div>
      {open && (
        <div id="fixture-chips-list" role="listbox" tabIndex={-1} style={{ width: 160 }}>
          {options.map((item) => (
            <div key={item} role="option" aria-selected={picked.includes(item)} data-ouro-control="fixture-chips" data-ouro-part="option"
              style={{ height: 36 }} onClick={() => toggle(item)}>
              {item}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A notice disappears before the first open. On replay it is back, so the same trigger has a different sibling index. With
 * `onPress`, it goes as the first trigger is pressed after its two hovers, as an Agent Change receipt's fold may end between
 * a trigger's hovers and its press, rather than on the second hover; a press on the way back, with no hovers before it,
 * leaves it.
 */
function ShiftedOpener({ replay, onPress = false }: { replay?: "other" | "late"; onPress?: boolean }) {
  const hovers = useRef(0);
  const [notice, setNotice] = useState(true);
  const [open, setOpen] = useState<number>();
  const [used, setUsed] = useState(false);
  const [ready, setReady] = useState(false);
  const delayed = replay === "late" && notice && open === 0;
  useEffect(() => {
    if (!delayed) return;
    // On reset the trigger expands immediately, but its options mount well after the three quick presses.
    let remaining = 45;
    let next = requestAnimationFrame(draw);
    function draw() {
      if (--remaining > 0) next = requestAnimationFrame(draw);
      else setReady(true);
    }
    return () => cancelAnimationFrame(next);
  }, [delayed]);
  return (
    <div style={{ margin: 48 }}>
      {notice && <span style={{ position: "absolute", top: 4 }}>Updated</span>}
      {[0, 1].map((index) => (
        <button key={index} type="button" aria-controls={`options-${index}`} aria-expanded={open === index}
          onPointerEnter={() => { if (index === 0 && ++hovers.current === 2 && !onPress) setNotice(false); }}
          onClick={() => {
            if (used) return;
            const shifts = onPress && index === 0 && notice && hovers.current >= 2;
            if (shifts) setNotice(false);
            setOpen(replay === "other" && notice && !shifts ? 1 : index);
          }}>
          Choose {index}
        </button>
      ))}
      {open !== undefined && (!delayed || ready) && createPortal(
        <div id={`options-${open}`} role="listbox">
          {["Small", "Large"].map((label) => (
            <button key={label} type="button" role="option" aria-selected={false} onClick={() => { setOpen(undefined); setUsed(true); }}>
              {label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

const withPlay = (Story: ComponentType, play: (context: { canvasElement: HTMLElement }) => Promise<void>) => Object.assign((() => <Story />) as ComponentType, { play });

/**
 * A form that posts natively and stops its submit at the form, as Ouro's Form does so that a sheet's form never submits the
 * one it sits in: the submit never bubbles to the document.
 */
function SubmitStopped() {
  return (
    <form method="post" onSubmit={(event) => event.stopPropagation()}>
      <input name="name" aria-label="Name" defaultValue="Pasta" />
      <button type="submit">Save</button>
    </form>
  );
}

/** A button that leaves the page by script, which no guard against a link or a submit cancels. */
function LeavesPage() {
  return <button type="button" onClick={() => window.location.assign(`${window.location.pathname}?left`)}>Leave</button>;
}

export const fixtures: Record<string, ComponentType> = {
  "feel-timeout-fixture/StalledFrame": StalledFrame,
  "feel-timeout-fixture/StalledRender": StalledRender,
  "feel-timeout-fixture/StalledReduced": () => <Stalled reduced />,
  "feel-timeout-fixture/StalledNormal": () => <Stalled reduced={false} />,
  "feel-timeout-fixture/Calm": () => <p>Nothing stalls</p>,
  "feel-fixture/Width": () => <Motion property="width" />,
  "feel-fixture/Opacity": () => <Motion property="opacity" />,
  "feel-fixture/CustomProperty": CustomProperty,
  "feel-fixture/Static": () => <p>No controls</p>,
  "feel-fixture/NoMotion": () => <button type="button" data-ouro-control="fixture">No motion</button>,
  "feel-fixture/Drag": Drag,
  "feel-fixture/Menu": Menu,
  "feel-fixture/ReducedTransform": ReducedTransform,
  "feel-fixture/SettleSpring": () => <Settle jump={false} />,
  "feel-fixture/SettleJump": () => <Settle jump />,
  "feel-reach-fixture/HiddenUntilFocus": HiddenUntilFocus,
  "feel-reach-fixture/KeyShownPart": KeyShownPart,
  "feel-reach-fixture/KeyShownCatalogue": KeyShownCatalogue,
  "feel-reach-fixture/KeyShownShared": KeyShownShared,
  "feel-reach-fixture/ChoiceChangesMenu": ChoiceChangesMenu,
  "feel-reach-fixture/ChoiceOpensOtherMenu": () => <ChoiceChangesMenu other />,
  "feel-reach-fixture/ChoiceTakesTwo": () => <ChoiceChangesMenu other twice />,
  "feel-reach-fixture/ChoiceShutsMenu": () => <ChoiceChangesMenu stuck />,
  "feel-reach-fixture/ChoiceJoinsList": ChoiceJoinsList,
  "feel-reach-fixture/ChoiceLeavesList": ChoiceLeavesList,
  "feel-reach-fixture/ChoiceLeavesOne": () => <ChoiceLeavesRest names={["C", "D"]} />,
  "feel-reach-fixture/ChoiceLeavesTwo": () => <ChoiceLeavesRest names={["C", "D", "E"]} />,
  "feel-reach-fixture/ChoiceLeavesTwoForOne": () => <ChoiceLeavesRest names={["C"]} after={["D", "E"]} />,
  "feel-reach-fixture/ChoiceLeavesOneMore": () => <ChoiceLeavesRest names={["C", "D"]} after={["C", "D", "E"]} />,
  "feel-reach-fixture/ChoiceLeavesOneStiff": () => <ChoiceLeavesRest names={["C", "D"]} ignores={1} />,
  "feel-reach-fixture/ChoiceLeavesOneStuck": () => <ChoiceLeavesRest names={["C", "D"]} ignores={Infinity} />,
  "feel-reach-fixture/ChoiceJoinsOptions": () => <ChoiceJoinsOptions />,
  "feel-reach-fixture/ChoiceJoinsFourOptions": () => <ChoiceJoinsOptions names={["Small", "Medium", "Large", "Huge"]} twice />,
  "feel-reach-fixture/ChoiceGrowsMenu": () => <ChoiceGrowsMenu />,
  "feel-reach-fixture/ChoiceGrowsMenuByThree": () => <ChoiceGrowsMenu by={3} />,
  "feel-reach-fixture/ChoiceGrowsPlainMenu": () => <ChoiceGrowsMenu plain />,
  "feel-reach-fixture/ChoiceGrowsPlainMenuByThree": () => <ChoiceGrowsMenu by={3} plain />,
  "feel-reach-fixture/ChoiceGrowsTwoPlainMenus": ChoiceGrowsTwoPlainMenus,
  "feel-reach-fixture/LateRowsChoiceAfter0": () => <LateRowsChoice after={0} />,
  "feel-reach-fixture/LateRowsChoiceAfter700": () => <LateRowsChoice after={700} />,
  "feel-reach-fixture/LateRowsInnerAfter0": () => <LateRowsChoice after={0} inner />,
  "feel-reach-fixture/LateRowsInnerAfter700": () => <LateRowsChoice after={700} inner />,
  "feel-reach-fixture/LateAddedAfter0": () => <LateRowsChoice adds={0} />,
  "feel-reach-fixture/LateAddedAfter700": () => <LateRowsChoice adds={700} />,
  "feel-reach-fixture/LateAddedInnerAfter0": () => <LateRowsChoice adds={0} inner />,
  "feel-reach-fixture/LateAddedInnerAfter700": () => <LateRowsChoice adds={700} inner />,
  "feel-reach-fixture/ManageComesAfter300": () => <MenuGainsAlone manage={300} />,
  "feel-reach-fixture/ManageComesThenHelp": () => <MenuGainsAlone manage={300} swaps />,
  "feel-reach-fixture/ManageComesAfter1000": () => <MenuGainsAlone manage={1000} />,
  "feel-reach-fixture/ManageComesOnOpening4": () => <MenuGainsAlone opening={4} />,
  "feel-reach-fixture/ManageComesOnOpening5": () => <MenuGainsAlone opening={5} />,
  "feel-reach-fixture/ManageComesOnOpening6": () => <MenuGainsAlone opening={6} />,
  "feel-reach-fixture/ManageComesOnOpening7": () => <MenuGainsAlone opening={7} />,
  "feel-reach-fixture/ManageComesOnOpening8": () => <MenuGainsAlone opening={8} />,
  "feel-reach-fixture/ChoiceAgainAdds": () => <ChoiceAgainAdds />,
  "feel-reach-fixture/ChoiceAgainAddsPlain": () => <ChoiceAgainAdds plain />,
  "feel-reach-fixture/ChoiceAgainAddsThenLost": () => <ChoiceAgainAdds clears />,
  "feel-reach-fixture/ChoiceAgainAddsThenLostPlain": () => <ChoiceAgainAdds clears plain />,
  "feel-reach-fixture/ChoiceAgainAddsUndo": () => <ChoiceAgainAdds undoes />,
  "feel-reach-fixture/ChoiceAgainAddsUndoPlain": () => <ChoiceAgainAdds undoes plain />,
  "feel-reach-fixture/ChoiceAgainAddsUndoAlone": () => <ChoiceAgainAdds alone undoes />,
  "feel-reach-fixture/ChoiceAgainAddsUndoAlonePlain": () => <ChoiceAgainAdds alone undoes plain />,
  "feel-reach-fixture/ChoiceAgainOrOtherAdds": () => <ChoiceAgainAdds either />,
  "feel-reach-fixture/ChoiceAgainOrOtherAddsPlain": () => <ChoiceAgainAdds either plain />,
  "feel-reach-fixture/ChoiceAgainAddsConfirm": () => <ChoiceAgainAdds confirms />,
  "feel-reach-fixture/ChoiceAgainAddsConfirmPlain": () => <ChoiceAgainAdds confirms plain />,
  "feel-reach-fixture/ChoiceAgainOrArrowAdds": () => <ChoiceAgainAdds arrow="Undo" clears />,
  "feel-reach-fixture/ChoiceAgainOrArrowAddsPlain": () => <ChoiceAgainAdds arrow="Undo" clears plain />,
  "feel-reach-fixture/ChoiceAgainThenHelp": () => <ChoiceAgainAdds help="Two" />,
  "feel-reach-fixture/ChoiceHelpThenAgain": () => <ChoiceAgainAdds help="One" />,
  "feel-reach-fixture/ChoiceAgainThenHelpPlain": () => <ChoiceAgainAdds help="Two" plain />,
  "feel-reach-fixture/ChoiceHelpThenAgainPlain": () => <ChoiceAgainAdds help="One" plain />,
  "feel-reach-fixture/ChoiceAgainArrowHelps": () => <ChoiceAgainAdds arrow="Help" />,
  "feel-reach-fixture/ChoiceHelpsThenUndoes": () => <ChoiceAgainAdds help="OneThenUndo" />,
  "feel-reach-fixture/ChoiceAgainAddsUndoSticks": () => <ChoiceAgainAdds undoes sticks />,
  "feel-reach-fixture/ChoiceBehindAdds": () => <ChoiceAgainAdds behind />,
  "feel-reach-fixture/ChoiceBehindAddsPlain": () => <ChoiceAgainAdds behind plain />,
  "feel-reach-fixture/ManageComesThenFreshPage": () => <MenuGainsAlone chip opening={6} />,
  "feel-reach-fixture/ArrowAddsRow": () => <MenuGainsAlone />,
  "feel-reach-fixture/PopupRowsOpenAfter0": () => <PopupRowsLate after={0} opens />,
  "feel-reach-fixture/PopupRowsOpenAfter100": () => <PopupRowsLate after={100} opens />,
  "feel-reach-fixture/PopupRowsOpenAfter700": () => <PopupRowsLate after={700} opens />,
  "feel-reach-fixture/PopupRowsPickAfter400": () => <PopupRowsLate after={400} picks />,
  "feel-reach-fixture/PopupRowsPickDone": () => <PopupRowsLate after={0} picks done />,
  "feel-reach-fixture/PopupRowsAfter100": () => <PopupRowsLate after={100} />,
  "feel-reach-fixture/PopupRowsAfter400": () => <PopupRowsLate after={400} />,
  "feel-reach-fixture/PopupRowsAfter700": () => <PopupRowsLate after={700} />,
  "feel-reach-fixture/PopupRowsAfter900": () => <PopupRowsLate after={900} />,
  "feel-reach-fixture/PopupRowsAfter1200": () => <PopupRowsLate after={1200} />,
  "feel-reach-fixture/TypedRowsLate": TypedRowsLate,
  "feel-reach-fixture/KeyShownUnderMenu": KeyShownUnderMenu,
  "feel-reach-fixture/TypedReveal": TypedReveal,
  "feel-reach-fixture/TypedElsewhere": TypedElsewhere,
  "feel-reach-fixture/Covered": Covered,
  "feel-reach-fixture/OpenMenuCovers": OpenMenuCovers,
  "feel-reach-fixture/SharedBarUnderMenu": SharedBarUnderMenu,
  "feel-reach-fixture/UnrelatedPopupCover": UnrelatedPopupCover,
  "feel-reach-fixture/StackedPopups": () => <PopupLayers layers={2} />,
  "feel-reach-fixture/IgnoredPopup": () => <PopupLayers layers={1} ignored />,
  "feel-reach-fixture/ReopenedPopup": ReopenedPopup,
  "feel-reach-fixture/SharedBarRows": () => <SharedBarRows />,
  "feel-reach-fixture/SharedBarAmbiguous": () => <SharedBarRows ambiguous />,
  "feel-reach-fixture/RecycledRows": RecycledRows,
  "feel-reach-fixture/ShiftingRow": ShiftingRow,
  "feel-reach-fixture/FocusMissOnce": FocusMissOnce,
  "feel-reach-fixture/MenuOpeners": MenuOpeners,
  "feel-reach-fixture/TooltipContentKeys": TooltipContentKeys,
  "feel-reach-fixture/ChartTooltipWrapper": ChartTooltipWrapper,
  "feel-reach-fixture/Dismissed": Dismissed,
  "feel-reach-fixture/Guarded": () => <Guarded covers={false} />,
  "feel-reach-fixture/GuardedCovered": () => <Guarded covers />,
  "feel-reach-fixture/DelayedOpen": DelayedOpen,
  "feel-reach-fixture/Trickle": Trickle,
  "feel-reach-fixture/TrickleHeld": Object.assign((() => <Trickle />) as ComponentType, { holdIntervals: true }),
  "feel-reach-fixture/Played": withPlay(Revealed, async ({ canvasElement }) => canvasElement.querySelector<HTMLButtonElement>("[data-feel-reveal]")!.click()),
  "feel-reach-fixture/Catalogue": () => <AlikeList count={14} />,
  "feel-reach-fixture/CatalogueJump": () => <AlikeList count={14} jumpAt={5} />,
  "feel-reach-fixture/CatalogueOpens": () => <AlikeList count={14} opensAt={10} />,
  "feel-reach-fixture/TwoInstances": () => <div><AlikeList count={8} /><AlikeList count={8} /></div>,
  "feel-reach-fixture/SvgControl": SvgControl,
  "feel-reach-fixture/OnlyClosing": () => <div data-ending-style=""><button type="button">Leaving</button></div>,
  "feel-reach-fixture/BaseMenu": BaseMenu,
  "feel-reach-fixture/EmptyMenu": EmptyMenu,
  "feel-reach-fixture/LateEmptyPopup": LateEmptyPopup,
  "feel-reach-fixture/ModalSmooth": () => <Modal jump={false} />,
  "feel-reach-fixture/ModalJump": () => <Modal jump />,
  "feel-reach-fixture/ModalHides": () => <Modal jump={false} hides />,
  "feel-reach-fixture/ModalEscape": ModalEscape,
  "feel-reach-fixture/HoverBar": HoverBar,
  "feel-reach-fixture/BarMenu": BarMenu,
  "feel-reach-fixture/ClosingChoices": () => <ClosingChoices />,
  "feel-reach-fixture/ReplayCoveredOpener": () => <ReplayFailure cover />,
  "feel-reach-fixture/ReplayMissingTarget": () => <ReplayFailure cover={false} />,
  "feel-reach-fixture/ClosingMenu": () => <ClosingChoices menu />,
  "feel-reach-fixture/RowMenus": RowMenus,
  "feel-reach-fixture/KeyDraws": KeyDraws,
  "feel-reach-fixture/FillsAfterReset": FillsAfterReset,
  "feel-reach-fixture/FillsAfterPress": FillsAfterPress,
  "feel-reach-fixture/KeyMore": KeyMore,
  "feel-reach-fixture/SlotsTakenOver": SlotsTakenOver,
  "feel-reach-fixture/ChatRowsTakenOver": ChatRowsTakenOver,
  "feel-reach-fixture/HoldsItsPlace": HoldsItsPlace,
  "feel-reach-fixture/DrawsLate": DrawsLate,
  "feel-reach-fixture/DrawnBetweenLooks": DrawnBetweenLooks,
  "feel-reach-fixture/RevealsPastCap": RevealsPastCap,
  "feel-reach-fixture/ClosingCatalogue": () => <ClosingChoices count={14} />,
  "feel-reach-fixture/TooltipLate": TooltipLate,
  "feel-reach-fixture/ClosesItself": ClosesItself,
  "feel-reach-fixture/SameDoorTwice": SameDoorTwice,
  "feel-reach-fixture/HeldList": () => <HeldList holdMs={700} owedMs={500} />,
  "feel-reach-fixture/LongConversationFindOnly": () => <HeldList holdMs={700} owedMs={500} />,
  "feel-reach-fixture/HeldListHiddenOnly": () => <HeldList holdMs={700} owedMs={0} only="hidden" />,
  "feel-reach-fixture/HeldListOwedOnly": () => <HeldList holdMs={700} owedMs={0} only="owed" />,
  "feel-reach-fixture/HeldListNeverBoots": () => <HeldList holdMs={300} owedMs={0} never />,
  "feel-reach-fixture/SlowModalEscape": () => <SlowModalEscape stuck={false} />,
  "feel-reach-fixture/StuckModal": () => <SlowModalEscape stuck />,
  "feel-reach-fixture/TwoSheetsLeaving": () => <TwoSheets leaveMs={400} />,
  "feel-reach-fixture/TwoSheetsGone": () => <TwoSheets leaveMs={0} />,
  "feel-reach-fixture/ReusedOwnedPopup": ReusedOwnedPopup,
  "feel-reach-fixture/CatalogueScrolls": CatalogueScrolls,
  "feel-reach-fixture/SlidesUnderPointer": SlidesUnderPointer,
  "feel-reach-fixture/CoveredOnce": CoveredOnce,
  "feel-reach-fixture/ScrollerWithViewer": ScrollerWithViewer,
  "feel-reach-fixture/KeyOpensViewer": KeyOpensViewer,
  "feel-reach-fixture/FocusTipLate": () => <FocusTip><LateTip label="Second" /></FocusTip>,
  "feel-reach-fixture/FocusTipDisabled": () => <FocusTip><Tooltip content="Write a message first"><button type="button" aria-disabled="true">Send</button></Tooltip></FocusTip>,
  "feel-reach-fixture/FocusTipSuppressed": () => <FocusTip><LateTip label="More" menu /></FocusTip>,
  "feel-reach-fixture/FocusTipHop": () => <FocusTip><LateTip label="Hop" hop /></FocusTip>,
  "feel-reach-fixture/FocusTipLeaves": () => <FocusTip><LateTip label="Leaves" leave /></FocusTip>,
  "feel-reach-fixture/FocusTipSlow": () => <FocusTip><LateTip label="Slow" slow /></FocusTip>,
  "feel-reach-fixture/FocusTipStray": () => <FocusTip><LateTip label="Stray" stray /></FocusTip>,
  "feel-reach-fixture/FocusTipTwo": () => (
    <FocusTip>
      <Tooltip content="Write a message first"><button type="button" aria-disabled="true">Send</button></Tooltip>
      <button type="button">Second</button>
      <Tooltip content="Nothing to attach yet"><button type="button" aria-disabled="true">Attach</button></Tooltip>
    </FocusTip>
  ),
  "feel-reach-fixture/FocusTipChanged": FocusTipChanged,
  "feel-reach-fixture/GrowsAbove": GrowsAbove,
  "feel-reach-fixture/GrowsIn": GrowsIn,
  "feel-reach-fixture/StealsFocus": StealsFocus,
  "feel-reach-fixture/SearchFocusesLate": SearchFocusesLate,
  "feel-reach-fixture/ViewerReturnsFocus": ViewerReturnsFocus,
  "feel-reach-fixture/SubmitStopped": SubmitStopped,
  "feel-reach-fixture/LeavesPage": LeavesPage,
  "feel-reach-fixture/ShortList": () => <AlikeList count={12} />,
  "feel-reach-fixture/PortalBesideLiveRegion": PortalBesideLiveRegion,
  "feel-reach-fixture/Exiting": () => <div><div data-ending-style=""><button type="button">Leaving</button></div><button type="button">Staying</button></div>,
  "feel-reach-fixture/SlideIn": SlideIn,
  "feel-reach-fixture/ReopenSlide": ReopenSlide,
  "feel-reach-fixture/TooltipGroup": TooltipGroup,
  "feel-reach-fixture/TooltipOnMenuTrigger": TooltipOnMenuTrigger,
  "feel-reach-fixture/TipTakesPlace": TipTakesPlace,
  "feel-reach-fixture/CappedTipTakesPlace": CappedTipTakesPlace,
  "feel-reach-fixture/CappedTipGlidesToPlace": () => <CappedTipTakesPlace glide />,
  "feel-reach-fixture/MovesBeforePress": MovesBeforePress,
  "feel-reach-fixture/FoldsWhenLeft": FoldsWhenLeft,
  "feel-reach-fixture/FanSlidesOver": FanSlidesOver,
  "feel-reach-fixture/LandsLate": LandsLate,
  "feel-reach-fixture/HoverPanel": HoverPanel,
  "feel-reach-fixture/ShutWhileClosing": ShutWhileClosing,
  "feel-reach-fixture/PanelSwitch": PanelSwitch,
  "feel-reach-fixture/OwnedPanels": OwnedPanels,
  "feel-reach-fixture/InPlaceStandIn": InPlace,
  "feel-reach-fixture/InPlaceOwnState": () => <InPlace toggle />,
  "feel-reach-fixture/InPlaceSwap": () => <InPlace swap />,
  "feel-reach-fixture/InPlaceSteady": () => <InPlace steady />,
  "feel-reach-fixture/InPlacePassing": InPlacePassing,
  "feel-reach-fixture/InPlaceOneStep": () => <InPlaceOneStep />,
  "feel-reach-fixture/InPlaceIcons": () => <InPlaceOneStep icons />,
  "feel-reach-fixture/InPlaceInline": () => <InPlaceOneStep inline />,
  "feel-reach-fixture/InPlacePanels": () => <InPlaceOneStep panels />,
  "feel-reach-fixture/InPlaceList": () => <InPlaceList />,
  "feel-reach-fixture/InPlaceLoading": () => <InPlaceList panel />,
  "feel-reach-fixture/InPlaceHandover": () => <InPlaceHandover />,
  "feel-reach-fixture/InPlaceHandoverField": () => <InPlaceHandover field />,
  "feel-reach-fixture/InPlaceAtOnce": InPlaceAtOnce,
  "feel-reach-fixture/InPlaceEnabled": InPlaceEnabled,
  "feel-reach-fixture/InPlaceHeldOff": () => <InPlaceHeldOff by="aria-disabled" />,
  "feel-reach-fixture/InPlaceMarkedOff": () => <InPlaceHeldOff by="data-disabled" />,
  "feel-reach-fixture/InPlaceConfirm": () => <InPlaceConfirm />,
  "feel-reach-fixture/InPlaceConfirmAfter": () => <InPlaceConfirm clear />,
  "feel-reach-fixture/InPlaceTwoOwners": () => <InPlaceTwoOwners />,
  "feel-reach-fixture/InPlaceOwnerStays": () => <InPlaceTwoOwners then="stays" />,
  "feel-reach-fixture/InPlaceOwnerGoes": () => <InPlaceTwoOwners then="goes" />,
  "feel-reach-fixture/InPlaceOwnerHidden": () => <InPlaceOwnerHidden />,
  "feel-reach-fixture/InPlaceOwnerDrawn": () => <InPlaceOwnerHidden drawn />,
  "feel-reach-fixture/InPlaceSwapped": () => <InPlaceSwapped />,
  "feel-reach-fixture/InPlaceRelabelled": () => <InPlaceSwapped relabel />,
  "feel-reach-fixture/InPlaceForGood": () => <InPlaceSwapped forGood />,
  "feel-reach-fixture/InPlaceForGoodBetween": () => <InPlaceSwapped forGood between />,
  "feel-reach-fixture/InPlaceSwappedOptions": () => <InPlaceSwapped options />,
  "feel-reach-fixture/InPlaceUnreached": InPlaceUnreached,
  "feel-reach-fixture/InPlaceUnreachedPanel": InPlaceUnreachedPanel,
  "feel-reach-fixture/InPlaceKeyless": InPlaceKeyless,
  "feel-reach-fixture/InPlaceRoving": () => <div role="menuitem" tabIndex={-1} {...inPlacePart("extra")} style={{ width: 120, height: 40 }}>Rename</div>,
  "feel-reach-fixture/InPlaceChooser": InPlaceChooser,
  "feel-reach-fixture/InPlaceSibling": InPlaceSibling,
  "feel-reach-fixture/InPlaceLate": InPlaceLate,
  "feel-reach-fixture/InPlaceOnce": InPlaceOnce,
  "feel-reach-fixture/InPlaceDrawnIn": () => <InPlaceDrawnIn />,
  "feel-reach-fixture/InPlaceBar": () => <InPlaceDrawnIn bar />,
  "feel-reach-fixture/InPlaceFilled": () => <InPlaceDrawnIn filled />,
  "feel-reach-fixture/InPlaceSvgButtons": InPlaceSvgButtons,
  "feel-reach-fixture/UntilFound": UntilFound,
  "feel-reach-fixture/UntilFoundPress": UntilFoundPress,
  "feel-reach-fixture/CoveredOnHover": CoveredOnHover,
  "feel-reach-fixture/ClippedOnHover": ClippedOnHover,
  "feel-reach-fixture/HiddenInRow": HiddenInRow,
  "feel-reach-fixture/ClosedUntilFound": ClosedUntilFound,
  "feel-reach-fixture/MountsClosed": MountsClosed,
  "feel-reach-fixture/SlidingCatalogue": SlidingCatalogue,
  "feel-reach-fixture/PointerlessClose": PointerlessClose,
  "feel-reach-fixture/GoneUnderCover": GoneUnderCover,
  "feel-reach-fixture/NoFocus": () => <div role="option" aria-selected="false" style={{ width: 120, height: 40 }}>Takes no focus</div>,
  "feel-reach-fixture/HoverCovers": HoverCovers,
  "feel-reach-fixture/HoverReveals": HoverReveals,
  "feel-reach-fixture/Chips": Chips,
  "feel-reach-fixture/FanOut": FanOut,
  "feel-reach-fixture/CoveredClear": CoveredClear,
  "feel-reach-fixture/CollapsesWhileMoving": CollapsesWhileMoving,
  "feel-reach-fixture/ShiftingChips": ShiftingChips,
  "feel-reach-fixture/ShiftedOpener": ShiftedOpener,
  "feel-reach-fixture/LateOpener": () => <ShiftedOpener replay="late" />,
  "feel-reach-fixture/OtherOpener": () => <ShiftedOpener replay="other" />,
  "feel-reach-fixture/PressShiftedOpener": () => <ShiftedOpener onPress />,
  "feel-reach-fixture/PressOtherOpener": () => <ShiftedOpener replay="other" onPress />,
  "feel-reach-fixture/ClosesOnSecondPress": ClosesOnSecondPress,
  "feel-reach-fixture/PlayFailsAfterward": withPlay(Dismissed, async ({ canvasElement }) => {
    // Dismissing marks the page, and the play function fails on every render after that: on the sweep's fresh render.
    if (canvasElement.ownerDocument.body.hasAttribute("data-feel-dismissed")) throw new Error("the story was dismissed before");
    canvasElement.querySelector("button")!.addEventListener("click", () => canvasElement.ownerDocument.body.setAttribute("data-feel-dismissed", ""));
  }),
  // A play function that waits for what never comes, with a deadline of 1 s.
  "feel-reach-fixture/PlayNeverEnds": Object.assign(withPlay(HoverReveals, () => new Promise<void>(() => {})), { playDeadlineMs: 1000 }),
  "feel-reach-fixture/PlayFails": withPlay(Revealed, async () => {
    throw new Error("the story never reached the state it shows");
  }),
  "feel-reach-fixture/ScrolledOutWhileSettling": ScrolledOutWhileSettling,
  "feel-reach-fixture/YankedClippedRow": YankedClippedRow,
};
