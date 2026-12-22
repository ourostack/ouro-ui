import { Component, lazy, Suspense, useCallback, useEffect, useRef, type ComponentType, type ErrorInfo, type JSX, type ReactNode } from "react";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { Container } from "../../components/container";
import { ISLAND_FALLBACK } from "../copy";

/**
 * Resolves once the element with this id comes within half a screen of the viewport, or at once
 * where there is no such element or no IntersectionObserver.
 */
export function nearScreen(id: string): Promise<void> {
  return new Promise((resolve) => {
    const element = document.getElementById(id);
    if (!element || typeof IntersectionObserver === "undefined") {
      resolve();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        resolve();
      },
      { rootMargin: "50% 0px" },
    );
    observer.observe(element);
  });
}

/** The ids of the islands on the page whose content has not yet committed, neither loaded nor failed. */
const waiting = new Set<string>();

/**
 * The ids of the islands on the page still waiting for their chunk: mounted, with neither their
 * content nor their fallback in the page yet. A test waits for none before it reads the page whole,
 * because an island that commits later adds its section between others and moves every heading after it.
 */
export function waitingIslands(): string[] {
  return [...waiting];
}

/** Calls `onHydrated` once the island's content has committed, which in the browser is once React has hydrated it. */
function Hydrated({ onHydrated }: { onHydrated: () => void }): null {
  useEffect(onHydrated, [onHydrated]);
  return null;
}

/**
 * What an island shows when its chunk won't load: a line saying so, with a way to reload (a reload
 * starts the page's module loading afresh), in a section with the island's own id, so links to it
 * still land. `data-island-failed` keeps the error's name and message, so a screenshot or a saved page
 * says whether a chunk failed to fetch or the island's own code threw (#2059).
 */
export function IslandFallback({ id, error = "" }: { id: string; error?: string }): JSX.Element {
  return (
    <section id={id} data-island-failed={error}>
      <Container className="py-10 text-muted-foreground">
        <p className="m-0">
          {ISLAND_FALLBACK.text} <Link href="">{ISLAND_FALLBACK.reload}</Link>
        </p>
      </Container>
    </section>
  );
}

/**
 * Keeps an island's failure to itself: the rest of the page stays hydrated and answers, and the page
 * still marks itself ready (app.tsx), while the island shows its fallback.
 */
export class IslandBoundary extends Component<{ id: string; children: ReactNode }, { failed: boolean; error: string }> {
  override state = { failed: false, error: "" };

  override componentDidMount(): void {
    if (!this.state.failed) waiting.add(this.props.id);
  }

  override componentWillUnmount(): void {
    waiting.delete(this.props.id);
  }

  static getDerivedStateFromError(error: unknown): { failed: boolean; error: string } {
    const { name, message } = error instanceof Error ? error : { name: "Error", message: String(error) };
    return { failed: true, error: `${name}: ${message}`.slice(0, 300) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    waiting.delete(this.props.id);
    console.error(`[ouro-site] The ${this.props.id} island did not load.`, error, info.componentStack);
  }

  override render(): ReactNode {
    return this.state.failed ? <IslandFallback id={this.props.id} error={this.state.error} /> : this.props.children;
  }
}

/**
 * Each chapter as an island (site-design.md: each chapter "hydrated when it nears the viewport"). The
 * server renders it whole, so it reads before any JavaScript; in the browser its chunk loads only
 * as the chapter nears the screen, and React hydrates the server's HTML then. Until that moment the
 * page's own closure carries none of its code. A press that lands on the island before then is held
 * and made again once it has hydrated, so a button pressed as the section scrolls in still answers,
 * unless the reader has pressed or typed elsewhere since. A chunk that fails to load leaves the
 * island's fallback and the rest of the page working (IslandBoundary). It is not tried again in
 * place: the browser keeps a failed module fetch for the page's life, so only a reload loads it afresh.
 */
export function island(id: string, load: () => Promise<{ default: ComponentType }>): () => JSX.Element {
  const Chapter = lazy(() => (import.meta.env.SSR ? load() : nearScreen(id).then(load)));
  return function Island(): JSX.Element {
    const hydrated = useRef(false);
    const held = useRef<HTMLElement | null>(null);
    const stopListeners = useRef<(() => void) | null>(null);
    useEffect(() => {
      const element = document.getElementById(id);
      if (!element || hydrated.current) return;
      // On the window, ahead of React's own listener, which stops a press on HTML it has not hydrated, and ahead of the
      // head script's on the document (src/early-input.ts), which keeps a tap anywhere else: a press in an island is
      // held here, under this rule that a later press elsewhere drops it, and the head script never sees it.
      const hold = (event: MouseEvent) => {
        if (hydrated.current || !(event.target instanceof Element) || !element.contains(event.target)) return;
        const target = event.target.closest<HTMLElement>("*:not(svg *)");
        if (!target) return;
        event.preventDefault();
        event.stopPropagation();
        held.current = target;
      };
      // A press or key anywhere else since then makes the held press stale: it is dropped, not made out of turn.
      const drop = (event: Event) => {
        if (held.current && !(event.target instanceof Node && held.current.contains(event.target))) held.current = null;
      };
      const stop = () => {
        window.removeEventListener("click", hold, true);
        window.removeEventListener("pointerdown", drop, true);
        window.removeEventListener("keydown", drop, true);
        stopListeners.current = null;
      };
      stopListeners.current = stop;
      window.addEventListener("click", hold, true);
      window.addEventListener("pointerdown", drop, true);
      window.addEventListener("keydown", drop, true);
      return stop;
    }, []);
    const onHydrated = useCallback(() => {
      hydrated.current = true;
      waiting.delete(id);
      if (!held.current) {
        stopListeners.current?.();
        return;
      }
      // A task later, so the press meets state React brought up to date after hydrating, such as the
      // reader's stored theme. It stays held until then, so a press or key in between still drops it.
      setTimeout(() => {
        const target = held.current;
        held.current = null;
        stopListeners.current?.();
        if (target?.isConnected) target.click();
      });
    }, []);
    return (
      <IslandBoundary id={id}>
        <Suspense>
          <Chapter />
          <Hydrated onHydrated={onHydrated} />
        </Suspense>
      </IslandBoundary>
    );
  };
}

export const ChapterOneIsland = island("chapter-one", () => import("./chapter-one"));

/** Chapter II: its Chart, and Recharts with it, load only with this island, never with the page. */
export const ChapterTwoIsland = island("chapter-two", () => import("./chapter-two"));

export const ChapterThreeIsland = island("chapter-three", () => import("./chapter-three"));

/** The Ouro AX page's body (ax/ax-page.tsx): its script, with the kit's example tool, loads only on that page. */
export const AxIsland = island("ax", () => import("../../ax/ax-page"));

/** The Ouro AX hero's exhibit (ax/exhibit.tsx), an island in the same way, which shares the page's chunk for its parts. */
export const AxExhibitIsland = island("ax-exhibit", () => import("../../ax/exhibit"));

/** The home page's agents and install sections, as an island in the same way (home-reference.tsx). */
export const HomeReferenceIsland = island("reference", () => import("../home-reference"));

/** The home page's flywheel, benchmark and evidence strip, as an island in the same way (home-sections.tsx). */
export const StoryIsland = island("story", () => import("../home-sections"));

/** The home page's interactive porthole stage: SSR renders it whole, and its chunk loads once it nears the viewport (#6648). */
export const StageIsland = island("stage", () => import("../stage/stage").then((module) => ({ default: module.HomeStage })));

/** The home page's themes section, as an island in the same way (repaint.tsx): its Checklist and Dialog load as it nears the screen. */
export const RepaintIsland = island("themes", () => import("../repaint").then((module) => ({ default: module.Repaint })));

/** The Ouro UI for Apple pages (apple/): each page's body is an island, so its clips, twins and X-ray load only on it. */
export const AppleHomeIsland = island("apple-home", () => import("../../apple/home"));
export const AppleHxIsland = island("apple-hx", () => import("../../apple/hx"));
export const AppleFeelIsland = island("apple-feel", () => import("../../apple/feel"));
export const AppleAxIsland = island("apple-ax", () => import("../../apple/ax"));
export const AppleReinsIsland = island("apple-reins", () => import("../../apple/reins"));
/** The adoption ledger (adoption/): its data and page load only on /adoption/. */
export const AdoptionIsland = island("adoption", () => import("../../adoption/adoption"));
/** Ouro Current (current/): its list and page load only on /current/. */
export const CurrentIsland = island("current", () => import("../../current/current"));
/** The part pages (parts/): each loads only on its own page. */
export const ActionsIsland = island("actions", () => import("../../parts/actions"));
export const ComposedUiIsland = island("composed-ui", () => import("../../parts/composed-ui"));
export const XrayIsland = island("xray", () => import("../../parts/xray"));
export const HackamoreIsland = island("hackamore", () => import("../../parts/hackamore"));
export const AppleStartIsland = island("apple-start", () => import("../../apple/start"));
/** Proof (proof/): the benchmark, the Errand's transcripts and the rest load only on /proof/. */
export const ProofIsland = island("proof", () => import("../../proof/proof"));
// The platform pages beside Apple's: Ouro HX on every platform, and Windows' and Android's own.
export const HxIsland = island("hx", () => import("../../hx/hx"));
export const WindowsHomeIsland = island("windows-home", () => import("../../platforms/windows"));
export const WindowsHxIsland = island("windows-hx", () => import("../../platforms/windows-hx"));
export const WindowsAxIsland = island("windows-ax", () => import("../../platforms/windows-ax"));
export const WindowsStartIsland = island("windows-start", () => import("../../platforms/windows-start"));
export const AndroidHomeIsland = island("android-home", () => import("../../platforms/android"));
export const AndroidHxIsland = island("android-hx", () => import("../../platforms/android-hx"));
export const AndroidAxIsland = island("android-ax", () => import("../../platforms/android-ax"));
export const AndroidStartIsland = island("android-start", () => import("../../platforms/android-start"));
