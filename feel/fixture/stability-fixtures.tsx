import { useEffect, useRef, useState, type ComponentType } from "react";

function Boot({ shifts }: { shifts: boolean }) {
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (!shifts) return;
    let active = true;
    void (async () => {
      await window.ouroFeel!.painted();
      await window.ouroFeel!.painted();
      if (active) setMoved(true);
    })();
    return () => { active = false; };
  }, [shifts]);
  return <div><div style={{ height: moved ? 80 : 20 }} /><p data-testid="boot-target">Boot target</p></div>;
}

/**
 * A box above the top of the viewport changes a few frames after boot. `hidden`: it shrinks and stays out of view, as a
 * windowed list's spacer does when the scroll pays for it. `shown`: it moves down into view, where a person sees it arrive.
 */
function Offscreen({ ends }: { ends: "hidden" | "shown" }) {
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      await window.ouroFeel!.painted();
      await window.ouroFeel!.painted();
      if (active) setChanged(true);
    })();
    return () => { active = false; };
  }, []);
  const box = !changed ? { top: -400, height: 300 } : ends === "hidden" ? { top: -400, height: 100 } : { top: -260, height: 300 };
  return (
    <div>
      <div data-testid="offscreen" style={{ position: "fixed", left: 0, width: 200, ...box }} />
      <p style={{ margin: 0 }}>Boot target</p>
    </div>
  );
}

/**
 * A tall box on the screen whose far end changes a couple of frames after boot, as a long list's content does when the
 * windowing measures a row past the view. `hidden`: its end moves below the viewport, where no one sees it. `shown`: its
 * end comes up into view, where a person sees the box end.
 */
function TallEnd({ ends }: { ends: "hidden" | "shown" }) {
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      await window.ouroFeel!.painted();
      await window.ouroFeel!.painted();
      if (active) setChanged(true);
    })();
    return () => { active = false; };
  }, []);
  const height = !changed ? 4000 : ends === "hidden" ? 3992 : 200;
  return (
    <div>
      <div data-testid="tall" style={{ position: "fixed", left: 300, top: 40, width: 200, height, background: "var(--muted)" }} />
      <p style={{ margin: 0 }}>Boot target</p>
    </div>
  );
}

const words = ["Soften the peppers", ", add the tomatoes", ", then crack in the eggs", " and cover the pan", " until they set."];

/**
 * Words arriving a few frames after boot, as a streamed answer or a live caption does. `end`: at the end of the last
 * paragraph, so the page only grows downward. `push`: in a paragraph above a line already drawn, which they push down.
 * `rewrap`: in the middle of what is already drawn. `rise`: at the end of a column anchored to its bottom, which lifts the
 * lines already drawn.
 */
function Stream({ arrives }: { arrives: "end" | "push" | "rewrap" | "rise" }) {
  const [shown, setShown] = useState(1);
  useEffect(() => {
    let active = true;
    void (async () => {
      for (let next = 2; next <= words.length && active; next++) {
        await window.ouroFeel!.painted();
        await window.ouroFeel!.painted();
        if (active) setShown(next);
      }
    })();
    return () => { active = false; };
  }, []);
  const said = words.slice(0, shown).join("");
  const text = arrives === "rewrap" ? `${words.slice(1, shown).join("")} First: ${words[0]}.` : said;
  const column = arrives === "rise" ? { display: "flex", flexDirection: "column" as const, justifyContent: "flex-end", height: 160 } : {};
  return (
    <div style={{ width: 160, ...column }}>
      <p style={{ margin: 0 }}>Shakshuka</p>
      <p style={{ margin: 0 }}>{text}</p>
      {arrives === "push" && <p style={{ margin: 0 }}>Serve with bread.</p>}
    </div>
  );
}

function Panel({ shifts, requiresPlay = false }: { shifts: boolean; requiresPlay?: boolean }) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(!requiresPlay);
  return (
    <div>
      {requiresPlay && <button type="button" data-test-harness data-fixture-setup onClick={() => setReady(true)}>Prepare</button>}
      {ready && <button type="button" data-ouro-control="fixture" data-ouro-part="panel" aria-expanded={open} onClick={() => setOpen(!open)}>Panel</button>}
      <div style={{ height: open && shifts ? 80 : 20 }}>Panel contents</div>
      <p data-testid="panel-target">Panel target</p>
    </div>
  );
}

function Split() {
  const [width, setWidth] = useState(80);
  return (
    <div data-ouro="resizable" style={{ display: "flex", width: 200 }}>
      <div data-ouro="resizable-panel" style={{ width, height: 40 }} />
      <button type="button" role="separator" aria-orientation="vertical" data-ouro-control="fixture" data-ouro-part="split" onKeyDown={(event) => event.key === "ArrowRight" && setWidth(100)}>Resize</button>
    </div>
  );
}

/**
 * A splitter whose focused ring an `overflow: hidden` box around it cuts (`cut`: a 1px line with its outline 3px outside it,
 * past the box's top and bottom edges), or keeps whole (an 11px handle whose outline is drawn inside it).
 */
function RingClip({ cut }: { cut: boolean }) {
  const [width, setWidth] = useState(80);
  return (
    <div data-ouro="resizable" style={{ display: "flex", width: 200, height: 40, overflow: "hidden" }}>
      <div data-ouro="resizable-panel" style={{ width }} />
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-valuenow={width}
        data-ouro-control="fixture"
        data-ouro-part="split"
        style={{ width: cut ? 1 : 11, flexShrink: 0, background: "currentColor", outline: "2px solid", outlineOffset: cut ? 3 : -2 }}
        onKeyDown={(event) => event.key === "ArrowRight" && setWidth(100)}
      />
    </div>
  );
}

const PanelShift = Object.assign(() => <Panel shifts requiresPlay />, {
  async play({ canvasElement }: { canvasElement: HTMLElement }) {
    canvasElement.querySelector<HTMLElement>("[data-fixture-setup]")!.click();
  },
});

function AnimatedPanel({ duration = 1200, animateBoot = true }: { duration?: number; animateBoot?: boolean }) {
  const [open, setOpen] = useState(false);
  const contents = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open && !animateBoot) return;
    const animation = contents.current!.animate(
      [{ height: "20px" }, { height: "80px" }],
      { delay: 600, duration, fill: "both" },
    );
    return () => animation.cancel();
  }, [open, duration, animateBoot]);
  return (
    <div>
      <button type="button" data-ouro-control="fixture" data-ouro-part="panel" aria-expanded={open} onClick={() => setOpen(!open)}>Animated panel</button>
      <div ref={contents} style={{ height: 20 }}>Panel contents</div>
      <p>Animated panel target</p>
    </div>
  );
}

export const stabilityFixtures: Record<string, ComponentType> = {
  "feel-fixture/BootShift": () => <Boot shifts />,
  "feel-fixture/BootStable": () => <Boot shifts={false} />,
  "feel-fixture/PanelShift": PanelShift,
  "feel-fixture/PanelStable": () => <Panel shifts={false} />,
  "feel-fixture/Split": Split,
  "feel-fixture/DelayedFinite": () => <AnimatedPanel />,
  "feel-fixture/LongFinite": () => <AnimatedPanel duration={6000} animateBoot={false} />,
  "feel-fixture/RingCut": () => <RingClip cut />,
  "feel-fixture/RingWhole": () => <RingClip cut={false} />,
  "feel-fixture/StreamStable": () => <Stream arrives="end" />,
  "feel-fixture/StreamPush": () => <Stream arrives="push" />,
  "feel-fixture/StreamRewrap": () => <Stream arrives="rewrap" />,
  "feel-fixture/StreamRise": () => <Stream arrives="rise" />,
  "feel-fixture/OffscreenShown": () => <Offscreen ends="shown" />,
  "feel-fixture/OffscreenHidden": () => <Offscreen ends="hidden" />,
  "feel-fixture/TallEndHidden": () => <TallEnd ends="hidden" />,
  "feel-fixture/TallEndShown": () => <TallEnd ends="shown" />,
};
