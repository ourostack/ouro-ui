export { visibleAnimation };

type RegisterAnimation = (element: SVGSVGElement) => () => void;
const documents = new WeakMap<Document, RegisterAnimation>();

/**
 * Keeps an active loading icon still while its box is hidden. Inactive icons take no ref.
 * CSS handles explicit hidden subtrees; computed ancestor opacity and zero-size boxes need a
 * shared observer. Registration and updates read no layout: sizes come from the resize observer's reports,
 * and the first one resumes a shown icon before paint. There is no timer or frame loop at rest.
 * @claim "Inactive icons take no ref." registry/ouro/components/ouro/sync-status/sync-status.tsx verify:fileLine(registry/ouro/components/ouro/sync-status/sync-status.tsx, /ref=\{animated && state === "saving" \? visibleAnimation : undefined\}/)
 * @claim "CSS handles explicit hidden subtrees; computed ancestor opacity and zero-size boxes need a shared observer." registry/ouro/components/ouro/spinner/spinner.test.tsx verify:testExists(registry/ouro/components/ouro/spinner/spinner.test.tsx::Spinner > pauses its loading animation while hidden and resumes when shown)
 * @claim "There is no timer or frame loop at rest." registry/ouro/lib/ouro/visible-animation.test.ts verify:testExists(registry/ouro/lib/ouro/visible-animation.test.ts::visibleAnimation > pauses after a fade out and resumes during a fade in, without a loop at rest)
 * @claim "Registration reads no layout; the first native size report resumes a shown icon before paint." registry/ouro/lib/ouro/visible-animation.test.ts verify:testExists(registry/ouro/lib/ouro/visible-animation.test.ts::visibleAnimation > registers without reading layout and resumes before its first shown frame)
 * @internal
 */
function visibleAnimation(element: SVGSVGElement): () => void {
  const document = element.ownerDocument;
  const window = document.defaultView!;
  let register = documents.get(document);
  if (!register) {
    const elements = new Set<SVGSVGElement>();
    // Sizes come from the resize observer's reports, so a reading pass asks for style, never for layout.
    const sizes = new Map<SVGSVGElement, { width: number; height: number }>();
    const update = () => {
      const readings = [...elements].map((icon) => {
        const size = sizes.get(icon);
        return [icon, !icon.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || !size?.width || !size.height] as const;
      });
      for (const [icon, paused] of readings) icon.toggleAttribute("data-ouro-animation-paused", paused);
    };
    const mutations = new MutationObserver((records) => {
      if (records.some(({ attributeName }) => attributeName !== "data-ouro-animation-paused")) update();
    });
    mutations.observe(document.documentElement, { attributes: true, childList: true, characterData: true, subtree: true });
    const resize = new ResizeObserver((entries) => {
      for (const { target, borderBoxSize } of entries) {
        const box = borderBoxSize[0];
        if (box && elements.has(target as SVGSVGElement)) sizes.set(target as SVGSVGElement, { width: box.inlineSize, height: box.blockSize });
      }
      update();
    });
    // During a fade the mutation sees its starting opacity, not the value on later frames.
    const transitions = new Set<Element>();
    let frame = 0;
    const prune = () => {
      for (const target of transitions) if (![...elements].some((icon) => target.contains(icon))) transitions.delete(target);
      if (!transitions.size) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const tick = () => {
      update();
      frame = window.requestAnimationFrame(tick);
    };
    const transition = (event: Event) => {
      const change = event as TransitionEvent;
      const target = change.target;
      if (!["opacity", "visibility"].includes(change.propertyName) || !(target instanceof Element)) return;
      if (change.type === "transitionrun") {
        if (![...elements].some((icon) => target.contains(icon))) return;
        transitions.add(target);
        if (!frame) frame = window.requestAnimationFrame(tick);
      } else {
        transitions.delete(target);
        prune();
        update();
      }
    };
    const events = ["toggle", "focusin", "focusout", "pointerover", "pointerout", "input", "change", "animationend", "animationcancel"];
    for (const event of events) document.addEventListener(event, update, true);
    for (const event of ["transitionrun", "transitionend", "transitioncancel"]) document.addEventListener(event, transition, true);
    window.addEventListener("resize", update);
    register = (icon) => {
      elements.add(icon);
      icon.toggleAttribute("data-ouro-animation-paused", true);
      resize.observe(icon);
      return () => {
        elements.delete(icon);
        sizes.delete(icon);
        prune();
        resize.unobserve(icon);
        icon.removeAttribute("data-ouro-animation-paused");
        if (!elements.size) {
          mutations.disconnect();
          resize.disconnect();
          for (const event of events) document.removeEventListener(event, update, true);
          for (const event of ["transitionrun", "transitionend", "transitioncancel"]) document.removeEventListener(event, transition, true);
          window.removeEventListener("resize", update);
          documents.delete(document);
        }
      };
    };
    documents.set(document, register);
  }
  return register(element);
}
