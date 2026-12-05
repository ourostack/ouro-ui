/** A motion finding contains no page text or user input. */
interface MotionDetail {
  measure: string;
  element: string;
  detail: string;
}

interface MotionOptions {
  case: string;
  /** Element that follows the pointer during a drag. */
  gesture?: string;
  /** Axis the drag follows. */
  axis?: "x" | "y";
  /** Whether this case exercises a frequent interaction. */
  frequent?: boolean;
}

/** Watches browser animations and, when requested, a drag target. */
// Used by probe.ts after both sources are combined into the shipped script.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function createMotionProbe(options: MotionOptions) {
  const details: MotionDetail[] = [];
  const seen = new WeakSet<Animation>();
  const findings = new WeakMap<Element, Map<string, { action: number; index: number }>>();
  const counts: Record<string, number> = { motionProperties: 0, motionDurations: 0, motionEasing: 0, motionKeyboard: 0, motionGesture: 0, motionInterruption: 0 };
  const unmeasured: Record<string, string> = {};
  const supportsAnimations = typeof document.getAnimations === "function" && typeof KeyframeEffect !== "undefined";
  let keyboard = false;
  const keyboardTargets = new Set<Element>();
  let keySeen = false;
  let keyGeneration = 0;
  let drag: { pointer: number; start: number; origin: number; distance: number; pending: boolean } | undefined;
  let gestureSamples = 0;
  let interruptions = 0;
  let active = true;
  let frame = 0;
  let sampled = false;
  let observed = 0;
  let timed = 0;
  let actionSeen = false;
  let actionId = 0;
  let pointerClick = false;
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (options.frequent) counts.motionFrequent = 0;
  if (reduced) counts.motionReduced = 0;

  const name = (el: Element): string => {
    if (el.id) return `${el.tagName.toLowerCase()}#${CSS.escape(el.id)}`;
    const parent = el.parentElement;
    return parent ? `${name(parent)} > ${el.tagName.toLowerCase()}:nth-child(${[...parent.children].indexOf(el) + 1})` : el.tagName.toLowerCase();
  };
  const add = (measure: string, element: Element, detail: string) => {
    let perMeasure = findings.get(element);
    if (!perMeasure) findings.set(element, perMeasure = new Map());
    const previous = perMeasure.get(measure);
    if (previous?.action === actionId) {
      const finding = details[previous.index]!;
      if (!finding.detail.split("; ").includes(detail)) finding.detail += `; ${detail}`;
      return;
    }
    perMeasure.set(measure, { action: actionId, index: details.length });
    counts[measure] = (counts[measure] ?? 0) + 1;
    details.push({ measure, element: name(element), detail });
  };
  const coordinate = (event: PointerEvent) => options.axis === "y" ? event.clientY : event.clientX;
  const position = (element: Element) => {
    const box = element.getBoundingClientRect();
    return options.axis === "y" ? box.y : box.x;
  };
  const target = () => options.gesture ? document.querySelector(options.gesture) : null;
  const animations = () => supportsAnimations ? document.getAnimations() : [];
  const easingValue = (value: string): string => {
    const style = document.createElement("div").style;
    style.animationTimingFunction = value;
    const normalized = style.animationTimingFunction;
    const keywords: Record<string, string> = {
      linear: "cubic-bezier(0, 0, 1, 1)",
      ease: "cubic-bezier(0.25, 0.1, 0.25, 1)",
      "ease-in": "cubic-bezier(0.42, 0, 1, 1)",
      "ease-out": "cubic-bezier(0, 0, 0.58, 1)",
      "ease-in-out": "cubic-bezier(0.42, 0, 0.58, 1)",
      "step-start": "steps(1, start)",
      "step-end": "steps(1, end)",
    };
    const canonical = keywords[normalized] ?? normalized;
    const bezier = /^cubic-bezier\(([^)]+)\)$/.exec(canonical);
    if (bezier) return `cubic-bezier(${bezier[1]!.split(",").map((part) => Number(part.trim())).join(",")})`;
    return canonical.replace(/\s+/g, "");
  };
  const scan = () => {
    for (const animation of animations()) {
      if (seen.has(animation) || animation.playState === "idle") continue;
      const effect = animation.effect;
      if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof Element)) continue;
      seen.add(animation);
      observed++;
      const el = effect.target;
      const keyframes = effect.getKeyframes();
      const keys = [...new Set(keyframes.flatMap((keyframe) => Object.keys(keyframe)))];
      const metadata = new Set(["offset", "computedOffset", "easing", "composite"]);
      const allowed = new Set(["transform", "translate", "rotate", "scale", "opacity"]);
      const transition = typeof CSSTransition !== "undefined" ? animation instanceof CSSTransition : "transitionProperty" in animation;
      const color = /^(color|backgroundColor|border(?:Top|Right|Bottom|Left|BlockStart|BlockEnd|InlineStart|InlineEnd)?Color|outlineColor|textDecorationColor|fill|stroke)$/;
      const changes = (key: string) => {
        const values = keyframes.flatMap((keyframe) => key in keyframe ? [keyframe[key as keyof Keyframe]] : []);
        return values.length < 2 || values.some((value) => value !== values[0]);
      };
      const custom = keys.filter((key) => key.startsWith("--") && changes(key));
      if (custom.length) {
        const reason = `animated custom properties (${custom.join(", ")}) may affect other properties; their visible effect is not observable`;
        unmeasured.motionProperties = reason;
        if (reduced) unmeasured.motionReduced = reason;
      }
      const forbidden = keys.filter((key) => !key.startsWith("--") && !metadata.has(key) && key !== "visibility" && !allowed.has(key) && !(transition && color.test(key)) && changes(key));
      if (forbidden.length) add("motionProperties", el, `animated properties: ${forbidden.join(", ")}`);
      const reducedForbidden = keys.filter((key) => /^(transform|translate|rotate|scale|top|right|bottom|left|inset(?:Block|Inline)?(?:Start|End)?|(?:min|max)?(?:Width|Height|InlineSize|BlockSize)|width|height|inlineSize|blockSize|margin.*|padding.*|gap|rowGap|columnGap|flexBasis|gridTemplate(?:Columns|Rows)|fontSize|lineHeight|letterSpacing|wordSpacing)$/.test(key) && changes(key));
      if (reduced && reducedForbidden.length) add("motionReduced", el, `reduced-motion animated properties: ${reducedForbidden.join(", ")}`);
      const duration = effect.getComputedTiming().duration;
      if (typeof duration === "number" && duration > 0) {
        timed++;
        const style = getComputedStyle(el);
        const durations: number[] = [];
        const easings: string[] = [];
        let fast: number | undefined;
        for (let i = 0; i < style.length; i++) {
          const property = style.item(i);
          const value = style.getPropertyValue(property).trim();
          if (property.startsWith("--ouro-duration-")) {
            const match = /^([\d.]+)\s*(ms|s)$/.exec(value);
            if (match) {
              const parsed = Number(match[1]) * (match[2] === "s" ? 1000 : 1);
              durations.push(parsed);
              if (property === "--ouro-duration-fast") fast = parsed;
            }
          } else if (property.startsWith("--ouro-ease-")) {
            const normalized = easingValue(value);
            if (normalized) easings.push(normalized);
          }
        }
        const timing = effect.getTiming();
        if (timing.delay !== 0 || timing.iterations !== 1 || timing.endDelay !== 0) {
          details.push({ measure: "motionTiming", element: name(el), detail: `duration ${duration}ms; delay ${timing.delay}ms; end delay ${timing.endDelay}ms; iterations ${timing.iterations}` });
          unmeasured.motionTiming = "animation delays and iteration counts are reported separately but not judged against a timing policy";
        }
        // A CSS reversal shortens the effect duration; the current computed transition style
        // may have changed since that effect was created and cannot reliably recover it.
        const ambiguous = transition || typeof CSSTransition === "undefined";
        const durationLimit = transition
          ? "CSS transition effect durations can be shortened by reversal; the original declared duration is not reliably observable"
          : "CSS transitions cannot be reliably distinguished in this browser; effect durations may be shortened by reversal";
        if (ambiguous) unmeasured.motionDurations = durationLimit;
        else if (!durations.length) unmeasured.motionDurations = "no readable --ouro-duration-* tokens on an animated element";
        else if (!durations.some((value) => Math.abs(value - duration) < 0.1)) add("motionDurations", el, `duration ${duration}ms, delay ${timing.delay}ms, iterations ${timing.iterations}: duration does not match a readable Ouro duration token`);
        const effectEasing = timing.easing ?? "linear";
        const segmentEasings = keyframes.slice(0, -1).map((keyframe) => keyframe.easing ?? "linear");
        const linear = easingValue("linear");
        const segmentsAreNeutral = segmentEasings.every((value) => easingValue(value) === linear);
        const actualEasings = segmentsAreNeutral
          ? [effectEasing]
          : easingValue(effectEasing) === linear ? segmentEasings : [effectEasing, ...segmentEasings];
        if (!easings.length) unmeasured.motionEasing = "no readable --ouro-ease-* tokens on an animated element";
        else if (actualEasings.some((value) => !easings.includes(easingValue(value)))) add("motionEasing", el, `easing ${actualEasings.join(", ")} does not match a readable Ouro easing token`);
        if (options.frequent) {
          if (ambiguous) unmeasured.motionFrequent = durationLimit;
          else if (fast === undefined) unmeasured.motionFrequent = "no readable --ouro-duration-fast token on an animated element";
          else if (duration > fast + 0.1 || !durations.some((value) => Math.abs(value - duration) < 0.1)) add("motionFrequent", el, `frequent interaction duration ${duration}ms does not match a duration token at or under --ouro-duration-fast (${fast}ms)`);
        }
        if (keyboard && [...keyboardTargets].some((target) => target === el || target.contains(el))) add("motionKeyboard", el, `motion lasting ${duration}ms was observed on the keyboard target or its controlled element within two frames of keyboard input`);
      }
    }
  };
  const tick = () => {
    if (!active) return;
    sampled = true;
    scan();
    frame = requestAnimationFrame(tick);
  };
  const keydown = (event: KeyboardEvent) => {
    if (["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "NumLock", "ScrollLock"].includes(event.key)) return;
    scan();
    actionId++;
    pointerClick = false;
    actionSeen = true;
    keySeen = true;
    keyboard = true;
    keyboardTargets.clear();
    if (event.target instanceof Element) {
      keyboardTargets.add(event.target);
      for (const id of (event.target.getAttribute("aria-controls") ?? "").split(/\s+/)) {
        const controlled = document.getElementById(id);
        if (controlled) keyboardTargets.add(controlled);
      }
    }
    const generation = ++keyGeneration;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (keyGeneration === generation) keyboard = false;
    }));
  };
  const focus = (event: FocusEvent) => {
    if (keyboard && event.target instanceof Element) keyboardTargets.add(event.target);
  };
  const down = (event: PointerEvent) => {
    scan();
    actionId++;
    pointerClick = true;
    actionSeen = true;
    const el = target();
    if (!el || !(event.target instanceof Node) || !el.contains(event.target)) return;
    const before = position(el);
    drag = { pointer: event.pointerId, start: coordinate(event), origin: before, distance: 0, pending: false };
    const running = animations().some((animation) => animation.playState === "running" && (animation.effect as KeyframeEffect | null)?.target === el);
    if (running) requestAnimationFrame(() => {
      if (!active || !el.isConnected) return;
      interruptions++;
      const change = position(el) - before;
      const stillRunning = animations().some((animation) => animation.playState === "running" && (animation.effect as KeyframeEffect | null)?.target === el);
      if (Math.abs(change) >= 0.5 || stillRunning) add("motionInterruption", el, `after interruption moved ${change.toFixed(1)}px; animation ${stillRunning ? "still running" : "stopped"}`);
    });
  };
  const move = (event: PointerEvent) => {
    actionSeen = true;
    const el = target();
    const current = drag;
    if (!el || !current || current.pointer !== event.pointerId) return;
    current.distance = coordinate(event) - current.start;
    if (Math.abs(current.distance) < 1 || current.pending) return;
    current.pending = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!active || !el.isConnected) return;
      current.pending = false;
      const distance = current.distance;
      const moved = position(el) - current.origin;
      gestureSamples++;
      if (Math.abs(moved - distance) >= 1) add("motionGesture", el, `pointer moved ${distance.toFixed(1)}px, element moved ${moved.toFixed(1)}px`);
    }));
  };
  const up = (event: PointerEvent) => {
    if (drag?.pointer === event.pointerId) drag = undefined;
  };
  const hover = () => {
    scan();
    actionId++;
    actionSeen = true;
  };
  const click = (event: MouseEvent) => {
    scan();
    if ((!pointerClick || event.detail === 0) && !keyboard) actionId++;
    pointerClick = false;
    actionSeen = true;
  };
  const action = () => { actionSeen = true; };
  const existing = animations();
  for (const animation of existing) seen.add(animation);
  if (existing.length) unmeasured.motionPreexisting = "animations already present when the watch started are not assessed";
  document.addEventListener("keydown", keydown, true);
  document.addEventListener("focusin", focus, true);
  document.addEventListener("pointerdown", down, true);
  document.addEventListener("pointermove", move, true);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", up, true);
  document.addEventListener("pointerover", hover, true);
  document.addEventListener("click", click, true);
  document.addEventListener("input", action, true);
  document.addEventListener("animationstart", scan, true);
  document.addEventListener("transitionrun", scan, true);
  if (supportsAnimations) frame = requestAnimationFrame(tick);
  return {
    stop() {
      scan();
      active = false;
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("focusin", focus, true);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
      document.removeEventListener("pointerover", hover, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("input", action, true);
      document.removeEventListener("animationstart", scan, true);
      document.removeEventListener("transitionrun", scan, true);
      const applicable = ["motionProperties", "motionDurations", "motionEasing", "motionKeyboard", ...(options.frequent ? ["motionFrequent"] : []), ...(reduced ? ["motionReduced"] : [])];
      if (!supportsAnimations) for (const key of [...applicable, "motionInterruption"]) unmeasured[key] = "browser animation inspection is unavailable";
      if (!sampled) for (const key of applicable) unmeasured[key] ??= "no animation frame was sampled";
      if (!observed && !actionSeen) for (const key of ["motionProperties", "motionDurations", "motionEasing"]) unmeasured[key] ??= "no action or animation was observed";
      else if (observed && !timed) for (const key of ["motionDurations", "motionEasing"]) unmeasured[key] ??= "no positive animation duration was observed";
      if (options.frequent && !actionSeen && !timed) unmeasured.motionFrequent ??= "no action or positive animation duration was observed during the frequent interaction";
      else if (options.frequent && observed && !timed) unmeasured.motionFrequent ??= "no positive animation duration was observed during the frequent interaction";
      if (typeof matchMedia !== "function") unmeasured.motionReduced ??= "reduced-motion preference is unavailable";
      else if (reduced && !observed && !actionSeen) unmeasured.motionReduced ??= "no action or animation was observed with reduced motion enabled";
      if (!keySeen) unmeasured.motionKeyboard = "no keyboard input was observed";
      if (!gestureSamples) unmeasured.motionGesture = "no pointer movement on the declared gesture target was sampled";
      if (!interruptions) unmeasured.motionInterruption = "no running target animation was interrupted and sampled";
      unmeasured.motionScripted = "script-driven motion without a Web Animations effect is not observable by this probe";
      unmeasured.motionTokenSource = "computed timing values cannot prove that the animation used a token reference";
      unmeasured.motionKeyboardAttribution = "animations within two frames of a keydown may be unrelated; later or asynchronous effects are not attributed";
      for (const key of Object.keys(unmeasured)) if (counts[key] === 0) delete counts[key];
      return { measures: counts, unmeasured, motionDetails: details };
    },
  };
}
