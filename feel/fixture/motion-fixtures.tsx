import { useLayoutEffect, useRef, useState, type ComponentType } from "react";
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
};
