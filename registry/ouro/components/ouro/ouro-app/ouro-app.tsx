"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type JSX, type ReactNode } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Empty } from "@/registry/ouro/components/ouro/empty/empty";
import { AppBack } from "@/registry/ouro/lib/ouro/app-host-back";
import { deviceChanges, deviceNow } from "@/registry/ouro/lib/ouro/app-host-device";
import { OuroScreen, type OuroScreenActions, type OuroScreenPartProps } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, screenEventProblems, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { announce } from "@/registry/ouro/lib/ouro/announce";
import { brainInPage, type Brain } from "@/registry/ouro/lib/ouro/app-host-brain";
import type { JobHandler } from "@/registry/ouro/lib/ouro/app-host-browser";
import {
  APP_HOST_VERSION, FRONT_JOBS, JOB_ERRORS_BY_KIND, STORE_JOBS, messageProblems, replyProblems, replyTreeProblems, stringifyAppHostJson,
} from "@/registry/ouro/lib/ouro/app-host-core";
import type { AppHostProtocol } from "@/registry/ouro/lib/ouro/app-host-model";
import { BrowserAppHost } from "@/registry/ouro/lib/ouro/app-host-runtime";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { reachable, tabbable } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

/** The words on OuroApp's own pages, for apps in other languages. */
export interface OuroAppLabels {
  /** @default "Open in another tab" */
  inUseTitle?: string | undefined;
  /** @default "You can carry on here instead. The other tab saves its work and stops." */
  inUse?: string | undefined;
  /** Said instead when this tab was opened with a link, which the other tab gets. @default "The link you opened went to the other tab. You can carry on here instead." */
  inUseWithLink?: string | undefined;
  /** @default "Carry on here" */
  carryOn?: string | undefined;
  /** What screen readers hear while the other tab saves. @default "Waiting for the other tab" */
  carryingOn?: string | undefined;
  /** @default "This page is out of date" */
  outdatedTitle?: string | undefined;
  /** @default "Reload it to get the version that works." */
  outdated?: string | undefined;
  /** @default "Something went wrong" */
  stoppedTitle?: string | undefined;
  /** @default "Reload the page to start again." */
  stopped?: string | undefined;
  /** @default "Reload" */
  reload?: string | undefined;
}

/** Why an app's own screen isn't showing, for a page of the app's own. */
export interface OuroAppFallback {
  /**
   * `store-in-use`: the app is open in another tab. `version`: the page and the shared code speak different versions.
   * `brain-stopped`: the shared code or its storage failed. `bad-starts`: it failed twice as it started.
   */
  reason: "store-in-use" | "version" | "brain-stopped" | "bad-starts";
  /** Whether this tab was opened with a link that the other tab gets. */
  hasLink: boolean;
  /** Carries on in this tab. Only for `store-in-use`; call it only when a person asks for it. */
  carryOn?: (() => void) | undefined;
  /** Whether this tab is waiting for the other one to let go. */
  carryingOn: boolean;
}

/** The props of OuroApp, apart from where its shared code runs. */
export interface OuroAppOwnProps {
  /** Names the app's storage in this browser. It has to differ from any other app's on the same site, and to stay the same for good. */
  name: string;
  /** The app's version. An errand that stopped the app twice waits for another one. */
  appVersion: string;
  /** What the app's own screen parts take, as for core's `screenCatalog`. Read once, when the app opens. */
  parts?: Parameters<typeof screenCatalog>[0];
  /**
   * A React component for each `App.` part.
   *
   * @claim "A React component for each `App.` part." registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen > draws an app part with children and checks its events)
   */
  components?: Readonly<Record<string, ComponentType<OuroScreenPartProps>>> | undefined;
  /** What the app was opened for, such as a notification's address. Another one later is given to the app as it runs. */
  link?: string | null | undefined;
  /** Does the app's `action` jobs, by the action's name. */
  actions?: Record<string, JobHandler> | undefined;
  /**
   * Does the app's own kinds of job, each named `App.` and something.
   *
   * @claim "each named `App.` and something" registry/ouro/lib/ouro/app-host-model.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-model.test.ts::app host model boundaries > can't do a job outside the app's own names, even one the page says it can do)
   */
  appJobs?: Record<`App.${string}`, JobHandler> | undefined;
  /** How many milliseconds a kind of job may take, for a kind that needs another limit than the one it has. Read once, when the app opens. */
  timeLimits?: Record<string, number> | undefined;
  /** Shown until the app gives its first screen, and in a page's HTML from the server. */
  opening?: ReactNode;
  /** A page of the app's own in place of OuroApp's, when the app can't show a screen. */
  fallback?: ((fallback: OuroAppFallback) => ReactNode) | undefined;
  /** The words, for another language. */
  labels?: OuroAppLabels | undefined;
  /**
   * Receives what went wrong, in words, for the app's error reports. Without it, each goes to the page's `error` event.
   *
   * @claim "Without it, each goes to the page's `error` event." registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx::OuroApp > gives a problem to the page's error event when the app takes no reports)
   */
  onReport?: ((problem: string) => void) | undefined;
  /** Layout only. Appearance classes warn in development. */
  className?: string | undefined;
}

/** Props for {@link OuroApp}. Its shared code runs in a Worker, or in the page, and not both. */
export type OuroAppProps = OuroAppOwnProps & (
  | {
      /** Makes the Worker that runs the shared code, with `serveBrain` in its file. It's called again after one stops. */
      worker: () => Worker;
      brain?: never;
    }
  | {
      /** The shared code as a function in the page. It shares the page's thread, so use `worker` for an app that people use. */
      brain: Brain;
      worker?: never;
    }
);

const protocol = {
  version: APP_HOST_VERSION, storeJobs: STORE_JOBS, frontJobs: FRONT_JOBS, jobKinds: Object.keys(JOB_ERRORS_BY_KIND), makeCatalog: screenCatalog,
  checkMessage: messageProblems, checkReplyPart: replyProblems, checkReplyTree: replyTreeProblems, checkEvent: screenEventProblems,
  stringifyJson: stringifyAppHostJson,
} satisfies Record<keyof AppHostProtocol, unknown> as unknown as AppHostProtocol;

const words = {
  inUseTitle: "Open in another tab",
  inUse: "You can carry on here instead. The other tab saves its work and stops.",
  inUseWithLink: "The link you opened went to the other tab. You can carry on here instead.",
  carryOn: "Carry on here",
  carryingOn: "Waiting for the other tab",
  outdatedTitle: "This page is out of date",
  outdated: "Reload it to get the version that works.",
  stoppedTitle: "Something went wrong",
  stopped: "Reload the page to start again.",
  reload: "Reload",
} satisfies Record<keyof OuroAppLabels, string>;

const inWords = (labels: OuroAppLabels | undefined, word: keyof OuroAppLabels): string => labels?.[word] ?? words[word];

type Refused = { id: string; event: string };
type Listeners = Set<(refused: Refused) => void>;
const RefusedEvents = createContext<Listeners | null>(null);

/**
 * Tells a part of `OuroApp` that an event it sent was refused, so the app never acted on it: the screen had changed, or
 * the app stopped. A part that empties its field as it sends puts the words back here.
 *
 * Use a job's own failure in the shared code instead for work that began and failed.
 *
 * @claim "an event it sent was refused" registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx::OuroApp keeps focus where a person is > tells a part that what it sent was refused)
 * @group App setup
 * @example
 * useRefusedEvent(node.id, () => setText(sent.current));
 */
export function useRefusedEvent(id: string, onRefused: (event: string) => void): void {
  const listeners = useContext(RefusedEvents);
  const latest = useRef(onRefused);
  useLayoutEffect(() => { latest.current = onRefused; });
  useEffect(() => {
    const hear = (refused: Refused) => { if (refused.id === id) latest.current(refused.event); };
    listeners?.add(hear);
    return () => { listeners?.delete(hear); };
  }, [id, listeners]);
}

/**
 * When each app's last host has let go of its storage, so the next one doesn't find the app open in its own tab.
 *
 * @claim "When each app's last host has let go of its storage" registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx::OuroApp > saves as it closes, and opens again in the same page with what it saved)
 */
const lettingGo = new Map<string, Promise<void>>();

/**
 * The same handlers, each looked up when it's called, so a handler sees the app's newest props.
 *
 * @claim "each looked up when it's called" registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx::OuroApp > does the app's jobs with the handlers it has now)
 */
function newest<T extends Record<string, JobHandler>>(read: () => T | undefined): T | undefined {
  const now = read();
  return now && Object.fromEntries(Object.entries(now).map(([name, first]) => [name, (...given: Parameters<JobHandler>) => (read()?.[name] ?? first)(...given)])) as T;
}

interface View {
  tree: ComposedNode | null;
  page: OuroAppFallback["reason"] | null;
  /** Whether the link this tab was opened with went to another tab. */
  hasLink: boolean;
  carryingOn: boolean;
}

/**
 * Preview: runs an app whose screens and rules are written once and shared between platforms. It tells that shared code what happened,
 * draws the screen it gives back with `OuroScreen`, and does the work it asks for: files, settings, keys, requests and the app's own jobs.
 * It keeps the app's storage in this browser, and one tab at a time writes to it.
 *
 * The Worker's file calls `serveBrain` from `@/lib/ouro/app-host-brain` with the shared code, once. A job of the app's own in `actions` or `appJobs`
 * throws `new JobFailure("offline")`, from `@/lib/ouro/app-host-browser`, to choose the reason the shared code hears.
 *
 * A notification arrives in a service worker, and OuroApp runs in a page. Open the page with its address as `link`.
 * A link opened in a second tab goes to the tab that has the app, as an `errand` message with the value `{ link }`.
 *
 * A page has one history, so only one OuroApp in a page can ask for the back button.
 *
 * Use `OuroScreen` instead for an app that holds its own state and only draws a shared screen.
 *
 * @group App setup
 * @see https://ui.ouroboros.bot/docs/ouro-app
 *
 * @example
 * <OuroApp name="groceries" appVersion="1.4.0" worker={() => new Worker(new URL("./groceries.worker.ts", import.meta.url), { type: "module" })} />
 */
export function OuroApp(props: OuroAppProps): JSX.Element {
  useAppearanceClassNameCheck("OuroApp", props.className, process.env.NODE_ENV !== "production" ? '<OuroApp className="max-w-md" />' : /* istanbul ignore next @preserve -- production only */ "");
  useDevWarnings("OuroApp", process.env.NODE_ENV !== "production"
    ? () => [
        !props.name && ["name is required; it names the app's storage", '<OuroApp name="groceries">'],
        !props.brain === !props.worker && ["give it a worker or a brain, one of them", "<OuroApp worker={() => new Worker(…)}>"],
      ]
    : /* istanbul ignore next @preserve -- production only */ undefined);
  // Another name is another app, with nothing of the first.
  return <RunningApp key={props.name} {...props} />;
}

function RunningApp(props: OuroAppProps): JSX.Element {
  const { name, components, link, opening, fallback, labels, className } = props;
  const [parts] = useState(() => props.parts);
  const [catalog] = useState(() => screenCatalog(parts));
  const [view, setView] = useState<View>({ tree: null, page: null, hasLink: false, carryingOn: false });
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const [refused] = useState<Listeners>(() => new Set());
  const reducedMotion = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<BrowserAppHost>(null);
  const latest = useRef({ props, reducedMotion, tree: view.tree });
  useLayoutEffect(() => { latest.current = { props, reducedMotion, tree: view.tree }; });
  /** The link the app has been given, so it isn't given twice. */
  const given = useRef<string | null>(null);
  const compareDevice = useRef(() => {});
  /** The screen's, also after it has gone: its last words can still be on their way then. */
  const screen = useRef<OuroScreenActions>(null);
  const [keepActions] = useState(() => (actions: OuroScreenActions | null) => { if (actions) screen.current = actions; });
  /** Tells the host something once it has every word typed before it. */
  const afterTyped = (tell: (app: BrowserAppHost) => void) => {
    const now = () => { if (host.current) tell(host.current); };
    if (screen.current) void screen.current.sendTyped().then(now);
    else now();
  };

  const report = (problem: string) => {
    const { onReport } = latest.current.props;
    if (onReport) onReport(problem);
    else reportError(new Error(`OuroApp: ${problem}`));
  };
  const refuse = (event: Refused) => { [...refused].forEach((hear) => hear(event)); };

  useEffect(() => {
    let over = false;
    let openedWithLink = false;
    const back = new AppBack(name, () => { afterTyped((app) => { app.back(); }); });
    const present = (effect: { type: string; [key: string]: unknown }) => {
      if (effect.type === "report") return report(effect.reason as string);
      // The app is saving, out of sight.
      if (over) return;
      switch (effect.type) {
        case "draw":
          setView({ tree: effect.tree as ComposedNode, page: null, hasLink: false, carryingOn: false });
          return queueMicrotask(() => back.settle());
        case "fallback":
          setView((now) => ({ ...now, page: effect.reason as OuroAppFallback["reason"], hasLink: openedWithLink && now.tree === null, carryingOn: false }));
          return queueMicrotask(() => back.settle());
        case "focus": return setFocus({ id: effect.id as string });
        case "say": return void announce(effect.words as string);
        case "refuse-event": return refuse(effect as unknown as Refused);
        case "back-goes-to": return back.give(effect.to === "brain");
        case "platform-back": return back.leave();
      }
    };

    let inFront = !document.hidden;
    const life = (toFront: boolean) => {
      if (toFront === inFront) return;
      inFront = toFront;
      afterTyped((app) => { app.life(toFront ? "foreground" : "background"); });
    };
    let device = deviceNow(latest.current.reducedMotion);
    compareDevice.current = () => {
      const before = device;
      device = deviceNow(latest.current.reducedMotion);
      for (const change of deviceChanges(before, device)) host.current?.device(change);
    };
    const look = () => compareDevice.current();
    const shown = () => {
      life(!document.hidden);
      if (!document.hidden) look();
    };
    // The browser can stop the page's scripts after this, and run them again if a person comes back to it.
    const hidden = () => {
      const wasInFront = inFront;
      inFront = false;
      // Together, so the words go once.
      afterTyped((app) => {
        if (wasInFront) app.life("background");
        app.timeUp();
      });
    };

    const open = async () => {
      await lettingGo.get(name);
      if (over) return;
      const now = latest.current.props;
      given.current = now.link || null;
      openedWithLink = given.current !== null;
      try {
        host.current = new BrowserAppHost({
          name, appVersion: now.appVersion, protocol, parts,
          brain: () => {
            const { worker, brain } = latest.current.props;
            return worker ? worker() : brainInPage(brain!);
          },
          // The host asks at times when no brain is given the answer, so a change is still looked for.
          device: () => {
            queueMicrotask(look);
            return deviceNow(latest.current.reducedMotion);
          },
          actions: newest(() => latest.current.props.actions),
          appJobs: newest(() => latest.current.props.appJobs),
          timeLimits: now.timeLimits,
          present,
        });
      } catch (error) {
        present({ type: "report", reason: String(error) });
        return present({ type: "fallback", reason: "brain-stopped" });
      }
      inFront = !document.hidden;
      await host.current.open({ link: given.current, inBack: !inFront });
    };
    void open();

    document.addEventListener("visibilitychange", shown);
    addEventListener("pageshow", shown);
    addEventListener("pagehide", hidden);
    for (const type of ["online", "offline", "languagechange", "focus"]) addEventListener(type, look);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", shown);
      removeEventListener("pageshow", shown);
      removeEventListener("pagehide", hidden);
      for (const type of ["online", "offline", "languagechange", "focus"]) removeEventListener(type, look);
      back.end();
      const ending = host.current;
      if (!ending) return;
      const gone = ending.letGo.then(() => { if (lettingGo.get(name) === gone) lettingGo.delete(name); });
      lettingGo.set(name, gone);
      afterTyped(() => {
        host.current = null;
        void ending.close();
      });
    };
    // The rest is read when it's needed, through `latest`, so a new prop doesn't start the app again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  useEffect(() => { compareDevice.current(); }, [reducedMotion]);
  useEffect(() => {
    if (!link || !host.current || link === given.current) return;
    given.current = link;
    afterTyped((app) => { app.device({ change: "link", value: link }); });
  }, [link]);

  const { tree, page, hasLink, carryingOn } = view;
  const shownBefore = useRef(page);
  /** Where focus was in the app. A blur as React takes something out of the page doesn't reach it, so it holds then. */
  const held = useRef<HTMLElement | null>(null);
  const leftAt = useRef<HTMLElement | null>(null);
  const title = inWords(labels, page === "store-in-use" ? "inUseTitle" : page === "version" ? "outdatedTitle" : "stoppedTitle");
  useLayoutEffect(() => {
    const before = shownBefore.current;
    shownBefore.current = page;
    if (before === page) return;
    if (page) {
      if (!held.current) return void announce(title);
      leftAt.current ??= held.current;
      focusOn(root.current!.querySelector<HTMLElement>("[data-ouro-app-page]")!);
    } else if (held.current) {
      const back = leftAt.current;
      leftAt.current = null;
      focusOn(back?.isConnected && reachable(back) ? back : root.current!.querySelector<HTMLElement>('[data-ouro="ouro-screen"]')!);
    }
  }, [page, title]);
  // After the one above, so what the app asks for is where focus ends.
  useLayoutEffect(() => {
    if (!focus) return;
    const id = CSS.escape(focus.id);
    const at = root.current!.querySelector<HTMLElement>(`[data-ouro-screen-id="${id}"]`);
    if (!at) {
      // An open ring is drawn outside the app. One that has just opened focuses its first reaction a moment later, which comes first.
      let frame = 0;
      const look = (left: number) => {
        const reaction = document.querySelector<HTMLElement>(`[data-slot="reaction-ring-popup"]:focus-within [data-reaction-id="${id}"]`);
        if (reaction) focusOn([...reaction.querySelectorAll<HTMLElement>(tabbable)].find(reachable) ?? reaction);
        else if (left) frame = requestAnimationFrame(() => look(left - 1));
      };
      look(60);
      return () => cancelAnimationFrame(frame);
    }
    focusOn(at.matches(holders) ? [...at.querySelectorAll<HTMLElement>(tabbable)].find(reachable) ?? at.querySelector<HTMLElement>('[data-slot="ouro-screen-part"] > *') : at.querySelector<HTMLElement>(':scope > [data-slot="item-body"] [data-slot="item-select"], :scope > [data-slot="ouro-screen-page-top"] h1, :scope > main') ?? at);
  }, [focus]);

  const carryOn = () => {
    setView((now) => ({ ...now, carryingOn: true }));
    host.current?.carryOn();
  };

  return (
    <div
      ref={root}
      data-ouro="ouro-app"
      data-slot="ouro-app"
      aria-busy={!tree && !page ? true : undefined}
      className={cn("min-w-0", className)}
      onFocus={(event) => { held.current = event.target as HTMLElement; }}
      onBlur={() => { held.current = null; }}
    >
      {!tree && !page && opening}
      {/* It stays while another tab has the app, so what a person typed is there when they carry on. */}
      {tree && (!page || page === "store-in-use") && <div data-slot="ouro-app-screen" hidden={page !== null}>
        <RefusedEvents value={refused}>
          <OuroScreen
            catalog={catalog}
            tree={tree}
            components={components}
            actionsRef={keepActions}
            onEvent={(event) => {
              const drawn = latest.current.tree!;
              host.current?.event(event, drawn);
              return drawn;
            }}
            onRefused={refuse}
            onProblems={(problems) => { report(problems.map(({ path, message }) => `${path}: ${message}`).join("\n")); }}
            onError={(error) => { report(String(error)); }}
          />
        </RefusedEvents>
      </div>}
      {page && <AppPage title={title} reason={page} hasLink={hasLink} carryingOn={carryingOn} onCarryOn={carryOn} labels={labels} fallback={fallback} />}
    </div>
  );
}

function AppPage({ title, reason, hasLink, carryingOn, onCarryOn, labels, fallback }: Pick<OuroAppFallback, "reason" | "hasLink" | "carryingOn"> & Pick<OuroAppOwnProps, "labels" | "fallback"> & { title: string; onCarryOn: () => void }): JSX.Element {
  const inUse = reason === "store-in-use";
  return (
    <div data-ouro-app-page={reason} data-slot="ouro-app-page" role="group" aria-label={title} tabIndex={-1} className="outline-none">
      {fallback ? fallback({ reason, hasLink, carryingOn, carryOn: inUse ? onCarryOn : undefined }) : (
        <Empty
          variant="plain"
          headingLevel={2}
          title={title}
          description={inWords(labels, inUse ? hasLink ? "inUseWithLink" : "inUse" : reason === "version" ? "outdated" : "stopped")}
          action={inUse
            ? <Button data-ouro-control="ouro-app" data-ouro-part="carry-on" loading={carryingOn} loadingLabel={inWords(labels, "carryingOn")} onClick={onCarryOn}>{inWords(labels, "carryOn")}</Button>
            : <Button data-ouro-control="ouro-app" data-ouro-part="reload" onClick={() => { location.reload(); }}>{inWords(labels, "reload")}</Button>}
        />
      )}
    </div>
  );
}

/** What goes around a control, so focus goes to the control in it. */
const holders = '[data-ouro-screen-slot], [data-slot="ouro-screen-otp-field"], [data-slot="ouro-screen-reaction"]';

/** Focuses what can take focus as it is, and anything else, such as a heading, for this one time. */
function focusOn(element: HTMLElement | null): void {
  if (!element) return;
  if (!element.matches(tabbable) && !element.hasAttribute("tabindex")) element.tabIndex = -1;
  element.focus();
}
