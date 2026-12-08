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
};
