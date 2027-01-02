import { StrictMode, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Menu as BaseUiMenu } from "@base-ui/react/menu";
import { createPortal, flushSync } from "react-dom";
import { spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { ReactionBar, type Reaction } from "@/registry/ouro/components/ouro/reaction-bar/reaction-bar";
import { ThreadRail } from "@/registry/ouro/components/ouro/thread-rail/thread-rail";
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
 * takes the bar away, and the bar comes back only when the pointer comes into an item again, `delay` ms later; the first
 * time, it shows at once, unless `late`. Which of the sweep's looks sees a bar first depends on the delay and the
 * runner's speed, so the stories below spread the delay from a hover's own time to past an item's whole visit. With
 * `actions`, the bar holds that many alike buttons of one Ouro part, each bar a component of its own or, when `shared`, all
 * of them the list's; the item at `barless` has no bar.
 */
function HoverBar({ delay = 600, late = false, items = 3, actions, shared = false, barless }: { delay?: number; late?: boolean; items?: number; actions?: number; shared?: boolean; barless?: number }) {
  const [shown, setShown] = useState<number | null>(null);
  const first = useRef(!late);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const enter = (item: number) => {
    clearTimeout(timer.current);
    if (item === barless) return;
    if (first.current) {
      first.current = false;
      setShown(item);
      return;
    }
    timer.current = setTimeout(() => setShown(item), delay);
  };
  return (
    <ul data-ouro={shared ? "fixture-bar" : undefined} style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      {Array.from({ length: items }, (_, item) => (
        <li key={item} tabIndex={0} onPointerEnter={() => enter(item)} style={{ height: 80, position: "relative" }}>
          Item {item}
          {shown === item && actions && (
            <div data-ouro={shared ? undefined : "fixture-bar"} style={{ position: "absolute", insetInlineEnd: 8, top: 8 }}>
              {Array.from({ length: actions }, (_, action) => (
                <button key={action} type="button" data-ouro-control="fixture-bar" data-ouro-part="action" onClick={() => setShown(null)}>Act {action}</button>
              ))}
            </div>
          )}
          {shown === item && !actions && <button type="button" style={{ position: "absolute", insetInlineEnd: 8, top: 8 }} onClick={() => setShown(null)}>Done</button>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Rows whose bar shows late with no timer set in the hover's own events: by an effect that follows the hover (`effect`), or
 * by CSS alone. With `nothing`, each row's timer shows no control, as a row that only counts how long it was read. With
 * `ticks`, the story also sets a timer of its own every 300 ms.
 */
function QuietLateRows({ by, rows = 3, ticks = false }: { by: "effect" | "css" | "nothing"; rows?: number; ticks?: boolean }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!ticks) return;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => { timer = setTimeout(() => { setTick((tick) => tick + 1); next(); }, 300); };
    next();
    return () => clearTimeout(timer);
  }, [ticks]);
  const [over, setOver] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (over === null || by === "css") return;
    const timer = setTimeout(() => setShown(over), 1400);
    return () => clearTimeout(timer);
  }, [over, by]);
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      <style>{".quiet-late>button{visibility:hidden}.quiet-late:hover>button{visibility:visible;transition:visibility 0s 1.4s}"}</style>
      {Array.from({ length: rows }, (_, row) => (
        <li key={row} tabIndex={0} className={by === "css" ? "quiet-late" : undefined} onPointerEnter={() => setOver(row)} onPointerLeave={() => { setOver(null); setShown(null); }} style={{ height: 60, position: "relative" }}>
          Row {row}
          {(by === "css" || (by === "effect" && shown === row)) && <button type="button" style={{ position: "absolute", insetInlineEnd: 8, top: 8 }}>Done</button>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Rows whose hover shows More late: by a 200 ms timer whose change an effect follows with one of 1.2 s (`staged`), or by
 * CSS that also fades it in (`fade`). With `card`, each row shows a link in the body instead, there while the pointer is on the row or the link; with `inside`, each row holds
 * a button the pointer may come in through, and only the row sets a timer.
 */
function LateRows({ kind, rows }: { kind: "staged" | "fade" | "card" | "inside" | "mixed"; rows: number }) {
  const [over, setOver] = useState<number | null>(null);
  const [meant, setMeant] = useState<number | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (over === null || kind === "fade") return;
    const timer = setTimeout(() => (kind === "staged" ? setMeant : setShown)(over), kind === "staged" ? 200 : 1400);
    return () => clearTimeout(timer);
  }, [over, kind]);
  useEffect(() => {
    if (meant === null) return;
    const timer = setTimeout(() => setShown(meant), 1200);
    return () => clearTimeout(timer);
  }, [meant]);
  const leave = () => { setOver(null); setMeant(null); setShown(null); };
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      <style>{".late-fade>button{visibility:hidden;opacity:0}.late-fade:hover>button{visibility:visible;opacity:1;transition:visibility .3s 1.3s,opacity .3s 1.3s}"}</style>
      {Array.from({ length: rows }, (_, row) => (
        <li key={row} tabIndex={0} className={kind === "fade" ? "late-fade" : undefined} onPointerEnter={() => setOver(row)} onPointerLeave={leave} style={{ height: 60, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          Row {row}
          {kind === "inside" && <button type="button">Open {row}</button>}
          {kind === "mixed" && over === row && <button type="button">Quick</button>}
          {(kind === "fade" || (shown === row && kind !== "card")) && <button type="button">More</button>}
          {shown === row && kind === "card" && createPortal(<div id="late-card" style={{ position: "fixed", insetInlineEnd: 0, bottom: 0 }}><a href="#late">About {row}</a></div>, document.body)}
        </li>
      ))}
    </ul>
  );
}

/**
 * One row whose More comes in two stages: after a delayed animation of 300 ms, by CSS 800 ms later (`animated`), or by the same
 * timer of `every` ms twice, with a first stage that keeps the page busy for 150 ms. Two of 900 ms pass the 1.5 s a hover may take, and its More says it opens a menu.
 */
function LateTwoStages({ animated = false, every = 500 }: { animated?: boolean; every?: number }) {
  const [over, setOver] = useState(false);
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (!over || animated || stage === 2) return;
    const timer = setTimeout(() => setStage((now) => now + 1), every);
    return () => clearTimeout(timer);
  }, [over, stage, animated, every]);
  useLayoutEffect(() => {
    if (animated || stage !== 1) return;
    for (const start = performance.now(); performance.now() - start < 150;);
  }, [animated, stage]);
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      <style>{"@keyframes late-first{to{outline-color:red}}@keyframes late-second{from{visibility:hidden}to{visibility:visible}}.late-first{animation:late-first 1ms .3s}.late-second{animation:late-second 1ms .8s both}"}</style>
      <li tabIndex={0} className={animated && over ? "late-first" : undefined} onAnimationEnd={(event) => { if (event.animationName === "late-first") setStage(2); }} onPointerEnter={() => setOver(true)} onPointerLeave={() => { setOver(false); setStage(0); }} style={{ height: 60, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        Row
        {stage === 2 && <button type="button" aria-haspopup={every > 800 ? "menu" : undefined} className={animated ? "late-second" : undefined}>More</button>}
      </li>
    </ul>
  );
}

/** A comment that holds a reply, each showing More 1.4 s after the pointer comes into it. */
function LateNested({ reply = false }: { reply?: boolean }) {
  const [over, setOver] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(() => setShown(true), 1400);
    return () => clearTimeout(timer);
  }, [over]);
  return (
    <div role="group" aria-label={reply ? "Reply" : "Comment"} tabIndex={0} onPointerEnter={() => setOver(true)} onPointerLeave={() => { setOver(false); setShown(false); }} style={{ position: "relative", width: reply ? 200 : 320, height: reply ? 50 : 160 }}>
      {reply ? "Reply" : "Comment"}
      {!reply && <div style={{ position: "absolute", insetInlineStart: 40, bottom: 0 }}><LateNested reply /></div>}
      {shown && <button type="button" style={{ position: "absolute", insetInlineEnd: 0, top: 0 }}>More</button>}
    </div>
  );
}

/**
 * Rows with a hover that never comes to its end: while the pointer is there, each frame clears the row's timer of 1.4 s and
 * sets it again. However slow the runner, the pointer leaves each before it runs.
 */
function LateNever() {
  const [over, setOver] = useState<number | null>(null);
  useEffect(() => {
    if (over === null) return;
    let timer: ReturnType<typeof setTimeout>;
    let frame = 0;
    const again = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {}, 1400);
      frame = requestAnimationFrame(again);
    };
    again();
    return () => { clearTimeout(timer); cancelAnimationFrame(frame); };
  }, [over]);
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      {[0, 1, 2, 3, 4].map((row) => <li key={row} tabIndex={0} onPointerEnter={() => setOver(row)} onPointerLeave={() => setOver(null)} style={{ height: 40 }}>Row {row}</li>)}
    </ul>
  );
}

/** Ten buttons, no two of a kind to the sweep because each sits one element deeper, beside text that grows every 50 ms. */
function TickingKinds() {
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setTicks((count) => count + 1), 50);
    return () => clearTimeout(timer);
  }, [ticks]);
  const deep = (depth: number, label: number): ReactNode => depth === 0 ? <button type="button">Choice {label}</button> : <div>{deep(depth - 1, label)}</div>;
  return (
    <div>
      {Array.from({ length: 10 }, (_, index) => <div key={index}>{deep(index, index)}</div>)}
      <p>{ticks}</p>
    </div>
  );
}

/** Three rows that take no focus, each with Open one element down and More beside it, which CSS shows 1.4 s after the pointer comes into the row. */
function LateCssRows() {
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      <style>{".late-row>.late-more{visibility:hidden}.late-row:hover>.late-more{visibility:visible;transition:visibility 0s 1.4s}"}</style>
      {[0, 1, 2].map((row) => (
        <li key={row} className="late-row" style={{ height: 60, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div><button type="button">Open {row}</button></div>
          <span className="late-more"><button type="button">More</button></span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Three items whose bar shows `delay` ms after the pointer comes in, unless it comes into another item first. With `leaves`,
 * the bar has Mark read, which leaves for good on its press, and Reply, which hides the bar until the pointer comes in
 * again. Otherwise it has Done, which hides nothing, and the list ends with Load more. `crowd` adds that many alike buttons;
 * the item at `barless` has no bar.
 */
function LateBar({ delay, leaves = false, pressed = false, crowd = 0, barless }: { delay: number; leaves?: boolean; pressed?: boolean; crowd?: number; barless?: number }) {
  const [shown, setShown] = useState<number | null>(null);
  const [read, setRead] = useState<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const enter = (item: number) => {
    clearTimeout(timer.current);
    if (pressed && item === 0) setShown(item);
    else if (item !== barless) timer.current = setTimeout(() => setShown(item), delay);
  };
  return (
    <div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
        {[0, 1, 2].map((item) => (
          <li key={item} tabIndex={0} onPointerEnter={() => enter(item)} onPointerDown={(event) => pressed && event.target === event.currentTarget && setShown(item)} style={{ height: 60, position: "relative" }}>
            Item {item}
            {shown === item && (
              <div style={{ position: "absolute", insetInlineEnd: 8, top: 8 }}>
                {leaves && <span>{!read.includes(item) && <button type="button" onClick={() => setRead((all) => [...all, item])}>Mark read</button>}</span>}
                <span><button type="button" onClick={() => leaves && setShown(null)}>{leaves ? "Reply" : "Done"}</button></span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {!leaves && <button type="button">Load more</button>}
      {crowd > 0 && (
        <div data-ouro="fixture-crowd" style={{ width: 600 }}>
          {Array.from({ length: crowd }, (_, index) => <button key={index} type="button" data-ouro-control="fixture-crowd" data-ouro-part="one">{index}</button>)}
        </div>
      )}
    </div>
  );
}

/**
 * Rows whose bar shows as the pointer comes in, until another row's does: Reply and Edit in the first row, Reply in the
 * others. With `reply`, the others' Reply shows only once the pointer has rested there that many ms with no press, so the
 * sweep, which presses each row it visits, first sees it when it comes back to wait. With `edit`, the others have Edit too,
 * shown in that way. `held` lets a press leave the timers running, so a runner may first see a Reply after its row's own press.
 */
function UnevenBars({ rows, reply = 0, edit, held = false }: { rows: number; reply?: number; edit?: number; held?: boolean }) {
  const [shown, setShown] = useState<{ row: number; edit: boolean } | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const stop = () => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  };
  useEffect(() => stop, []);
  const enter = (row: number) => {
    stop();
    const show = () => setShown((now) => (now?.row === row ? now : { row, edit: row === 0 }));
    if (row === 0 || reply === 0) show();
    else timers.current.push(setTimeout(show, reply));
    if (row > 0 && edit !== undefined) timers.current.push(setTimeout(() => setShown({ row, edit: true }), edit));
  };
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      {Array.from({ length: rows }, (_, row) => (
        <li key={row} tabIndex={0} onPointerEnter={() => enter(row)} onPointerLeave={stop} onPointerDown={held ? undefined : stop} style={{ height: 32, position: "relative" }}>
          Message {row}
          {shown?.row === row && (
            <div style={{ position: "absolute", insetInlineEnd: 8, top: 4 }}>
              <span><button type="button">Reply</button></span>
              {shown.edit && <span><button type="button">Edit</button></span>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Rows that take focus, each with a Mark read button that leaves for good on its press. */
function NoticeRows({ rows }: { rows: number }) {
  const [read, setRead] = useState<number[]>([]);
  return (
    <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
      {Array.from({ length: rows }, (_, row) => (
        <li key={row} tabIndex={0} style={{ height: 48 }}>
          Notice {row}
          {!read.includes(row) && <button type="button" onClick={() => setRead((all) => [...all, row])}>Mark read</button>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Six cards that take focus, then `adds` buttons, each putting Undo in a card of its own when pressed: no hover shows one.
 * The first of them is for card `from`. With `bar`, a card also shows Pin that many ms after the pointer comes in: after Undo, or with
 * `fixed` always in the card's first place, with Undo in its second. With `slow`, the first card shows Pin at once, those from
 * `from` on after `bar` ms, and the others after 300 ms or on their own press, whichever is first. With `own`, every card but the
 * first gets Undo for good on its own press, and Pin only once the pointer rests there `bar` ms after that. With `soon`, a card that has
 * Undo shows Pin as soon as the pointer comes in, so the hover that goes to Undo shows Pin. Card `pinned` says Unpin instead. `crowd` adds that many alike buttons.
 */
function PressShowsInCard({ adds = 1, from = 0, bar, fixed = false, slow = false, own = false, soon = false, pinned, crowd = 0 }: { adds?: number; from?: number; bar?: number; fixed?: boolean; slow?: boolean; own?: boolean; soon?: boolean; pinned?: number; crowd?: number }) {
  const [undo, setUndo] = useState<number[]>([]);
  const [shown, setShown] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const enter = (card: number) => {
    clearTimeout(timer.current);
    if (((slow || own) && card === 0) || (soon && undo.includes(card))) setShown(card);
    else if (bar !== undefined) timer.current = setTimeout(() => setShown(card), slow && card < from ? 300 : bar);
  };
  const leave = () => (slow || own) && clearTimeout(timer.current);
  const press = (card: number) => {
    if (slow && card < from) setShown(card);
    if (!own || card === 0) return;
    clearTimeout(timer.current);
    setUndo((all) => all.includes(card) ? all : [...all, card]);
  };
  return (
    <div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
        {[0, 1, 2, 3, 4, 5].map((card) => (
          <li key={card} tabIndex={0} onPointerEnter={() => enter(card)} onPointerLeave={leave} onPointerDown={() => press(card)} style={{ height: 48, position: "relative" }}>
            Card {card}
            {fixed && <><span>{shown === card && <button type="button">{card === pinned ? "Unpin" : "Pin"}</button>}</span><span>{undo.includes(card) && <button type="button">Undo</button>}</span></>}
            {!fixed && undo.includes(card) && (own ? <span><button type="button">Undo</button></span> : from > 0 ? <span><b><button type="button">Undo</button></b></span> : <button type="button">Undo</button>)}
            {!fixed && shown === card && <span style={{ position: "absolute", insetInlineEnd: 8, top: 8 }}><button type="button">{card === pinned ? "Unpin" : "Pin"}</button></span>}
          </li>
        ))}
      </ul>
      {Array.from({ length: adds }, (_, card) => <button key={card} type="button" onClick={() => setUndo((all) => [...all, from + card])}>Add {from + card}</button>)}
      {crowd > 0 && (
        <div data-ouro="fixture-crowd" style={{ width: 600 }}>
          {Array.from({ length: crowd }, (_, index) => <button key={index} type="button" data-ouro-control="fixture-crowd" data-ouro-part="one">{index}</button>)}
        </div>
      )}
    </div>
  );
}

/**
 * Four rows, then Load more. The first three each have Mark read, which leaves for good on its press. The last shows Reply
 * `delay` ms after the pointer comes in, and pressing it hides it until the pointer comes in again.
 */
function NoticesThenBar({ delay }: { delay: number }) {
  const [read, setRead] = useState<number[]>([]);
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
        {[0, 1, 2].map((row) => (
          <li key={row} tabIndex={0} style={{ height: 48 }}>
            Notice {row}
            {!read.includes(row) && <button type="button" onClick={() => setRead((all) => [...all, row])}>Mark read</button>}
          </li>
        ))}
        <li tabIndex={0} onPointerEnter={() => { clearTimeout(timer.current); timer.current = setTimeout(() => setShown(true), delay); }} style={{ height: 48 }}>
          Message
          {shown && <button type="button" onClick={() => setShown(false)}>Reply</button>}
        </li>
      </ul>
      <button type="button">Load more</button>
    </div>
  );
}

/**
 * A panel that shows Pin while the pointer is in it and holds one chip, then Add A and Add B, which each add a chip and leave.
 * A chip leaves on its press, so on a fresh render the second lands where the first was, and Pin is alike to it.
 */
function ChipsBesideHover() {
  const [over, setOver] = useState(false);
  const [chips, setChips] = useState(["Chip"]);
  const [added, setAdded] = useState<string[]>([]);
  return (
    <div>
      <div tabIndex={0} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} style={{ height: 120, width: 320 }}>
        <div style={{ height: 40 }}>{over && <button type="button">Pin</button>}</div>
        <div style={{ height: 40 }}>
          {chips.map((chip) => <button key={chip} type="button" onClick={() => chip !== "Chip" && setChips((all) => all.filter((other) => other !== chip))}>{chip}</button>)}
        </div>
      </div>
      {["A", "B"].filter((name) => !added.includes(name)).map((name) => (
        <button key={name} type="button" onClick={() => { setAdded((all) => [...all, name]); setChips((all) => [...all, name]); }}>Add {name}</button>
      ))}
    </div>
  );
}

/**
 * Two rows a hover shows nothing in, then Add A and Add B. Each leaves on its press and puts a row after the ones
 * added before it and above the two, whose Mark read leaves on its press too: B's row is second, and first on a fresh render
 * without A's.
 */
function RowsAddedAbove() {
  const [added, setAdded] = useState<string[]>([]);
  const [read, setRead] = useState<string[]>([]);
  return (
    <div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
        {[...added, "Done 1", "Done 2"].map((row) => (
          <li key={row} tabIndex={0} style={{ height: 48 }}>
            {row}
            {added.includes(row) && !read.includes(row) && <button type="button" onClick={() => setRead((all) => [...all, row])}>Mark read</button>}
          </li>
        ))}
      </ul>
      {["A", "B"].filter((name) => !added.includes(name)).map((name) => (
        <button key={name} type="button" onClick={() => setAdded((all) => [...all, name])}>Add {name}</button>
      ))}
    </div>
  );
}

/** Twelve cards a hover shows nothing in, then Finish, whose press shows three kinds of button in the first card. */
function PressShowsKinds() {
  const [finished, setFinished] = useState(false);
  return (
    <div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
        {Array.from({ length: 12 }, (_, card) => (
          <li key={card} tabIndex={0} style={{ height: 40 }}>
            Card {card}
            {finished && card === 0 && <><button type="button">Undo</button><span><button type="button">Share</button></span><b><button type="button">Rate</button></b></>}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setFinished(true)}>Finish</button>
    </div>
  );
}

/** A pane before a list: an item's hover fills it with eight buttons that each leave for good on their press. */
function HoverPaneFull() {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState([0, 1, 2, 3, 4, 5, 6, 7]);
  return (
    <div>
      <div tabIndex={0} style={{ height: 340, width: 320 }}>
        Details
        {[0, 1, 2, 3, 4, 5, 6, 7].map((entry) => (
          <div key={entry} style={{ height: 36 }}>
            {open && left.includes(entry) && <button type="button" onClick={() => setLeft((all) => all.filter((other) => other !== entry))}>Dismiss {entry}</button>}
          </div>
        ))}
      </div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
        <li tabIndex={0} onPointerEnter={() => setOpen(true)} style={{ height: 60 }}>Item</li>
      </ul>
    </div>
  );
}

/** A pane before a list: an item's hover shows Open in the pane, and pressing the item hides it until the pointer comes into an item again. */
function HoverPane() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div tabIndex={0} style={{ height: 80, width: 320, position: "relative" }}>
        Details
        {open && <button type="button" style={{ position: "absolute", insetInlineEnd: 8, top: 8 }}>Open</button>}
      </div>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, width: 320 }}>
        {[0, 1].map((item) => (
          <li key={item} tabIndex={0} onPointerEnter={() => setOpen(true)} onClick={() => setOpen(false)} style={{ height: 80 }}>Item {item}</li>
        ))}
      </ul>
    </div>
  );
}

/** Eight notices that each leave on their press, in a region that takes focus or, for comparison, one that does not. */
function Notices({ focusable = false }: { focusable?: boolean }) {
  const [left, setLeft] = useState([0, 1, 2, 3, 4, 5, 6, 7]);
  return (
    <div tabIndex={focusable ? 0 : undefined} style={{ width: 320, padding: 16 }}>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((notice) => (
        <div key={notice} style={{ height: 40 }}>
          {left.includes(notice) && <button type="button" onClick={() => setLeft((all) => all.filter((other) => other !== notice))}>Dismiss {notice}</button>}
        </div>
      ))}
    </div>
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
 * A thread its opener's press shows, which takes focus: Tab from the rail lands on Close and shows Close's tooltip, which
 * is Close's and not the rail's. Close's one press takes the rail away, tooltip and all.
 */
function KeyOpensOntoTip() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ display: "flex", height: 520, overflow: "hidden" }}>
      <div style={{ flex: 1, minWidth: 0, padding: 16 }}>
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen(true)}>Show thread</Button>
      </div>
      {open && (
        <ThreadRail label="Thread" title="Replies" detail="Design reviews" meta="2 replies" onClose={() => setOpen(false)} className="w-96 max-w-[65%]">
          <MessageList label="Replies" className="min-h-0 flex-1">
            <Message role="user" name="Ana Lind">The engine notes are attached.</Message>
            <Message role="user" name="Fen">Shipped the settings page this morning.</Message>
          </MessageList>
          <Composer label="Reply in thread" onSend={() => {}} />
        </ThreadRail>
      )}
    </div>
  );
}

const quickReactions = [
  { key: "like", label: "Like", emoji: "👍" },
  { key: "heart", label: "Heart", emoji: "❤️" },
  { key: "laugh", label: "Laugh", emoji: "😄" },
];

/** A message's reactions: a key on one adds or takes it away and moves focus on, onto a control whose tooltip then shows. */
function KeyReactsOntoTip() {
  const [reactions, setReactions] = useState<Reaction[]>([{ key: "like", label: "Like", emoji: "👍", count: 2, mine: true, tooltip: "You and Jo Rivera" }]);
  const react = (key: string) => setReactions((now) => {
    const found = now.find((reaction) => reaction.key === key);
    const option = quickReactions.find((other) => other.key === key)!;
    if (!found) return [...now, { ...option, count: 1, mine: true, tooltip: "You" }];
    return now.map((reaction) => (reaction === found ? { ...reaction, count: reaction.count + (reaction.mine ? -1 : 1), mine: !reaction.mine } : reaction)).filter((reaction) => reaction.count > 0);
  });
  return <div style={{ padding: 48 }}><ReactionBar reactions={reactions} quick={quickReactions} onReact={react} /></div>;
}

/**
 * Reactions with tooltips, each taken away by its press, which moves focus onto the next, as a message's do: a key's press
 * shows the next one's tooltip, and the next one keeps the name it had with the first still there.
 */
function KeyRemovesOntoTip() {
  const [left, setLeft] = useState(["Like", "Love", "Laugh"]);
  const row = useRef<HTMLDivElement>(null);
  const next = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (next.current !== undefined) row.current?.querySelectorAll("button")[Math.min(next.current, left.length - 1)]?.focus();
    next.current = undefined;
  }, [left]);
  return (
    <div ref={row} style={{ display: "flex", gap: 48, padding: 48 }}>
      {left.map((name, index) => (
        <Tooltip key={name} content={`You chose ${name}`}>
          <button type="button" onClick={() => { next.current = index; setLeft(left.filter((other) => other !== name)); }}>{name}</button>
        </Tooltip>
      ))}
    </div>
  );
}

/** A button a press puts another in the place of, which takes focus: one name for two controls, each with its own tooltip. */
function SwappedButton({ swapped, onSwap, before = "Edit", after = "Save", says = "Save your changes" }: { swapped: boolean; onSwap?: () => void; before?: string; after?: string; says?: string }) {
  const second = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (swapped) second.current?.focus();
  }, [swapped]);
  return swapped
    ? <Tooltip key="after" content={says}><button type="button" ref={second}>{after}</button></Tooltip>
    : <Tooltip key="before" content={`${before} the title`}><button type="button" onClick={onSwap}>{before}</button></Tooltip>;
}

/** Edit, whose press puts Save in its place: Save's tooltip shows under the name Edit's had, and is another tooltip. */
function KeySwapsOntoTip() {
  const [editing, setEditing] = useState(false);
  return <div style={{ padding: 48 }}><SwappedButton swapped={editing} onSwap={() => setEditing(true)} /></div>;
}

/** A key on one button turns the sound off and moves focus to the sound's own button, whose tooltip then says "Unmute", not "Mute". */
function KeyTurnsTip() {
  const [muted, setMuted] = useState(false);
  const sound = useRef<HTMLButtonElement>(null);
  return (
    <div style={{ display: "flex", gap: 48, padding: 48 }}>
      <button type="button" onClick={() => { setMuted(true); sound.current?.focus(); }}>Quiet</button>
      <Tooltip content={muted ? "Unmute" : "Mute"}><button type="button" ref={sound}>Sound</button></Tooltip>
    </div>
  );
}

/** Edit and Save beside a button with a tooltip of its own, whose menu is open at first and lies over them. */
function KeySwapsUnderMenu() {
  const [editing, setEditing] = useState(false);
  return (
    <div style={{ display: "flex", gap: 8, padding: 48 }}>
      <BaseUiMenu.Root defaultOpen modal={false}>
        <BaseUiMenu.Trigger render={<Tooltip content="More actions"><button type="button">More</button></Tooltip>} />
        <BaseUiMenu.Portal>
          <BaseUiMenu.Positioner side="right" sideOffset={4}>
            <BaseUiMenu.Popup className="feel-menu-popup">
              <BaseUiMenu.Item closeOnClick={false}>Rename</BaseUiMenu.Item>
            </BaseUiMenu.Popup>
          </BaseUiMenu.Positioner>
        </BaseUiMenu.Portal>
      </BaseUiMenu.Root>
      <SwappedButton swapped={editing} onSwap={() => setEditing(true)} />
    </div>
  );
}

/** Two buttons whose keys both show Save's tooltip: Peek's leaves a layer over Save that no pointer gets past, and Edit's does not. A press while Save shows puts View back, so a key shows Save whatever the pointer's presses left. */
function KeysShareTip() {
  const [by, setBy] = useState<"peek" | "edit">();
  return (
    <div style={{ display: "flex", gap: 48, padding: 48 }}>
      <div style={{ position: "relative" }}>
        <SwappedButton swapped={by !== undefined} before="View" />
        {by === "peek" && <div style={{ position: "absolute", inset: 0, background: "color-mix(in oklab, var(--background) 50%, transparent)" }} />}
      </div>
      <button type="button" onClick={() => setBy(by ? undefined : "peek")}>Peek</button>
      <button type="button" onClick={() => setBy(by ? undefined : "edit")}>Edit</button>
    </div>
  );
}

/** Edit and Save, with a tooltip on Save that never says the same twice, so nothing can show the one a key showed again. */
function KeyTipNeverAgain() {
  const [says, setSays] = useState<string>();
  return <div style={{ padding: 48 }}><SwappedButton swapped={says !== undefined} {...(says === undefined ? {} : { says })} onSwap={() => setSays(`Draft ${crypto.getRandomValues(new Uint32Array(1))[0]}`)} /></div>;
}

/** A recording's button, whose tooltip counts while it shows, so it never says what it said when the sweep found it. */
function TickingTip() {
  const [ticks, setTicks] = useState(1000);
  useEffect(() => {
    const timer = setInterval(() => setTicks((now) => now + 1), 20);
    return () => clearInterval(timer);
  }, []);
  return <div style={{ padding: 48 }}><Tooltip content={`Recorded ${ticks}`}><button type="button">Record</button></Tooltip></div>;
}

/** Edit, whose press puts Save in its place with a tooltip that says the same. A second trigger says its tooltip is open, so the page cannot tell whose either tooltip is. */
function TipsOfUnknownControls() {
  const [editing, setEditing] = useState(false);
  return (
    <div style={{ padding: 48 }}>
      <span data-base-ui-tooltip-trigger="" data-popup-open="" />
      <SwappedButton swapped={editing} onSwap={() => setEditing(true)} says="Edit the title" />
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
 * as a link that navigates does, so the sweep opens B again, fresh, to press its keys. With `reopened`, a panel says it is
 * open, and the one switched to carries the exit's mark too, as a panel opened again during its exit does for a frame. Here
 * it keeps the mark for 400ms, so the sweep's look meets it, then loses it while the other is still leaving, for 400ms
 * more. B then holds a Close part, and the area another after its panels, whose name depends on both panels beside it.
 */
function PanelSwitch({ reopened = false }: { reopened?: boolean }) {
  const [panels, setPanels] = useState<{ id: string; leaving: boolean; marked?: boolean }[]>([]);
  useEffect(() => {
    if (!panels.some((panel) => panel.leaving)) return;
    const marked = panels.some((panel) => panel.marked);
    const timer = setTimeout(() => setPanels((now) => marked ? now.map((panel) => ({ ...panel, marked: false })) : now.filter((panel) => !panel.leaving)), 400);
    return () => clearTimeout(timer);
  }, [panels]);
  const open = (id: string) => setPanels((now) => {
    const current = now.find((panel) => !panel.leaving);
    if (current?.id === id) return now;
    return current ? [{ id: current.id, leaving: true }, { id, leaving: false, marked: reopened }] : [{ id, leaving: false }];
  });
  const closes = reopened && panels.some((panel) => panel.id === "B" && !panel.leaving);
  return (
    <div>
      <button type="button" onClick={() => open("A")}>Open A</button>
      <button type="button" onClick={() => open("B")}>Open B</button>
      <div data-ouro={reopened ? "feel" : undefined}>
        {panels.map((panel) => (
          <div key={panel.id} data-open={reopened && !panel.leaving ? "" : undefined} data-ending-style={panel.leaving || panel.marked ? "" : undefined}>
            <button type="button" onClick={panel.id === "B" ? () => setPanels([]) : undefined}>Go to {panel.id}</button>
            {closes && panel.id === "B" && <button type="button" data-ouro-control="feel" data-ouro-part="close">Close B</button>}
          </div>
        ))}
        {closes && <button type="button" data-ouro-control="feel" data-ouro-part="close">Close the area</button>}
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
 * Four pages a Previous button steps back through, stopping at the last, as a calendar's months are. The second page and the
 * third each hold a button the other pages lack, so neither is there once the sweep's three presses are made. Either
 * button goes to the last page, where Previous leads nowhere, so each is reached again only on a fresh page.
 */
function PassedPages() {
  const [page, setPage] = useState(0);
  const part = (name: string) => ({ "data-ouro-control": "fixture-pages", "data-ouro-part": name, style: { height: 40 } });
  return (
    <div>
      <button type="button" {...part("previous")} onClick={() => setPage(Math.min(page + 1, 3))}>Previous</button>
      <p>Page {page + 1}</p>
      {page === 1 && <div><button type="button" {...part("second")} onClick={() => setPage(3)}>Only on the second page</button></div>}
      {page === 2 && <section><button type="button" {...part("third")} onClick={() => setPage(3)}>Only on the third page</button></section>}
    </div>
  );
}

/** Pages a Previous button steps back through, where the second has Edit and the third has Save in the same place, and the last has neither. */
function PassedInOnePlace() {
  const [page, setPage] = useState(0);
  return (
    <div>
      <button type="button" style={{ height: 40 }} onClick={() => setPage(Math.min(page + 1, 3))}>Previous</button>
      {page === 1 && <div key="edit"><button type="button" style={{ height: 40 }}>Edit</button></div>}
      {page === 2 && <div key="save"><button type="button" style={{ height: 40 }}>Save</button></div>}
    </div>
  );
}

/** Pages a Previous button steps back through, where one button stays from the second to the third and only says something else there, and the last has none. */
function PassedAndRenamed() {
  const [page, setPage] = useState(0);
  return (
    <div>
      <button type="button" style={{ height: 40 }} onClick={() => setPage(Math.min(page + 1, 3))}>Previous</button>
      {(page === 1 || page === 2) && <div><button type="button" style={{ height: 40 }}>{page === 1 ? "Edit" : "Save"}</button></div>}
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

function RemovesOnSecondPress() {
  const [clicks, setClicks] = useState(0);
  return clicks < 2 ? <button type="button" onClick={() => setClicks((count) => count + 1)}>Remove on second press</button> : null;
}

function ReturnsBeforePress() {
  const button = useRef<HTMLButtonElement>(null);
  const [pressed, setPressed] = useState(false);
  useLayoutEffect(() => {
    const element = button.current;
    const calls = window.ouroFeelCalls;
    if (!calls?.aim || !calls.arm) throw new Error("ReturnsBeforePress needs the motion sweep's aim and arm calls.");
    const aim = calls.aim;
    const arm = calls.arm;
    let holder: ParentNode | null = null;
    calls.aim = async (...args) => {
      const at = await aim(...args);
      // Leave after aiming, so arm must judge a control absent from the page.
      holder = element?.parentNode ?? null;
      element?.remove();
      return at;
    };
    calls.arm = (...args) => {
      const result = arm(...args);
      // Return before the trusted pointerdown, not after the press was judged.
      if (holder && element) holder.appendChild(element);
      holder = null;
      return result;
    };
    return () => {
      calls.aim = aim;
      calls.arm = arm;
      if (holder && element) holder.appendChild(element);
    };
  }, []);
  return <button ref={button} type="button" aria-pressed={pressed} onClick={() => setPressed((value) => !value)}>Returns before pointerdown</button>;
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

/** The hidden Dismiss button Base UI puts beside a Combobox's popup, reported under the component `of`. */
const dismissOf = (of: string) => <span role="button" data-ouro-control={of} data-ouro-part="popup-dismiss" style={{ position: "fixed", top: 0, insetInlineStart: 0, width: 1, height: 1, margin: -1, overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap" }}>Dismiss</span>;
const popupDismiss = dismissOf("feel");

/**
 * A button that shows a popup already on its way out, as the sweep finds one a press shut before it looked: beside it, the
 * hidden Dismiss button, which goes with the popup, and an Undo button, which works. The popup stays on its way out until
 * Undo is pressed, so only a sweep that finds Undo during the exit gets to press it.
 */
function GlimpsedPopup() {
  const [popup, setPopup] = useState<"none" | "leaving" | "gone">("none");
  return (
    <div style={{ padding: 16 }}>
      <button type="button" onClick={() => setPopup("leaving")}>Glimpse</button>
      {popup === "none" ? null : createPortal(
        <div data-ouro="feel-glimpsed">
          <div style={{ position: "fixed", insetInlineStart: 300, top: 200 }}>
            <button type="button" data-ouro-control="feel" data-ouro-part="undo" onClick={() => setPopup("gone")}>Undo</button>
            {popup === "leaving" ? (
              <>
                <div data-side="bottom" data-ending-style=""><button type="button" data-ouro-control="feel" data-ouro-part="choice">Vegan</button></div>
                {popupDismiss}
              </>
            ) : null}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * A popup opened again during its exit, held at the frame where it says it is open and still has its exit's mark, beside
 * another that is on its way out, in a parent of its own or in the same one, on either side. Each holds a choice and has its
 * own hidden Dismiss button, and the two kinds are named apart.
 */
function ReopenedAtExit() {
  const reopened = <><div data-side="bottom" data-open="" data-ending-style=""><button type="button" data-ouro-control="feel" data-ouro-part="choice">Vegan</button></div>{popupDismiss}</>;
  const leaving = <><div data-side="bottom" data-ending-style=""><button type="button" data-ouro-control="feel" data-ouro-part="leaving-choice">Halal</button></div>{dismissOf("feel-leaving")}</>;
  return (
    <div style={{ padding: 16 }}>
      <button type="button">Beside</button>
      <div>{reopened}</div>
      <div>{leaving}</div>
      <div>{reopened}{leaving}</div>
      <div>{leaving}{reopened}</div>
    </div>
  );
}

/** A popup with a choice, its own hidden Dismiss button beside it, and the marks it carries. */
function DismissedPopup({ open = false, leaving = false }: { open?: boolean; leaving?: boolean }) {
  return (
    <div>
      <div data-side="bottom" data-open={open ? "" : undefined} data-ending-style={leaving ? "" : undefined}>
        <button type="button" data-ouro-control="feel" data-ouro-part="choice">Vegan</button>
      </div>
      {popupDismiss}
    </div>
  );
}

/**
 * A popup in the body that Swap replaces with another of the same shape, which no trigger owns. The first stays for a second
 * on its way out, so the sweep meets both Dismiss buttons in the page at once.
 */
function SwappedPopup() {
  const [swap, setSwap] = useState<"first" | "both" | "second">("first");
  useEffect(() => {
    if (swap !== "both") return;
    const timer = setTimeout(() => setSwap("second"), 1000);
    return () => clearTimeout(timer);
  }, [swap]);
  const popup = (key: string, insetInlineStart: number, leaving: boolean) => createPortal(
    <div data-ouro={`feel-${key}`} style={{ position: "fixed", top: 200, insetInlineStart }}><DismissedPopup open={!leaving} leaving={leaving} /></div>,
    document.body, key,
  );
  return (
    <div style={{ padding: 16 }}>
      <button type="button" onClick={() => setSwap((now) => now === "first" ? "both" : now)}>Swap</button>
      {swap !== "second" && popup("first", 200, swap === "both")}
      {swap !== "first" && popup("second", 400, false)}
    </div>
  );
}

/**
 * The same open popups and Next button with and without popups on their way out nearby, held there, so the two pages must
 * give each control one name: a button after a leaving popup, a component holding a popup opened again during its exit and
 * one that is leaving, two popups whose portals share a container, two popups in the body, the first opened again, and a
 * container in the body where another component's button, or one of no component, comes after a leaving popup's portal. Two
 * hold a button of no component: one disabled and one hidden until found until Next is pressed, so each is first named while
 * no one can use it.
 */
function LeavingNearby({ leaving }: { leaving: boolean }) {
  const [ready, setReady] = useState(false);
  const inBody = (key: string, insetInlineStart: number, reopened: boolean) => createPortal(
    <div data-ouro={`feel-${key}`} style={{ position: "fixed", top: 300, insetInlineStart }}><DismissedPopup open leaving={reopened} /></div>,
    document.body, key,
  );
  return (
    <div style={{ padding: 16 }}>
      <section>
        {leaving && <div data-side="bottom" data-ending-style=""><button type="button" data-ouro-control="feel" data-ouro-part="choice">Halal</button></div>}
        {leaving && popupDismiss}
        <button type="button" onClick={() => setReady(true)}>Next</button>
      </section>
      <div data-ouro="feel-nearby">
        <DismissedPopup open leaving={leaving} />
        {leaving && <DismissedPopup leaving />}
      </div>
      <section>
        {leaving && <div data-base-ui-portal=""><DismissedPopup leaving /></div>}
        <div data-base-ui-portal=""><DismissedPopup open /></div>
      </section>
      {inBody("first", 200, leaving)}
      {inBody("second", 400, false)}
      {createPortal(
        <div style={{ position: "fixed", top: 300, insetInlineStart: 600 }}>
          {leaving && <div data-base-ui-portal=""><DismissedPopup leaving /></div>}
          <button type="button" data-ouro-control="feel-undo" data-ouro-part="undo">Undo</button>
        </div>,
        document.body, "shared",
      )}
      {createPortal(
        <div style={{ position: "fixed", top: 400, insetInlineStart: 600 }}>
          {leaving && <div data-base-ui-portal=""><DismissedPopup leaving /></div>}
          <button type="button" disabled={!ready}>Plain</button>
        </div>,
        document.body, "shared-plain",
      )}
      {createPortal(
        <div style={{ position: "fixed", top: 500, insetInlineStart: 600 }}>
          {leaving && <div data-base-ui-portal=""><DismissedPopup leaving /></div>}
          <div ref={(panel) => { if (ready) panel?.removeAttribute("hidden"); else panel?.setAttribute("hidden", "until-found"); }}><button type="button">Found</button></div>
        </div>,
        document.body, "shared-hidden",
      )}
    </div>
  );
}

/** A page whose only control is the Dismiss button of a popup on its way out. */
function OnlyClosingPopup() {
  return <div><div data-side="bottom" data-ending-style="">Vegan</div>{popupDismiss}</div>;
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
  "feel-reach-fixture/HoverBar": () => <HoverBar />,
  "feel-reach-fixture/HoverBar100": () => <HoverBar delay={100} />,
  "feel-reach-fixture/HoverBar200": () => <HoverBar delay={200} />,
  "feel-reach-fixture/HoverBar300": () => <HoverBar delay={300} />,
  "feel-reach-fixture/HoverBar1200": () => <HoverBar delay={1200} />,
  "feel-reach-fixture/HoverBarLate": () => <HoverBar delay={150} late />,
  "feel-reach-fixture/HoverBarLate1400": () => <HoverBar delay={1400} late />,
  "feel-reach-fixture/HoverBarOne1400": () => <HoverBar delay={1400} late items={1} />,
  "feel-reach-fixture/LateByEffect": () => <QuietLateRows by="effect" />,
  "feel-reach-fixture/LateByEffectOne": () => <QuietLateRows by="effect" rows={1} />,
  "feel-reach-fixture/LateTicking": () => <QuietLateRows by="effect" ticks />,
  "feel-reach-fixture/LateByCss": () => <QuietLateRows by="css" />,
  "feel-reach-fixture/LateStaged": () => <LateRows kind="staged" rows={3} />,
  "feel-reach-fixture/LateStagedStrict": () => <StrictMode><LateRows kind="staged" rows={1} /></StrictMode>,
  "feel-reach-fixture/LateFade": () => <LateRows kind="fade" rows={3} />,
  "feel-reach-fixture/LateCardOne": () => <LateRows kind="card" rows={1} />,
  "feel-reach-fixture/LateMixed": () => <LateRows kind="mixed" rows={3} />,
  "feel-reach-fixture/LateInside": () => <LateRows kind="inside" rows={5} />,
  "feel-reach-fixture/LateCssRows": () => <LateCssRows />,
  "feel-reach-fixture/LateAnimated": () => <LateTwoStages animated />,
  "feel-reach-fixture/LatePastLimit": () => <LateTwoStages every={900} />,
  "feel-reach-fixture/LateAlikeStages": () => <LateTwoStages />,
  "feel-reach-fixture/LateNested": () => <LateNested />,
  "feel-reach-fixture/LateNever": () => <LateNever />,
  "feel-reach-fixture/TickingKinds": () => <TickingKinds />,
  "feel-reach-fixture/LateNothing": () => <QuietLateRows by="nothing" rows={5} />,
  "feel-reach-fixture/HoverBarActions": () => <HoverBar delay={1200} actions={3} />,
  "feel-reach-fixture/HoverBarActionsLate": () => <HoverBar delay={150} late actions={3} />,
  "feel-reach-fixture/HoverBarActionsShared": () => <HoverBar delay={1200} actions={3} shared />,
  "feel-reach-fixture/HoverBarGap": () => <HoverBar delay={1200} barless={1} />,
  "feel-reach-fixture/HoverBarFive": () => <HoverBar delay={1200} items={5} />,
  "feel-reach-fixture/LateBarLeaves200": () => <LateBar delay={200} leaves />,
  "feel-reach-fixture/LateBarLeavesPressed": () => <LateBar delay={300} leaves pressed />,
  "feel-reach-fixture/LateBarLeaves275": () => <LateBar delay={275} leaves />,
  "feel-reach-fixture/LateBarLeaves300": () => <LateBar delay={300} leaves />,
  "feel-reach-fixture/LateBarLeaves350": () => <LateBar delay={350} leaves />,
  "feel-reach-fixture/LateBarLeaves500": () => <LateBar delay={500} leaves />,
  "feel-reach-fixture/LateBarMore600": () => <LateBar delay={600} />,
  "feel-reach-fixture/LateBarMore1000": () => <LateBar delay={1000} />,
  "feel-reach-fixture/LateBarMore1400": () => <LateBar delay={1400} />,
  "feel-reach-fixture/LateBarCrowd": () => <LateBar delay={600} crowd={98} />,
  "feel-reach-fixture/UnevenBars8": () => <UnevenBars rows={8} />,
  "feel-reach-fixture/UnevenBars16": () => <UnevenBars rows={16} />,
  "feel-reach-fixture/UnevenBarsRested8": () => <UnevenBars rows={8} reply={1000} />,
  "feel-reach-fixture/UnevenBarsRested16": () => <UnevenBars rows={16} reply={1000} />,
  "feel-reach-fixture/UnevenBarsHeld300": () => <UnevenBars rows={5} reply={300} held />,
  "feel-reach-fixture/UnevenBarsHeld300Edit1000": () => <UnevenBars rows={5} reply={300} edit={1000} held />,
  "feel-reach-fixture/UnevenBarsHeld500": () => <UnevenBars rows={5} reply={500} held />,
  "feel-reach-fixture/UnevenBarsHeld500Edit1000": () => <UnevenBars rows={5} reply={500} edit={1000} held />,
  "feel-reach-fixture/UnevenBarsEdit600": () => <UnevenBars rows={5} edit={600} />,
  "feel-reach-fixture/UnevenBarsEdit1000": () => <UnevenBars rows={5} edit={1000} />,
  "feel-reach-fixture/UnevenBarsEdit1400": () => <UnevenBars rows={5} edit={1400} />,
  "feel-reach-fixture/HoverPane": () => <HoverPane />,
  "feel-reach-fixture/HoverPaneFull": () => <HoverPaneFull />,
  "feel-reach-fixture/NoticeRows4": () => <NoticeRows rows={4} />,
  "feel-reach-fixture/NoticeRows8": () => <NoticeRows rows={8} />,
  "feel-reach-fixture/PressShowsInCard": () => <PressShowsInCard />,
  "feel-reach-fixture/PressShowsInCards": () => <PressShowsInCard adds={3} />,
  "feel-reach-fixture/PressInLastCard600": () => <PressShowsInCard from={5} bar={600} />,
  "feel-reach-fixture/PressInLastCard1000": () => <PressShowsInCard from={5} bar={1000} />,
  "feel-reach-fixture/PressInLastCard1400": () => <PressShowsInCard from={5} bar={1400} />,
  "feel-reach-fixture/PressInLastCardSoon": () => <PressShowsInCard from={5} bar={1000} soon />,
  "feel-reach-fixture/PressFixedFirst600": () => <PressShowsInCard bar={600} fixed />,
  "feel-reach-fixture/PressFixedFirst1000": () => <PressShowsInCard bar={1000} fixed />,
  "feel-reach-fixture/PressFixedFirst1400": () => <PressShowsInCard bar={1400} fixed />,
  "feel-reach-fixture/PressFixedLast600": () => <PressShowsInCard from={5} bar={600} fixed />,
  "feel-reach-fixture/PressFixedLast1000": () => <PressShowsInCard from={5} bar={1000} fixed />,
  "feel-reach-fixture/PressFixedLast1400": () => <PressShowsInCard from={5} bar={1400} fixed />,
  "feel-reach-fixture/PressSlowLast1": () => <PressShowsInCard from={5} bar={1400} fixed slow />,
  "feel-reach-fixture/PressSlowLast2": () => <PressShowsInCard adds={2} from={4} bar={1400} fixed slow />,
  "feel-reach-fixture/PressSlowNone": () => <PressShowsInCard adds={0} from={6} bar={1400} fixed slow />,
  "feel-reach-fixture/PressSlowUnpin0": () => <PressShowsInCard adds={0} from={6} bar={1400} fixed slow pinned={0} />,
  "feel-reach-fixture/PressSlowUnpin1": () => <PressShowsInCard adds={0} from={6} bar={1400} fixed slow pinned={1} />,
  "feel-reach-fixture/OwnPressFixed": () => <PressShowsInCard adds={0} bar={1000} fixed own />,
  "feel-reach-fixture/OwnPressFirst": () => <PressShowsInCard adds={0} bar={1000} own />,
  "feel-reach-fixture/PressShowsInCrowd": () => <PressShowsInCard crowd={98} />,
  "feel-reach-fixture/PressAndHoverShow600": () => <PressShowsInCard bar={600} />,
  "feel-reach-fixture/PressAndHoverShow1000": () => <PressShowsInCard bar={1000} />,
  "feel-reach-fixture/PressAndHoverShow1400": () => <PressShowsInCard bar={1400} />,
  "feel-reach-fixture/LateBarBarless600": () => <LateBar delay={600} barless={0} />,
  "feel-reach-fixture/LateBarBarless1000": () => <LateBar delay={1000} barless={0} />,
  "feel-reach-fixture/LateBarBarless1400": () => <LateBar delay={1400} barless={0} />,
  "feel-reach-fixture/NoticesThenBar300": () => <NoticesThenBar delay={300} />,
  "feel-reach-fixture/NoticesThenBar700": () => <NoticesThenBar delay={700} />,
  "feel-reach-fixture/NoticesThenBar1100": () => <NoticesThenBar delay={1100} />,
  "feel-reach-fixture/NoticesThenBar1400": () => <NoticesThenBar delay={1400} />,
  "feel-reach-fixture/ChipsBesideHover": () => <ChipsBesideHover />,
  "feel-reach-fixture/RowsAddedAbove": () => <RowsAddedAbove />,
  "feel-reach-fixture/PressShowsKinds": () => <PressShowsKinds />,
  "feel-reach-fixture/Notices": () => <Notices />,
  "feel-reach-fixture/NoticesFocusable": () => <Notices focusable />,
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
  "feel-reach-fixture/KeyOpensOntoTip": KeyOpensOntoTip,
  "feel-reach-fixture/KeyReactsOntoTip": KeyReactsOntoTip,
  "feel-reach-fixture/KeyRemovesOntoTip": KeyRemovesOntoTip,
  "feel-reach-fixture/KeySwapsOntoTip": KeySwapsOntoTip,
  "feel-reach-fixture/KeyTurnsTip": KeyTurnsTip,
  "feel-reach-fixture/KeySwapsUnderMenu": KeySwapsUnderMenu,
  "feel-reach-fixture/KeysShareTip": KeysShareTip,
  "feel-reach-fixture/KeyTipNeverAgain": KeyTipNeverAgain,
  "feel-reach-fixture/TickingTip": TickingTip,
  "feel-reach-fixture/TipsOfUnknownControls": TipsOfUnknownControls,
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
  "feel-reach-fixture/PanelSwitch": () => <PanelSwitch />,
  "feel-reach-fixture/PanelReopened": () => <PanelSwitch reopened />,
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
  "feel-reach-fixture/PassedPages": PassedPages,
  "feel-reach-fixture/PassedInOnePlace": PassedInOnePlace,
  "feel-reach-fixture/PassedAndRenamed": PassedAndRenamed,
  "feel-reach-fixture/PointerlessClose": PointerlessClose,
  "feel-reach-fixture/GoneUnderCover": GoneUnderCover,
  "feel-reach-fixture/NoFocus": () => <div role="option" aria-selected="false" style={{ width: 120, height: 40 }}>Takes no focus</div>,
  "feel-reach-fixture/HoverCovers": HoverCovers,
  "feel-reach-fixture/HoverReveals": HoverReveals,
  "feel-reach-fixture/Chips": Chips,
  "feel-reach-fixture/RemovesOnSecondPress": RemovesOnSecondPress,
  "feel-reach-fixture/ReturnsBeforePress": ReturnsBeforePress,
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
  "feel-reach-fixture/GlimpsedPopup": GlimpsedPopup,
  "feel-reach-fixture/ReopenedAtExit": ReopenedAtExit,
  "feel-reach-fixture/SwappedPopup": SwappedPopup,
  "feel-reach-fixture/LeavingNearby": () => <LeavingNearby leaving />,
  "feel-reach-fixture/NoneLeaving": () => <LeavingNearby leaving={false} />,
  "feel-reach-fixture/OnlyClosingPopup": OnlyClosingPopup,
  "feel-reach-fixture/OpenedCombobox": () => <div style={{ padding: 16, width: 320 }}><Combobox label="Tags" multiple items={["Vegan", "Quick lunch"]} defaultValue={["Vegan"]} /></div>,
};
