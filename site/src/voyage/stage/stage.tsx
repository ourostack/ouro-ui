import { memo, startTransition, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type JSX, type SVGProps } from "react";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Collapsible } from "@/registry/ouro/components/ouro/collapsible/collapsible";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { MessageList } from "@/registry/ouro/components/ouro/message/message-list";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import { Slider } from "@/registry/ouro/components/ouro/slider/slider";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { afterPaint, useAfterPaint } from "../after-paint";
import { useStable } from "../use-stable";
import { crewFace } from "../chapters/crew-faces";
import { openXray } from "../xray-store";
import { GITHUB } from "../../paths";
import { bandAt, BANDS, describeScene, LOG, MAX_DEPTH, OPENING_LOG, SPEAKER, SPEEDS, STAGE_COPY, TANKS, type LogLine, type Speed } from "./copy";
import { Scene } from "./scene";
import { flushSync } from "react-dom";

interface Entry extends LogLine {
  id: number;
}

/** Where a dive takes the porthole: the top of the midnight water, where the lantern finds things. */
const DIVE_DEPTH = 200;

/** The ship's log keeps its newest five lines; the newest is the crew line under the porthole. */
const KEEP = 5;

/** Where the stage's own source lives, for "Source" beside "See how it's built". */
export const STAGE_SOURCE = `${GITHUB}/tree/main/site/src/voyage/stage`;

function BellIcon(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    // The bell swings as a whole icon, not as a shape inside it: an animated SVG shape is redrawn by
    // the page every frame, the icon's own box by the compositor (stage.css).
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" {...props} className={props.className ? `stage-bell-icon ${props.className}` : "stage-bell-icon"}>
      <path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 1.5h-13Z" />
      <path d="M8.5 17a1.5 1.5 0 0 0 3 0" />
    </svg>
  );
}

function ChimeIcon(props: SVGProps<SVGSVGElement>): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 10.5l3.5 3.5L16 5.5" />
    </svg>
  );
}

type TankId = (typeof TANKS)[number]["id"];

const EMPTY: Record<TankId, boolean> = { fore: false, middle: false, aft: false };

/**
 * The hero's stage: a porthole onto the sea and the Nautilus's console under it, in one frame,
 * every control an Ouro HX component. The site owns the state (depth, tanks, dive, lights, speed,
 * the log); HX owns how each control behaves, reads out and moves. Each control is its own memoized
 * piece with steady handlers, so pressing one re-renders that control, the log and the picture's
 * attributes, nothing else.
 */
export function Stage({ onXray }: { onXray: () => void }): JSX.Element {
  const [depth, setDepth] = useState(0);
  const [tanks, setTanks] = useState<Record<TankId, boolean>>(EMPTY);
  const [dived, setDived] = useState(false);
  const [stream, setStream] = useState(0);
  const [rings, setRings] = useState(0);
  const [logOpen] = useState(createFlag);
  const [lights, setLights] = useState(false);
  const [speed, setSpeed] = useState<Speed>("half");
  const [log, setLog] = useState<Entry[]>(() => OPENING_LOG.map((line, index) => ({ ...line, id: index })));
  // When the depth, the tanks, a dive, the lights, the speed or the bell last changed: each handler that
  // changes one of them marks it, in the same synchronous call that changes the value, rather than reading
  // performance.now() where the picture's own commit happens (useAfterPaint delays that by a frame and a task,
  // independently for each change), which would let two changes close together land with a gap that has
  // nothing to do with how far apart they really were (stepping.ts).
  const [changedAt, setChangedAt] = useState(0);
  const markChanged = useStable(() => setChangedAt(performance.now()));
  const nextId = useRef(OPENING_LOG.length);
  const depthAtLastLog = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  const [offscreen, setOffscreen] = useState(false);
  // Read inside the judge's frames, which a state update reaches only once React has committed
  // it: a tick already queued when the stage leaves the screen must not wait on that commit.
  const offscreenRef = useRef(false);

  const band = bandAt(depth);
  const full = TANKS.filter((tank) => tanks[tank.id]).length;
  const appendLog = (line: LogLine) => {
    const id = nextId.current++;
    setLog((previous) => [...previous, { ...line, id }].slice(-KEEP));
  };
  // The crew's line follows the control's own change by a frame: it's a transition, so the press
  // paints first.
  const write = (line: LogLine) => startTransition(() => appendLog(line));
  const goTo = (fathoms: number) => {
    setDepth(fathoms);
    depthAtLastLog.current = fathoms;
  };

  // Fish drift only while the stage is on screen. The newest entry is the current state.
  useEffect(() => {
    const element = root.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const off = !entries[entries.length - 1]!.isIntersecting;
      offscreenRef.current = off;
      setOffscreen(off);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // A control scrolled into view below the stage can leave it before the browser's own intersection
  // callback has had a turn to fire: that callback is never synchronous with the scroll, only queued
  // after it, so offscreenRef can still read false for a frame or more past the true geometry. Read
  // the stage's own rectangle instead, which needs no callback to land first.
  const isOffscreen = (element: HTMLElement): boolean => {
    const rect = element.getBoundingClientRect();
    const viewHeight = window.innerHeight || document.documentElement.clientHeight;
    const viewWidth = window.innerWidth || document.documentElement.clientWidth;
    return rect.bottom <= 0 || rect.top >= viewHeight || rect.right <= 0 || rect.left >= viewWidth;
  };

  // Mark client hydration before the pacing effect below runs so tests intercepting Stage's 500 ms beat
  // can tell it apart from earlier 500 ms timers (such as Navbar's Safari sheet fallback).
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    element.setAttribute("data-stage-hydrated", "");
    return () => element.removeAttribute("data-stage-hydrated");
  }, []);

  // A screen too slow to swim the fish (frames over 100 ms apart, as on a machine drawing without its GPU) gets still water:
  // the speed goes to Stop, which its control shows, and Half or Full sets them swimming again. Moving fish there hold the
  // page between frames, so a press anywhere lands late. Judged once a visit, on the middle gap of a second of frames (so
  // one long task is not a slow screen), while the stage is in view, the page is shown and the site menu is closed (under
  // it the fish wait, so its frames would not say how they swim); a press on the speed first is
  // the visitor's own choice, and it stands, as does any press on the stage once they are playing. The captain says why the
  // fish stopped. data-paced says it has been judged.
  const [paced, setPaced] = useState(false);
  const pacedRef = useRef(false);
  const finishPacing = useStable(() => {
    if (pacedRef.current) return;
    pacedRef.current = true;
    setPaced(true);
  });
  useEffect(() => {
    if (paced || offscreen || speed !== "half" || typeof matchMedia === "undefined" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let wait = 0;
    let deadline = 0;
    let starved = false;
    const menuOpen = () => document.documentElement.hasAttribute("data-site-menu-open");
    const verdict = (slow: boolean) => {
      cancelAnimationFrame(frame);
      clearTimeout(deadline);
      // Committed in the frame that decides it, not left to React's scheduler: on CI's WebKit, after the site menu had opened
      // and closed over a slow screen, the verdict was reached and its scheduled commit never came (ourostack/ouro-ui#648).
      // The captain's line is part of the same commit for the same reason: left as a transition, the switch's measured
      // frames caught whichever one React's scheduler happened to flush it in, paying the cost of a changed crew line on
      // CI's WebKit (ourostack/ouro-ui#667) inside the window meant for the switch's own settle (ourostack/ouro-ui#728).
      flushSync(() => {
        if (slow) {
          markChanged();
          setSpeed("stop");
          appendLog(LOG.stillWater);
        }
        finishPacing();
      });
    };
    const judge = () => {
      const gaps: number[] = [];
      let start = 0;
      let last = 0;
      // A frame drawn under 25 ms after the one before shows the fish hardly further on, so its gap is added to the next
      // one rather than counted alone: a screen that has fallen behind draws a late frame and one or two more straight
      // after it, and on CI's WebKit those quick frames made up half the gaps, so the middle gap called a screen fine
      // that held its picture 150 ms at a time (ourostack/ouro-ui#6684).
      let still = 0;
      const tick = (now: number) => {
        if (document.hidden || menuOpen() || offscreenRef.current || (root.current && isOffscreen(root.current))) return;
        if (last) {
          still += now - last;
          if (still >= 25) {
            gaps.push(still);
            still = 0;
          }
        } else start = now;
        last = now;
        if (now - start < 1000 || gaps.length < 3) frame = requestAnimationFrame(tick);
        else verdict(gaps.toSorted((x, y) => x - y)[Math.floor(gaps.length / 2)]! > 100);
      };
      frame = requestAnimationFrame(tick);
      // No verdict 2 s after judging starts means the frames never came (under three, or a second's worth, in that
      // time). Twice running, the screen is slow, though it never gets to say so in frames; once could be one long task.
      deadline = window.setTimeout(() => {
        if (document.hidden || menuOpen() || offscreenRef.current || (root.current && isOffscreen(root.current))) return;
        cancelAnimationFrame(frame);
        if (starved) verdict(true);
        else {
          starved = true;
          judge();
        }
      }, 2000);
    };
    // A beat after the stage comes into view, the page is shown again or the menu closes, so the page's own first work is
    // not counted.
    const soon = () => {
      clearTimeout(wait);
      clearTimeout(deadline);
      cancelAnimationFrame(frame);
      starved = false;
      if (!document.hidden && !menuOpen()) wait = window.setTimeout(judge, 500);
    };
    soon();
    document.addEventListener("visibilitychange", soon);
    const menu = new MutationObserver(soon);
    menu.observe(document.documentElement, { attributes: true, attributeFilter: ["data-site-menu-open"] });
    return () => {
      clearTimeout(wait);
      clearTimeout(deadline);
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", soon);
      menu.disconnect();
    };
  }, [paced, offscreen, speed, markChanged, finishPacing]);
  // A press on the stage means they are playing. Its listeners stay for the stage's life: taken off as the verdict committed,
  // they cost CI's WebKit a frame of 300 to 700 ms (ourostack/ouro-ui#667).
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const playing = () => finishPacing();
    element.addEventListener("pointerdown", playing, true);
    element.addEventListener("keydown", playing, true);
    return () => {
      element.removeEventListener("pointerdown", playing, true);
      element.removeEventListener("keydown", playing, true);
    };
  }, [finishPacing]);

  const onDepth = useStable((value: number) => {
    markChanged();
    // Going down sends up a stream of bubbles.
    if (value > depth) setStream((count) => (value - depth >= 20 || count === 0 ? count + 1 : count));
    setDepth(value);
  });
  const onDepthCommitted = useStable((value: number) => {
    const next = bandAt(value);
    if (next !== bandAt(depthAtLastLog.current)) write(LOG.band[next]);
    depthAtLastLog.current = value;
  });
  const onTank = useStable((id: TankId, on: boolean) => {
    markChanged();
    const next = { ...tanks, [id]: on };
    setTanks(next);
    const tank = TANKS.find((entry) => entry.id === id)!;
    const count = TANKS.filter((entry) => next[entry.id]).length;
    // The third full tank is a small celebration: the tanks gurgle and the hull's lights come up.
    if (on && count === 3) setStream((streams) => streams + 1);
    if (!on && dived) {
      setDived(false);
      goTo(0);
      write(LOG.surface);
    } else write(on ? (count === 3 ? LOG.allFull : LOG.tankFull(tank.noun, count)) : LOG.tankEmpty(tank.noun));
  });
  // The ship moves and the button turns at once; the porthole's descent and the emptied tanks
  // follow as a transition, so the press paints first.
  const onDive = useStable(() => {
    markChanged();
    if (dived) {
      setDived(false);
      startTransition(() => {
        setTanks(EMPTY);
        goTo(0);
      });
      write(LOG.surface);
    } else {
      setDived(true);
      setStream((count) => count + 1);
      const down = Math.max(depth, DIVE_DEPTH);
      startTransition(() => goTo(down));
      write(LOG.dive);
    }
  });
  const onLights = useStable((on: boolean) => {
    markChanged();
    setLights(on);
    write(on ? (dived ? LOG.lightsOnDeep : LOG.lightsOn) : LOG.lightsOff);
  });
  const onSpeed = useStable((value: Speed) => {
    markChanged();
    finishPacing();
    setSpeed(value);
    write(LOG.speed[value]);
  });
  const onXrayStable = useStable(onXray);
  const onBell = useStable(() => {
    markChanged();
    const line = LOG.bell[rings % LOG.bell.length]!;
    setRings((count) => count + 1);
    // The crew answers in turn, in its own line under the porthole, once the bell has swung: the
    // log renders as a transition, which React would otherwise start before the press's own paint.
    // No toast: the line is the answer, said once, and nothing covers the bell or moves the page.
    afterPaint(() => write(line));
  });

  // The picture follows the controls once the press has painted (useAfterPaint), so no press waits
  // on the porthole's repaint.
  const scene = useAfterPaint(
    useMemo(() => ({ depth, band, tanks: full, dived, lights, speed, dives: stream, rings, changedAt }), [depth, band, full, dived, lights, speed, stream, rings, changedAt]),
  );

  return (
    <div id="stage" ref={root} className="stage" data-stage="" data-offscreen={offscreen ? "" : undefined} data-paced={paced ? "" : undefined}>
      <div className="stage-frame">
        {/* On a phone the porthole and the crew's newest line stay under the header while the console scrolls beneath them (stage.css), so every press shows its effect without the page jumping. */}
        <div className="stage-window">
          <div className="stage-porthole">
            <Scene state={scene} label={STAGE_COPY.sceneLabel} description={describeScene(scene)} motto={STAGE_COPY.motto} />
          </div>
          <CrewLine entry={log.at(-1)!} logOpen={logOpen} />
        </div>
        <section aria-label={STAGE_COPY.rail} className="stage-console">
          {/* Row one: how deep, in what water, and how fast. Labels share a baseline, controls a centre line. */}
          <div className="stage-row stage-instruments">
            <DepthReadout depth={depth} />
            <span className="stage-heading stage-speed-head" aria-hidden="true">
              {STAGE_COPY.speed}
            </span>
            <DepthControl depth={depth} onChange={onDepth} onCommitted={onDepthCommitted} />
            <SpeedControl speed={speed} onChange={onSpeed} />
          </div>
          <Ballast tanks={tanks} full={full} dived={dived} onTank={onTank} onDive={onDive} />
          <div className="stage-row stage-deck">
            <LightsControl lights={lights} onChange={onLights} />
            <ShipLog log={log} logOpen={logOpen} />
            <Bell rings={rings} onRing={onBell} />
          </div>
          <StageReal onXray={onXrayStable} />
        </section>
      </div>
    </div>
  );
}

/** The home page's stage, wired to the site's X-ray toggle so StageIsland needs no prop across the lazy boundary. */
export function HomeStage(): JSX.Element {
  return <Stage onXray={openXray} />;
}

/** The "real components" footer row: memoised so Stage state changes never re-render its Button or Link. */
const StageReal = memo(function StageReal({ onXray }: { onXray: () => void }): JSX.Element {
  return (
    <div className="stage-row stage-real" data-stage-control="xray">
      <span>{STAGE_COPY.real}</span>
      <span className="stage-real-links">
        <Button variant="plain" tone="primary" size="sm" className="h-auto min-h-0 px-1" onClick={onXray}>
          {STAGE_COPY.xray}
        </Button>
        <span aria-hidden="true">·</span>
        <Link href={STAGE_SOURCE} external tone="primary" className="px-1">
          {STAGE_COPY.source}
        </Link>
      </span>
    </div>
  );
});

/** The speaker's portrait in the crew strip: memoised so consecutive lines from the same speaker never re-render Avatar. */
const CrewFace = memo(function CrewFace({ name }: { name: Entry["name"] }): JSX.Element {
  return <Avatar name={name} src={crewFace(name)} alt="" size="sm" />;
});

/**
 * The crew's newest line, under the porthole: who said it and what, read out when it changes. At
 * rest it is the captain's welcome, which says what to do first. While the ship's log is open, the
 * log's own list reads each new line instead, so no line is read twice.
 */
const CrewLine = memo(function CrewLine({ entry, logOpen }: { entry: Entry; logOpen: Flag }): JSX.Element {
  const quiet = useSyncExternalStore(logOpen.subscribe, logOpen.get, logOpen.get);
  // The words a frame after this one paints, in a sr-only live region beside the plain paragraph
  // that already shows them: WebKit rebuilds its accessibility tree for a changed live region
  // before the next paint, and that cost landed in the same frame as the switch to still water once
  // #3139 made this line's own commit synchronous (ourostack/ouro-ui#728). Deferred this way
  // (afterPaint, as the picture's own update is), it never delays the frame the switch is measured
  // in. A region of its own, not the shared announce() others use, so two lines close together (the
  // bell answers in turn) are each still heard once instead of the second dropping the first. The
  // ref starts at this entry's id so the opening line, already on screen when the region appears,
  // is never read aloud on mount.
  const spoken = useRef(entry.id);
  const region = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const before = spoken.current;
    spoken.current = entry.id;
    if (quiet || before === entry.id) return;
    return afterPaint(() => {
      const node = region.current;
      if (node) node.textContent = `${SPEAKER[entry.name]}: ${entry.text}`;
    });
  }, [entry, quiet]);
  return (
    <p className="stage-crew" data-stage-crew="">
      <CrewFace name={entry.name} />
      <span className="stage-crew-words">
        <span className="stage-crew-name">{SPEAKER[entry.name]}:</span> {entry.text}
      </span>
      <span ref={region} className="sr-only" aria-live="polite" aria-atomic="true" />
    </p>
  );
});

/** Depth's label and its readout: the water's name and the fathoms, on the label's baseline. */
const DepthReadout = memo(function DepthReadout({ depth }: { depth: number }): JSX.Element {
  const bandLabel = BANDS.find((entry) => entry.band === bandAt(depth))!.label;
  return (
    <div className="stage-depth-head">
      <span className="stage-heading" aria-hidden="true">
        {STAGE_COPY.depth}
      </span>
      <output className="stage-readout" aria-live="off" data-stage-readout="">
        <span className="stage-band-name" data-stage-band="">
          {bandLabel}
        </span>
        <span className="stage-numeral">{depth}</span> <span className="stage-unit">fathoms</span>
      </output>
    </div>
  );
});

const DepthControl = memo(function DepthControl({ depth, onChange, onCommitted }: { depth: number; onChange: (value: number) => void; onCommitted: (value: number) => void }): JSX.Element {
  return (
    <div className="stage-depth" data-stage-control="depth">
      <Slider
        label={STAGE_COPY.depth}
        hideLabel
        min={0}
        max={MAX_DEPTH}
        step={5}
        value={depth}
        onValueChange={(value) => onChange(value as number)}
        onValueCommitted={(value) => onCommitted(value as number)}
      />
    </div>
  );
});

/** The bubbles that rise in a flooding sight glass: [cx, cy, r, delay in ms], in the glass's 44 units. */
const GAUGE_BUBBLES: ReadonlyArray<[number, number, number, number]> = [
  [15, 34, 1.7, 0],
  [24, 36, 1.2, 220],
  [30, 33, 1.5, 420],
];

/**
 * A ballast tank's sight glass: the water inside rises when the tank floods, with a few bubbles,
 * and drains when it empties. Its shape and glow come from the preset (stage.css). The glass is
 * drawn in SVG; the water and each bubble are boxes of their own over it, clipped to the glass,
 * because the compositor moves a box without the page, and an SVG shape that moves is redrawn by
 * the page every frame, which a press made then waits on (site/e2e/stage.latency.spec.ts).
 */
function SightGlass({ full }: { full: boolean }): JSX.Element {
  return (
    <span className="stage-gauge" aria-hidden="true" data-full={full ? "" : undefined} data-ouro-allow="off-theme" data-ouro-allow-why="Part of the porthole's drawing: the water in the glass is the painted sea's.">
      <svg viewBox="0 0 44 44">
        <rect className="stage-gauge-face" x="5" y="5" width="34" height="34" rx="17" />
      </svg>
      <span className="stage-gauge-glass">
        <span className="stage-gauge-water" />
        <svg viewBox="5 5 34 34">
          <path className="stage-gauge-surface" d="M5 12 Q13.5 9.5 22 12 T39 12" />
        </svg>
        {GAUGE_BUBBLES.map(([cx, cy, r, delay]) => (
          <svg key={cx} viewBox="5 5 34 34" className="stage-gauge-bubble" style={{ "--gauge-bubble-delay": `${delay}ms` } as CSSProperties}>
            <circle cx={cx} cy={cy} r={r} />
          </svg>
        ))}
      </span>
      <svg viewBox="0 0 44 44">
        <path className="stage-gauge-ticks" d="M9 15 H12.5 M9 22 H14 M9 29 H12.5" />
        <rect className="stage-gauge-bezel" x="3" y="3" width="38" height="38" rx="19" />
        <rect className="stage-gauge-seat" x="5" y="5" width="34" height="34" rx="17" />
        <rect className="stage-gauge-shine" x="1.25" y="1.25" width="41.5" height="41.5" rx="20.75" />
        <path className="stage-gauge-glint" d="M14 10.5 Q22 7.5 30 10.5" />
      </svg>
    </span>
  );
}

const TankSwitch = memo(function TankSwitch({ id, label, name, checked, onChange }: { id: TankId; label: string; name: string; checked: boolean; onChange: (id: TankId, on: boolean) => void }): JSX.Element {
  return (
    <div className="stage-tank" data-stage-control={`tank-${id}`} data-full={checked ? "" : undefined}>
      <SightGlass full={checked} />
      <span className="stage-tank-row">
        <span className="stage-tank-name" aria-hidden="true">
          {label}
        </span>
        <Switch label={name} hideLabel checked={checked} onCheckedChange={(on) => onChange(id, on)} />
      </span>
    </div>
  );
});

/** Dive: quiet until the tanks are full, then the panel's one bright button. */
const DiveControl = memo(function DiveControl({ full, dived, onPress }: { full: number; dived: boolean; onPress: () => void }): JSX.Element {
  const ready = full === 3 && !dived;
  return (
    <div className="stage-dive" data-stage-control="dive" data-ready={ready ? "" : undefined} data-ouro-allow="off-theme" data-ouro-allow-why="Its ready ring is the porthole's brass, with the lantern's light round it.">
      <Button
        size="md"
        disabled={full < 3}
        tone={ready ? "primary" : "secondary"}
        variant={ready ? "solid" : "outline"}
        aria-describedby="stage-dive-hint stage-tank-count"
        className="min-w-28"
        onClick={onPress}
      >
        {dived ? STAGE_COPY.surface : STAGE_COPY.dive}
      </Button>
      {ready ? (
        <span id="stage-dive-hint" className="stage-ready" data-stage-ready="">
          <ChimeIcon className="size-4" />
          {STAGE_COPY.ready}
        </span>
      ) : (
        <span id="stage-dive-hint" className="stage-hint">
          {dived ? STAGE_COPY.surfaceHint : STAGE_COPY.diveHint(full)}
        </span>
      )}
    </div>
  );
});

/**
 * The ballast manifold, one instrument: three sight glasses on a pipe that runs to Dive. The pipe
 * fills with water a third at a time as the tanks flood, and the count says how many are full.
 */
const Ballast = memo(function Ballast({ tanks, full, dived, onTank, onDive }: { tanks: Record<TankId, boolean>; full: number; dived: boolean; onTank: (id: TankId, on: boolean) => void; onDive: () => void }): JSX.Element {
  return (
    <fieldset className="stage-row stage-group stage-ballast" style={{ "--fill": full / 3 } as CSSProperties}>
      <legend className="stage-heading stage-ballast-head">
        {STAGE_COPY.ballast}
        <span id="stage-tank-count" aria-hidden="true" className="stage-readout" data-stage-tank-count="">
          {STAGE_COPY.tankCount(full)}
        </span>
      </legend>
      <div className="stage-manifold">
        <span className="stage-pipe" aria-hidden="true" data-ouro-allow="off-theme" data-ouro-allow-why="Part of the porthole's drawing: the pipe's inner shade is the art's, as its SVG's colours are.">
          <span className="stage-pipe-water" />
        </span>
        {TANKS.map((tank) => (
          <TankSwitch key={tank.id} id={tank.id} label={tank.label} name={tank.name} checked={tanks[tank.id]} onChange={onTank} />
        ))}
        <DiveControl full={full} dived={dived} onPress={onDive} />
      </div>
    </fieldset>
  );
});

const SpeedControl = memo(function SpeedControl({ speed, onChange }: { speed: Speed; onChange: (value: Speed) => void }): JSX.Element {
  return (
    <div className="stage-speed" data-stage-control="speed">
      <SegmentedControl label={STAGE_COPY.speed} hideLabel items={SPEEDS} value={speed} onValueChange={(value) => onChange(value as Speed)} />
    </div>
  );
});

const LightsControl = memo(function LightsControl({ lights, onChange }: { lights: boolean; onChange: (on: boolean) => void }): JSX.Element {
  return (
    <div className="stage-lights" data-stage-control="lights">
      <span className="stage-heading" aria-hidden="true">
        {STAGE_COPY.lights}
      </span>
      {/* The lamp itself, a brass-rimmed lens that lights with the lantern's light while the switch is on (stage.css). */}
      <span className="stage-lamp" aria-hidden="true" data-lit={lights ? "" : undefined} data-ouro-allow="off-theme" data-ouro-allow-why="Part of the porthole's drawing: the lamp's light is the lantern's, as the painting's is.">
        <span className="stage-lamp-light" />
      </span>
      <Switch label={STAGE_COPY.lights} hideLabel checked={lights} onCheckedChange={onChange} />
    </div>
  );
});

/** A yes or no that two parts of the stage share without re-rendering the rest: whether the log is open. */
function createFlag() {
  let value = false;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: boolean) {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
type Flag = ReturnType<typeof createFlag>;

const LogEntry = memo(function LogEntry({ entry }: { entry: Entry }): JSX.Element {
  return (
    <Message role="assistant" name={SPEAKER[entry.name]} avatar={crewFace(entry.name)}>
      {entry.text}
    </Message>
  );
});

const ShipLogFold = memo(function ShipLogFold({
  count,
  open,
  onOpenChange,
  list,
}: {
  count: number;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  list: JSX.Element;
}): JSX.Element {
  return (
    <div className="stage-log-fold" data-stage-control="log">
      <Collapsible title={STAGE_COPY.logAll(count)} open={open} onOpenChange={onOpenChange}>
        {list}
      </Collapsible>
    </div>
  );
});

/**
 * The ship's log: every line the crew has said lately, folded under "Ship's log (n)" (the newest
 * also shows under the porthole).
 */
const ShipLog = memo(function ShipLog({ log, logOpen }: { log: Entry[]; logOpen: Flag }): JSX.Element {
  const [open, setOpen] = useState(false);
  // Closed, the list keeps the lines it last showed and doesn't re-render: a line added to the hidden list cost CI's
  // WebKit a frame of 300 to 500 ms (ourostack/ouro-ui#667). It closes on what it showed, and catches up just before it
  // opens, while still hidden, so it reads out none of the lines the crew's strip already did (MessageList hears the
  // catch-up in a microtask, so the panel opens in the next one, before the frame).
  const [shown, setShown] = useState(log);
  if (open && shown !== log) setShown(log);
  const onOpenChange = useStable((next: boolean) => {
    logOpen.set(next);
    if (!next) {
      setOpen(false);
      return;
    }
    flushSync(() => setShown(log));
    queueMicrotask(() => flushSync(() => setOpen(true)));
  });
  const list = useMemo(
    () => (
      <MessageList label={STAGE_COPY.log} className="stage-log">
        {shown.map((entry) => (
          <LogEntry key={entry.id} entry={entry} />
        ))}
      </MessageList>
    ),
    [shown],
  );
  // The count follows the crew's strip by a frame. Changed in the same frame, the strip under the porthole and this title at
  // the console's foot cost CI's WebKit a repaint of everything between them: 51 to 103 ms together, against 21 to 61 ms
  // for the strip alone (ourostack/ouro-ui#5159).
  const count = useAfterPaint(log.length);
  return <ShipLogFold count={count} open={open} onOpenChange={onOpenChange} list={list} />;
});

/**
 * The bell, beside the log. Its own piece, so a ring re-renders the bell and not the log's list,
 * whose line follows once the press has painted.
 */
const Bell = memo(function Bell({ rings, onRing }: { rings: number; onRing: () => void }): JSX.Element {
  return (
    <div className="stage-bell" data-stage-control="bell" data-ring={rings === 0 ? undefined : rings % 2 ? "a" : "b"}>
      <Button variant="soft" tone="secondary" size="md" startIcon={BellIcon} onClick={onRing}>
        {STAGE_COPY.bell}
      </Button>
    </div>
  );
});
