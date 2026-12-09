import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";

function StalledFrame() {
  useLayoutEffect(() => {
    const original = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    return () => { window.requestAnimationFrame = original; };
  }, []);
  return <p>Frame never arrives</p>;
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

const withPlay = (Story: ComponentType, play: (context: { canvasElement: HTMLElement }) => Promise<void>) => Object.assign((() => <Story />) as ComponentType, { play });

export const fixtures: Record<string, ComponentType> = {
  "feel-timeout-fixture/StalledFrame": StalledFrame,
  "feel-timeout-fixture/StalledRender": StalledRender,
  "feel-fixture/Width": () => <Motion property="width" />,
  "feel-fixture/Opacity": () => <Motion property="opacity" />,
  "feel-fixture/Static": () => <p>No controls</p>,
  "feel-fixture/NoMotion": () => <button type="button" data-ouro-control="fixture">No motion</button>,
  "feel-fixture/Drag": Drag,
  "feel-fixture/Menu": Menu,
  "feel-fixture/ReducedTransform": ReducedTransform,
  "feel-fixture/SettleSpring": () => <Settle jump={false} />,
  "feel-fixture/SettleJump": () => <Settle jump />,
  "feel-reach-fixture/HiddenUntilFocus": HiddenUntilFocus,
  "feel-reach-fixture/Covered": Covered,
  "feel-reach-fixture/Dismissed": Dismissed,
  "feel-reach-fixture/Guarded": () => <Guarded covers={false} />,
  "feel-reach-fixture/GuardedCovered": () => <Guarded covers />,
  "feel-reach-fixture/DelayedOpen": DelayedOpen,
  "feel-reach-fixture/Trickle": Trickle,
  "feel-reach-fixture/TrickleHeld": Object.assign((() => <Trickle />) as ComponentType, { holdIntervals: true }),
  "feel-reach-fixture/Played": withPlay(Revealed, async ({ canvasElement }) => canvasElement.querySelector<HTMLButtonElement>("[data-feel-reveal]")!.click()),
  "feel-reach-fixture/PlayFails": withPlay(Revealed, async () => {
    throw new Error("the story never reached the state it shows");
  }),
};
