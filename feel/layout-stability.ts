import { moves, type Box } from "./transition-check.ts";

type LayoutPhase = "boot" | "panel-toggle" | "split";

interface LayoutDetail {
  measure: "bootGeometryJumps" | "panelToggleGeometryJumps" | "splitContainerMotion" | "splitContentMotion" | "capsuleOverflows" | "restingOffPixelElements" | "subpixelShifts";
  phase: LayoutPhase;
  element: string;
  measurement: string;
  frame: number;
  atMs: number;
  valuePx: number;
  before?: Box;
  after?: Box;
  devicePixelRatio?: number;
  physicalPosition?: number;
}

interface LayoutResult {
  measures: Record<string, number>;
  unmeasured?: Record<string, string>;
  details: LayoutDetail[];
}

interface LayoutWatch {
  ready(): Promise<void>;
  phase(name: LayoutPhase): void;
  stop(): LayoutResult;
}

interface Hooks {
  painted(): Promise<void>;
  quietly<T>(fn: () => T): T;
}

interface Snapshot {
  boxes: Map<Element, Box>;
  visible: Set<Element>;
  offPixelEligible: Set<Element>;
  splitContainers: Map<Element, Box>;
  splitContent: Map<Element, Box>;
  capsules: Map<Element, { box: Box; overflowX: number; overflowY: number }>;
  animated: Set<Element>;
  scroll: Map<Element | Window, [number, number]>;
}

type Finding = LayoutDetail;

const BOX_THRESHOLD_PX = 0.5;
const CAPSULE_OVERFLOW_THRESHOLD_PX = 1;
const GEOMETRY_PROPERTIES = new Set([
  "blockSize",
  "bottom",
  "columnGap",
  "flex",
  "flexBasis",
  "gap",
  "gridTemplateColumns",
  "gridTemplateRows",
  "height",
  "inlineSize",
  "inset",
  "insetBlock",
  "insetInline",
  "left",
  "margin",
  "marginBottom",
  "marginLeft",
  "marginRight",
  "marginTop",
  "maxHeight",
  "maxWidth",
  "minHeight",
  "minWidth",
  "padding",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
  "paddingTop",
  "right",
  "rotate",
  "scale",
  "top",
  "transform",
  "translate",
  "width",
]);
const MEASURES: LayoutResult["measures"] = {
  bootGeometryJumps: 0,
  panelToggleGeometryJumps: 0,
  splitContainerMotion: 0,
  splitContentMotion: 0,
  capsuleOverflows: 0,
  restingOffPixelElements: 0,
  subpixelShifts: 0,
};

function describe(element: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const ouro = node.getAttribute("data-ouro");
    const part = node.getAttribute("data-ouro-part");
    const id = node.id ? `#${node.id}` : "";
    const index = node.parentElement ? [...node.parentElement.children].indexOf(node) : 0;
    parts.unshift(`${node.tagName.toLowerCase()}${id}${ouro ? `[${ouro}${part ? `:${part}` : ""}]` : ""}:${index}`);
  }
  return parts.join(">");
}

function radiusPx(value: string): number {
  return Math.max(0, ...value.split(/[ /]+/).map((part) => Number.parseFloat(part) || 0));
}

function snapshot(): Snapshot {
  const boxes = new Map<Element, Box>();
  const visible = new Set<Element>();
  const offPixelEligible = new Set<Element>();
  const contexts = new Map<Element, { transparent: boolean; transformed: boolean }>();
  function context(element: Element, suppliedStyle?: CSSStyleDeclaration): { transparent: boolean; transformed: boolean } {
    const cached = contexts.get(element);
    if (cached) return cached;
    const style = suppliedStyle ?? getComputedStyle(element);
    const parent = element.parentElement ? context(element.parentElement) : undefined;
    const result = {
      transparent: style.opacity === "0" || parent?.transparent === true,
      transformed: [style.transform, style.translate, style.rotate, style.scale, style.perspective].some((value) => Boolean(value) && value !== "none") || parent?.transformed === true,
    };
    contexts.set(element, result);
    return result;
  }
  const splitContainers = new Map<Element, Box>();
  const splitContent = new Map<Element, Box>();
  const capsules = new Map<Element, { box: Box; overflowX: number; overflowY: number }>();
  const animated = new Set<Element>();
  const scroll = new Map<Element | Window, [number, number]>([[window, [window.scrollX, window.scrollY]]]);
  const continuous = new Set<Element>();
  const resizableComposers = new Set<Element>();
  const resizableEditors = new Set<Element>();
  for (const composer of document.body.querySelectorAll('[data-ouro="composer"]')) {
    if (!composer.querySelector('[data-ouro-part="resize-edge"]')) continue;
    resizableComposers.add(composer);
    for (const editor of composer.querySelectorAll('textarea, [data-ouro-part="editor"]')) resizableEditors.add(editor);
  }
  const active = document.getAnimations().filter((animation) => {
    if (animation.playState !== "running" && !animation.pending) return false;
    if (!(animation.effect instanceof KeyframeEffect)) return false;
    try {
      return animation.effect.getKeyframes().some((keyframe) => Object.keys(keyframe).some((property) => GEOMETRY_PROPERTIES.has(property)));
    } catch {
      return false;
    }
  });
  for (const animation of active) {
    const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
    if (target instanceof Element) {
      if (animation.effect?.getComputedTiming().iterations === Infinity) {
        continuous.add(target);
        continue;
      }
      animated.add(target);
      if (target.parentElement && target.parentElement !== document.body && target.parentElement !== document.documentElement) animated.add(target.parentElement);
      const componentRoot = target.closest("[data-ouro]");
      if (componentRoot) animated.add(componentRoot);
    }
  }
  for (const element of document.body.querySelectorAll("*")) {
    if (element.scrollLeft !== 0 || element.scrollTop !== 0) scroll.set(element, [element.scrollLeft, element.scrollTop]);
    if (element.tagName === "SCRIPT" || element.tagName === "STYLE") continue;
    if ([...continuous].some((target) => target === element || target.contains(element))) continue;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const { x, y, width, height } = element.getBoundingClientRect();
    if (width <= 0 || height <= 0) continue;
    if (width <= 1 && height <= 1 && style.position === "absolute" && style.overflowX === "hidden" && style.overflowY === "hidden" && (style.clip !== "auto" || style.clipPath !== "none")) continue;
    const box = { x, y, width, height };
    boxes.set(element, box);
    const ownContext = context(element, style);
    const parentContext = element.parentElement ? context(element.parentElement) : undefined;
    if (!ownContext.transparent) visible.add(element);
    if (style.visibility === "visible" && !ownContext.transparent && !parentContext?.transformed) offPixelEligible.add(element);
    if (element.matches('[data-ouro="resizable"]') || resizableComposers.has(element)) splitContainers.set(element, box);
    if (element.matches('[data-ouro="resizable-panel"]') || resizableEditors.has(element)) splitContent.set(element, box);
    const shortest = Math.min(width, height);
    const radius = Math.max(radiusPx(style.borderTopLeftRadius), radiusPx(style.borderTopRightRadius), radiusPx(style.borderBottomLeftRadius), radiusPx(style.borderBottomRightRadius));
    if (radius > 0 && radius >= shortest / 2 - BOX_THRESHOLD_PX) {
      capsules.set(element, {
        box,
        overflowX: style.overflowX === "visible" ? 0 : Math.max(0, element.scrollWidth - element.clientWidth),
        overflowY: style.overflowY === "visible" ? 0 : Math.max(0, element.scrollHeight - element.clientHeight),
      });
    }
  }
  return { boxes, visible, offPixelEligible, splitContainers, splitContent, capsules, animated, scroll };
}

function scrolled(before: Snapshot, after: Snapshot): boolean {
  for (const element of new Set([...before.scroll.keys(), ...after.scroll.keys()])) {
    const old = before.scroll.get(element) ?? [0, 0];
    const next = after.scroll.get(element) ?? [0, 0];
    if (old[0] !== next[0] || old[1] !== next[1]) return true;
  }
  return false;
}

function comparable(before: Map<Element, Box> | undefined, after: Map<Element, Box>, previous: Snapshot | undefined, sample: Snapshot): number {
  if (!before || !previous || previous.animated.size > 0 || sample.animated.size > 0) return 0;
  return [...after.keys()].filter((element) => before.has(element)).length;
}

function createWatch(hooks: Hooks): LayoutWatch {
  const started = performance.now();
  const measures = { ...MEASURES };
  const unmeasured: Record<string, string> = {};
  const seenPhases = new Set<LayoutPhase>();
  const phaseFrames: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const suppressedFrames: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const observed = { boot: 0, panel: 0, container: 0, content: 0, capsule: 0 };
  let capsuleSuppressedFrames = 0;
  const findings = new Map<string, Finding>();
  const elementIds = new Map<Element, number>();
  const foundElements = new Map<Finding["measure"], Set<Element>>();
  let phase: LayoutPhase = "boot";
  seenPhases.add(phase);
  let previous: Snapshot | undefined;
  let active = true;
  let inputSinceSample = false;
  const precisionComparisons: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const restingEdges: Record<LayoutPhase, number> = { boot: 0, "panel-toggle": 0, split: 0 };
  const inputEvents = ["pointerdown", "pointerup", "pointermove", "mousedown", "mouseup", "mousemove", "click", "keydown", "keyup", "wheel", "touchstart", "touchmove", "touchend", "input", "scroll"];
  const onInput = () => { inputSinceSample = true; };
  for (const event of inputEvents) window.addEventListener(event, onInput, true);
  let frame = 0;
  let readyResolve!: () => void;
  const ready = new Promise<void>((resolve) => (readyResolve = resolve));

  function record(finding: Finding, element: Element): void {
    if (!elementIds.has(element)) elementIds.set(element, elementIds.size);
    const key = `${finding.measure}\u0000${elementIds.get(element)}${finding.measure === "restingOffPixelElements" ? `\u0000${finding.measurement}` : ""}`;
    const old = findings.get(key);
    if (old === undefined || finding.valuePx > old.valuePx) findings.set(key, finding);
    if (!foundElements.has(finding.measure)) foundElements.set(finding.measure, new Set());
    foundElements.get(finding.measure)!.add(element);
  }

  function recordMoves(
    before: Map<Element, Box>,
    after: Map<Element, Box>,
    measure: Finding["measure"],
    atMs: number,
    wasAnimated: Set<Element>,
    nowAnimated: Set<Element>,
  ): void {
    if (wasAnimated.size > 0 || nowAnimated.size > 0) return;
    const named = new Map([...after.keys()].map((element) => [describe(element), element]));
    for (const move of moves(before, after, frame, Math.round(atMs), describe)) {
      const element = named.get(move.element);
      if (!element) continue;
      const beforeBox = before.get(element)!;
      const afterBox = after.get(element)!;
      const valuePx = Math.max(Math.abs(move.dx), Math.abs(move.dy), Math.abs(move.dw), Math.abs(move.dh));
      record({ measure, phase, element: move.element, measurement: "bounding-box", frame, atMs: Math.round(atMs), valuePx, before: beforeBox, after: afterBox }, element);
    }
  }

  function recordCapsules(sample: Snapshot, atMs: number): void {
    if (sample.animated.size > 0) {
      capsuleSuppressedFrames += 1;
      return;
    }
    for (const [element, capsule] of sample.capsules) {
      observed.capsule += 1;
      const valuePx = Math.max(capsule.overflowX, capsule.overflowY);
      if (valuePx < CAPSULE_OVERFLOW_THRESHOLD_PX) continue;
      const measurement = capsule.overflowX >= capsule.overflowY ? "horizontal-overflow" : "vertical-overflow";
      record({
        measure: "capsuleOverflows",
        phase,
        element: describe(element),
        measurement,
        frame,
        atMs: Math.round(atMs),
        valuePx,
        after: capsule.box,
      }, element);
    }
  }

  function update(sample: Snapshot, atMs: number): void {
    frame += 1;
    phaseFrames[phase] += 1;
    if (sample.animated.size > 0) suppressedFrames[phase] += 1;
    if (previous && !inputSinceSample && !scrolled(previous, sample) && previous.animated.size === 0 && sample.animated.size === 0) {
      for (const [element, after] of sample.boxes) {
        const before = previous.boxes.get(element);
        if (!before) continue;
        precisionComparisons[phase] += 1;
        const changes = [after.x - before.x, after.y - before.y, after.width - before.width, after.height - before.height].map(Math.abs);
        const valuePx = Math.max(0, ...changes.filter((value) => value > 0 && value < 1));
        // A zero-opacity element or ancestor paints no content; the opacity fixture
        // contrasts its drift with the same movement on visible content.
        if (valuePx > 0 && previous.visible.has(element) && sample.visible.has(element)) {
          record({ measure: "subpixelShifts", phase, element: describe(element), measurement: "bounding-box", frame, atMs: Math.round(atMs), valuePx, before, after }, element);
        }
        if (!previous.offPixelEligible.has(element) || !sample.offPixelEligible.has(element)) continue;
        for (const [edge, oldPosition, position] of [
          ["top", before.y, after.y],
          ["bottom", before.y + before.height, after.y + after.height],
        ] as const) {
          if (position !== oldPosition) continue;
          restingEdges[phase] += 1;
          const dpr = window.devicePixelRatio;
          const physicalPosition = position * dpr;
          const distance = Math.abs(physicalPosition - Math.round(physicalPosition));
          if (distance === 0) continue;
          record({ measure: "restingOffPixelElements", phase, element: describe(element), measurement: `${edge}-off-physical-pixel`, frame, atMs: Math.round(atMs), valuePx: distance / dpr, after, devicePixelRatio: dpr, physicalPosition }, element);
        }
      }
    }
    inputSinceSample = false;
    if (phase === "boot") {
      observed.boot += comparable(previous?.boxes, sample.boxes, previous, sample);
      if (previous) recordMoves(previous.boxes, sample.boxes, "bootGeometryJumps", atMs, previous.animated, sample.animated);
    } else if (phase === "panel-toggle") {
      observed.panel += comparable(previous?.boxes, sample.boxes, previous, sample);
      if (previous) recordMoves(previous.boxes, sample.boxes, "panelToggleGeometryJumps", atMs, previous.animated, sample.animated);
    } else {
      observed.container += comparable(previous?.splitContainers, sample.splitContainers, previous, sample);
      observed.content += comparable(previous?.splitContent, sample.splitContent, previous, sample);
      if (previous) {
        recordMoves(previous.splitContainers, sample.splitContainers, "splitContainerMotion", atMs, previous.animated, sample.animated);
        recordMoves(previous.splitContent, sample.splitContent, "splitContentMotion", atMs, previous.animated, sample.animated);
      }
    }
    recordCapsules(sample, atMs);
    previous = sample;
  }

  function everyFrameSuppressed(name: LayoutPhase): boolean {
    return phaseFrames[name] > 0 && suppressedFrames[name] === phaseFrames[name];
  }

  async function sampleLoop(): Promise<void> {
    await hooks.painted();
    if (!active) {
      readyResolve();
      return;
    }
    update(hooks.quietly(snapshot), performance.now() - started);
    readyResolve();
    while (active) {
      await hooks.painted();
      if (!active) break;
      const current = hooks.quietly(snapshot);
      update(current, performance.now() - started);
    }
  }

  void sampleLoop();

  return {
    ready: () => ready,
    phase(name) {
      phase = name;
      seenPhases.add(name);
      if (previous !== undefined) previous = hooks.quietly(snapshot);
    },
    stop() {
      active = false;
      for (const event of inputEvents) window.removeEventListener(event, onInput, true);
      if (precisionComparisons[phase] === 0) unmeasured.subpixelShifts = "no comparable frames in this phase without input, scrolling or finite geometry animation";
      if (restingEdges[phase] === 0) unmeasured.restingOffPixelElements = "no resting edges were measured in this phase without input, scrolling or finite geometry animation";
      for (const [measure, seen] of [
        ["bootGeometryJumps", observed.boot],
        ["panelToggleGeometryJumps", observed.panel],
        ["splitContainerMotion", observed.container],
        ["splitContentMotion", observed.content],
        ["capsuleOverflows", observed.capsule],
      ] as const) {
        if (measure === "bootGeometryJumps" && (seen === 0 || phaseFrames.boot < 2)) {
          unmeasured[measure] = everyFrameSuppressed("boot") ? "all painted frames overlapped a finite geometry animation" : "no painted frames contained measurable elements";
        }
        else if (measure === "panelToggleGeometryJumps" && (!seenPhases.has("panel-toggle") || phaseFrames["panel-toggle"] < 2 || seen === 0)) {
          unmeasured[measure] = !seenPhases.has("panel-toggle")
            ? "the panel-toggle phase was not observed"
            : everyFrameSuppressed("panel-toggle")
              ? "all panel-toggle frames overlapped a finite geometry animation"
              : "no painted panel-toggle frames contained measurable elements";
        } else if (measure === "splitContainerMotion" && (!seenPhases.has("split") || phaseFrames.split < 2 || seen === 0)) {
          unmeasured[measure] = !seenPhases.has("split")
            ? "the split phase was not observed"
            : everyFrameSuppressed("split")
              ? "all split frames overlapped a finite geometry animation"
              : "no resizable split container was measured";
        } else if (measure === "splitContentMotion" && (!seenPhases.has("split") || phaseFrames.split < 2 || seen === 0)) {
          unmeasured[measure] = !seenPhases.has("split")
            ? "the split phase was not observed"
            : everyFrameSuppressed("split")
              ? "all split frames overlapped a finite geometry animation"
              : "no resizable panel content was measured";
        } else if (measure === "capsuleOverflows" && seen === 0) {
          unmeasured[measure] = capsuleSuppressedFrames > 0 ? "capsule samples overlapped finite geometry animations" : "no capsule-shaped element was measured";
        }
      }
      for (const measure of Object.keys(measures) as Finding["measure"][]) {
        measures[measure] = foundElements.get(measure)?.size ?? 0;
      }
      const result: LayoutResult = { measures, details: [...findings.values()] };
      if (Object.keys(unmeasured).length > 0) {
        for (const measure of Object.keys(unmeasured)) delete result.measures[measure];
        result.unmeasured = unmeasured;
      }
      return result;
    },
  };
}

const install = window as unknown as { ouroFeelLayoutStability?: (hooks: Hooks) => LayoutWatch };
install.ouroFeelLayoutStability = createWatch;
