import { startTransition, useEffect, useRef, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands, server } from "vitest/browser";
import { checkStory, stopStoryCheck } from "./check-story.ts";
import { sweepStoryCheck } from "./check-sweep.ts";
import { parkPointer, storyScanTimeout } from "./story-axe.ts";
import { cleanupStories } from "./stories.tsx";

beforeEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});
afterEach(async () => {
  await stopStoryCheck();
  await cleanupStories();
  await parkPointer();
});

it("checks a row already hovered when scrolling brings it under the pointer", async () => {
  const found = await checkStory(() => (
    <>
      <style>{"#scrolled-time { visibility: hidden } #scrolled-row:hover #scrolled-time { visibility: visible }"}</style>
      <div style={{ width: 120, height: 40, overflow: "auto" }}>
        <div id="first-scroll-row" style={{ height: 40 }}>First</div>
        <div id="scrolled-row" style={{ height: 40 }}>
          <span id="scrolled-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
        </div>
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#scrolled-row/), element: expect.stringMatching(/scrolled-time/) }),
  ]));
}, storyScanTimeout);

it("checks hover and focus reveals across separate state partitions", async () => {
  const Story = () => (
    <>
      <style>{`
        #partition-hover-time, #partition-focus-time { display:block; visibility:hidden; width:32px; white-space:nowrap; font:12px monospace }
        #partition-row:hover #partition-hover-time, #partition-control:focus-visible + #partition-focus-time { visibility:visible }
      `}</style>
      <div id="partition-row" style={{ height: 40 }}>
        <span id="partition-hover-time">10:45 am</span>
      </div>
      <button id="partition-control">Action</button>
      <span id="partition-focus-time">10:45 am</span>
    </>
  );
  const scans: Awaited<ReturnType<typeof checkStory>>[] = [];
  for (let index = 0; index < 3; index++) {
    scans.push(await checkStory(Story, "centered", undefined, "states", { index, count: 3 }));
    await cleanupStories();
    await parkPointer();
  }
  const matching = (id: string) => scans.filter((scan) => scan.some((issue) => issue.rule === "clearance" && issue.element.includes(id)));
  expect(matching("partition-hover-time")).toHaveLength(1);
  expect(matching("partition-focus-time")).toHaveLength(1);
}, storyScanTimeout);

it("checks story paint committed after hover opening and closing delays", async () => {
  const reveal = (button: HTMLButtonElement, entering: boolean) => {
    window.setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!button.isConnected || button.matches(":hover") !== entering) return;
      const id = entering ? "story-delayed-hover" : "story-delayed-exit";
      if (button.querySelector(`#${id}`)) return;
      button.insertAdjacentHTML("beforeend", `<span id="${id}" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>`);
    })), 50);
  };
  const found = await checkStory(() => (
    <button id="story-delayed-menu" onMouseEnter={(event) => reveal(event.currentTarget, true)} onMouseLeave={(event) => reveal(event.currentTarget, false)}>
      Menu
    </button>
  ), "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of button#story-delayed-menu/), element: expect.stringMatching(/story-delayed-hover/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^after hover of button#story-delayed-menu/), element: expect.stringMatching(/story-delayed-exit/) }),
  ]));
}, storyScanTimeout);

it("checks story previews revealed after hover and focus delays", async () => {
  let hoverTimer: number;
  let focusTimer: number;
  const reveal = (button: HTMLButtonElement, id: string) => {
    if (!button.querySelector("span")) button.insertAdjacentHTML("beforeend", `<span id="${id}" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>`);
  };
  const found = await checkStory(() => (
    <>
      <button
        id="story-preview-hover"
        onMouseEnter={(event) => {
          const button = event.currentTarget;
          hoverTimer = window.setTimeout(() => reveal(button, "story-preview-hover-time"), 600);
        }}
        onMouseLeave={(event) => { clearTimeout(hoverTimer); event.currentTarget.querySelector("span")?.remove(); }}
      >Hover preview</button>
      <button
        id="story-preview-focus"
        onFocus={(event) => {
          const button = event.currentTarget;
          focusTimer = window.setTimeout(() => reveal(button, "story-preview-focus-time"), 600);
        }}
        onBlur={(event) => { clearTimeout(focusTimer); event.currentTarget.querySelector("span")?.remove(); }}
      >Focus preview</button>
    </>
  ), "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of button#story-preview-hover/), element: expect.stringMatching(/story-preview-hover-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#story-preview-focus/), element: expect.stringMatching(/story-preview-focus-time/) }),
  ]));
}, storyScanTimeout);

it("checks a focus preview scheduled with a timer saved before the state walk", async () => {
  const schedule = window.setTimeout.bind(window);
  let timer: number | undefined;
  const found = await checkStory(() => (
    <button
      id="saved-timer-preview"
      onFocus={(event) => {
        const button = event.currentTarget;
        timer = schedule(() => {
          button.insertAdjacentHTML("beforeend", '<span id="saved-timer-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
        }, 600);
      }}
      onBlur={(event) => {
        window.clearTimeout(timer);
        event.currentTarget.querySelector("span")?.remove();
      }}
    >Preview</button>
  ), "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#saved-timer-preview/), element: expect.stringMatching(/saved-timer-time/) }),
  ]));
}, storyScanTimeout);

it("checks a hover preview scheduled with a timer saved before the state walk", async () => {
  const schedule = window.setTimeout.bind(window);
  let timer: number | undefined;
  const found = await checkStory(() => (
    <button
      id="saved-timer-hover"
      onMouseEnter={(event) => {
        const button = event.currentTarget;
        timer = schedule(() => {
          button.insertAdjacentHTML("beforeend", '<span id="saved-hover-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
        }, 600);
      }}
      onMouseLeave={(event) => {
        window.clearTimeout(timer);
        event.currentTarget.querySelector("span")?.remove();
      }}
    >Preview</button>
  ), "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of button#saved-timer-hover/), element: expect.stringMatching(/saved-hover-time/) }),
  ]));
}, storyScanTimeout);

it("checks a preview scheduled by a saved timer inside another saved timer", async () => {
  const schedule = window.setTimeout.bind(window);
  const timers: number[] = [];
  const found = await checkStory(() => (
    <button
      id="saved-nested-preview"
      onFocus={(event) => {
        const button = event.currentTarget;
        timers.push(schedule(() => {
          timers.push(schedule(() => {
            button.insertAdjacentHTML("beforeend", '<span id="saved-nested-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
          }, 300));
        }, 300));
      }}
      onBlur={(event) => {
        timers.forEach((timer) => window.clearTimeout(timer));
        event.currentTarget.querySelector("span")?.remove();
      }}
    >Preview</button>
  ), "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#saved-nested-preview/), element: expect.stringMatching(/saved-nested-time/) }),
  ]));
}, storyScanTimeout);

it("checks a preview whose interaction schedules its delay in a React effect", async () => {
  function Story() {
    const [active, setActive] = useState(false);
    const [shown, setShown] = useState(false);
    useEffect(() => {
      if (!active) {
        setShown(false);
        return;
      }
      const timer = window.setTimeout(() => setShown(true), 600);
      return () => window.clearTimeout(timer);
    }, [active]);
    return (
      <>
        <button id="effect-preview" onFocus={() => setActive(true)} onBlur={() => setActive(false)}>Preview</button>
        {shown && <span id="effect-preview-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
      </>
    );
  }
  const found = await checkStory(Story, "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#effect-preview/), element: expect.stringMatching(/effect-preview-time/) }),
  ]));
}, storyScanTimeout);

it("stops a story walk while an interaction timer is pending", async () => {
  let timer: number | undefined;
  let entered!: () => void;
  const focused = new Promise<void>((resolve) => { entered = resolve; });
  const Story = () => (
    <button
      id="pending-preview"
      onFocus={() => {
        timer = window.setTimeout(() => {}, 30_000);
        entered();
      }}
      onBlur={() => window.clearTimeout(timer)}
    >Preview</button>
  );
  const work = checkStory(Story, "centered", undefined, "states", undefined, false);
  const result = work.then(() => null, (error: unknown) => error);
  try {
    await focused;
    await stopStoryCheck();
    expect(String(await result)).toMatch(/abort/i);
  } finally {
    window.clearTimeout(timer);
  }
}, storyScanTimeout);

it("checks paint loaded by focusing a story control before leaving that state", async () => {
  await commands.delayStoryStateResponse();
  function Story() {
    const [loaded, setLoaded] = useState(false);
    const [focused, setFocused] = useState(false);
    const started = useRef(false);
    return (
      <>
        <button
          id="loaded-story-control"
          onFocus={() => {
            setFocused(true);
            if (!started.current) {
              started.current = true;
              void fetch("/__ouro-check-story-state")
                .then((response) => {
                  if (!response.ok) throw new Error(`Story state request failed: ${response.status}`);
                  return response.text();
                })
                .then(() => setLoaded(true));
            }
          }}
          onBlur={() => setFocused(false)}
        >Load</button>
        {loaded && focused && (
          <span id="loaded-story-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
        )}
      </>
    );
  }
  const found = await checkStory(Story, "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#loaded-story-control/), element: expect.stringMatching(/loaded-story-time/) }),
  ]));
}, storyScanTimeout);

it("checks a focus preview delayed after its request completes", async () => {
  await commands.delayStoryStateResponse();
  function Story() {
    const [loaded, setLoaded] = useState(false);
    const [focused, setFocused] = useState(false);
    const started = useRef(false);
    const timer = useRef<number | undefined>(undefined);
    return (
      <>
        <button
          id="request-preview-control"
          onFocus={() => {
            setFocused(true);
            if (!started.current) {
              started.current = true;
              void fetch("/__ouro-check-story-state")
                .then((response) => {
                  if (!response.ok) throw new Error(`Story state request failed: ${response.status}`);
                  return response.text();
                })
                .then(() => { timer.current = window.setTimeout(() => setLoaded(true), 600); });
            }
          }}
          onBlur={() => { setFocused(false); window.clearTimeout(timer.current); }}
        >Preview</button>
        {loaded && focused && (
          <span id="request-preview-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
        )}
      </>
    );
  }
  const found = await checkStory(Story, "centered", undefined, "states", undefined, false);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#request-preview-control/), element: expect.stringMatching(/request-preview-time/) }),
  ]));
}, storyScanTimeout);

it("checks a state that shares a request started by the rest-state focus check", async () => {
  await commands.delayStoryStateResponse("after-remount");
  let request: Promise<string> | undefined;
  let mounts = 0;
  function Story() {
    const [loaded, setLoaded] = useState(false);
    const [focused, setFocused] = useState(false);
    useEffect(() => {
      if (++mounts >= 2) document.documentElement.setAttribute("data-story-state-remounted", "");
    }, []);
    return (
      <>
        <button
          id="shared-request-control"
          onFocus={() => {
            setFocused(true);
            request ??= fetch("/__ouro-check-story-state").then((response) => {
              if (!response.ok) throw new Error(`Story state request failed: ${response.status}`);
              return response.text();
            });
            void request.then(() => setLoaded(true));
          }}
          onBlur={() => setFocused(false)}
        >Load</button>
        {loaded && focused && (
          <span id="shared-request-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
        )}
      </>
    );
  }
  try {
    const found = await checkStory(Story);
    expect(found).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#shared-request-control/), element: expect.stringMatching(/shared-request-time/) }),
    ]));
  } finally {
    document.documentElement.removeAttribute("data-story-state-remounted");
  }
}, storyScanTimeout);

it("checks rest paint loaded by the story's initial request", async () => {
  await commands.delayStoryStateResponse();
  function Story() {
    const [loaded, setLoaded] = useState(false);
    useEffect(() => {
      let mounted = true;
      void fetch("/__ouro-check-story-state")
        .then((response) => {
          if (!response.ok) throw new Error(`Story state request failed: ${response.status}`);
          return response.text();
        })
        .then(() => { if (mounted) setLoaded(true); });
      return () => { mounted = false; };
    }, []);
    return loaded
      ? <span id="initial-story-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
      : <div>Loading</div>;
  }
  const found = await checkStory(Story, "centered", undefined, "rest");
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/initial-story-time/) }),
  ]));
}, storyScanTimeout);

it("stops a story check while its initial request is still in flight", async () => {
  await commands.delayStoryStateResponse("held");
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  function Story() {
    useEffect(() => {
      void fetch("/__ouro-check-story-state").then((response) => {
        if (!response.ok) throw new Error(`Story state request failed: ${response.status}`);
        finish();
      });
    }, []);
    return <p>Loading</p>;
  }
  const work = checkStory(Story, "centered", undefined, "rest");
  const result = work.then(() => null, (error: unknown) => error);
  try {
    await vi.waitFor(() => {
      expect(document.documentElement.hasAttribute("data-story-request-started")).toBe(true);
    }, { timeout: 10_000 });
    await stopStoryCheck();
    expect(String(await result)).toMatch(/abort/i);
  } finally {
    document.documentElement.setAttribute("data-story-request-release", "");
    await finished;
    document.documentElement.removeAttribute("data-story-request-started");
    document.documentElement.removeAttribute("data-story-request-release");
  }
}, storyScanTimeout);

it("checks dynamically revealed controls across separate state partitions", async () => {
  function Story() {
    const [revealed, setRevealed] = useState(false);
    const [focused, setFocused] = useState<number | null>(null);
    return (
      <>
        <button id="partition-reveal" onFocus={() => setRevealed(true)}>Reveal</button>
        {revealed && Array.from({ length: 5 }, (_, index) => (
          <button key={index} onFocus={() => setFocused(index)} onBlur={() => setFocused(null)}>
            {focused === index ? <span id={`partition-revealed-time-${index}`} style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : `Later ${index}`}
          </button>
        ))}
      </>
    );
  }
  const scans: Awaited<ReturnType<typeof checkStory>>[] = [];
  for (let index = 0; index < 3; index++) {
    scans.push(await checkStory(Story, "centered", undefined, "states", { index, count: 3 }));
    await cleanupStories();
    await parkPointer();
  }
  for (let index = 0; index < 5; index++) {
    const id = `partition-revealed-time-${index}`;
    expect(scans.filter((scan) => scan.some((issue) => issue.rule === "clearance" && issue.element.includes(id) && issue.state?.startsWith("focus of button")))).toHaveLength(1);
  }
}, storyScanTimeout);

it("shares focus checks under painted rows across grouped partitions", async () => {
  const Story = () => (
    <>
      <style>{`
        .painted-partition-row:hover { background: #ddd }
        .painted-partition-time { visibility: hidden; width: 32px; white-space: nowrap; font: 12px monospace }
        .painted-partition-row button:focus-visible + .painted-partition-time { visibility: visible }
      `}</style>
      {Array.from({ length: 2 }, (_, index) => (
        <div id={`painted-partition-row-${index}`} className="painted-partition-row" key={index} style={{ display: "flex", width: 220, height: 40 }}>
          <button>Action {index}</button>
          <span id={`painted-partition-time-${index}`} className="painted-partition-time">10:45 am</span>
        </div>
      ))}
    </>
  );
  const scans: Awaited<ReturnType<typeof checkStory>>[] = [];
  for (let index = 0; index < 4; index++) {
    scans.push(await checkStory(Story, "centered", undefined, "states", { index, count: 4 }));
    await cleanupStories();
    await parkPointer();
  }
  const groups = new Set<number>();
  for (let index = 0; index < 2; index++) {
    const matches = scans.flatMap((scan, part) => scan.some((issue) =>
      issue.rule === "clearance" && issue.element.includes(`painted-partition-time-${index}`) &&
      issue.state?.includes(`while hover of div#painted-partition-row-${index}`),
    ) ? [part] : []);
    expect(matches).toHaveLength(1);
    groups.add(matches[0]! % 2);
  }
  expect(groups.size).toBe(2);
}, storyScanTimeout);

it("visits offscreen rows without repeatedly resetting an unchanged scroll, then restores it", async () => {
  let scroller: HTMLDivElement | null = null;
  const found = await checkStory(() => (
    <>
      <style>{`
        #stable-scroll-row-7:hover #stable-scroll-time { visibility:visible }
        #stable-scroll-time { visibility:hidden; width:32px; white-space:nowrap; font:12px monospace }
      `}</style>
      <div
        ref={(element) => {
          if (!element || scroller === element) return;
          scroller = element;
          vi.spyOn(element, "scrollTo");
        }}
        style={{ width: 180, height: 80, overflow: "auto" }}
      >
        {Array.from({ length: 8 }, (_, index) => (
          <div id={`stable-scroll-row-${index}`} key={index} style={{ display: "flex", height: 40 }}>
            {index === 7 ? <><span id="stable-scroll-time">10:45 am</span><div style={{ width: 80, background: "gray" }} /></> : `Row ${index}`}
          </div>
        ))}
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#stable-scroll-row-7/), element: expect.stringMatching(/stable-scroll-time/) }),
  ]));
  expect(scroller!.scrollTop).toBe(0);
  expect(vi.mocked(scroller!.scrollTo).mock.calls.length).toBeLessThanOrEqual(3);
}, storyScanTimeout);

it("keeps a painted hover's scroll for the next row without losing either reveal", async () => {
  let scroller: HTMLDivElement | null = null;
  const found = await checkStory(() => (
    <>
      <style>{`
        .retained-painted-row:hover { background:#ddd }
        .retained-painted-time { display:block; width:32px; white-space:nowrap; visibility:hidden; font:12px monospace }
        .retained-painted-row:hover .retained-painted-time { visibility:visible }
      `}</style>
      <div
        ref={(element) => {
          if (!element || scroller === element) return;
          scroller = element;
          vi.spyOn(element, "scrollTo");
        }}
        style={{ width: 180, height: 80, overflow: "auto" }}
      >
        {Array.from({ length: 8 }, (_, index) => (
          <div className="retained-painted-row" key={index} style={{ display: "flex", height: 40 }}>
            {index >= 6 ? <><span id={`retained-painted-time-${index}`} className="retained-painted-time">10:45 am</span><div style={{ width: 80, background: "gray" }} /></> : `Row ${index}`}
          </div>
        ))}
      </div>
    </>
  ));
  for (const index of [6, 7]) {
    expect(found).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of /), element: expect.stringMatching(new RegExp(`retained-painted-time-${index}`)) }),
    ]));
  }
  expect(scroller!.scrollTop).toBe(0);
  expect(vi.mocked(scroller!.scrollTo).mock.calls.length).toBeLessThanOrEqual(3);
}, storyScanTimeout);

it("checks paint and controls mounted on pointer leave before retaining a hovered scroll", async () => {
  function Rows() {
    const [left, setLeft] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <>
        <style>{".leave-scroll-row:hover { background:#ddd }"}</style>
        <div style={{ width: 180, height: 80, overflow: "auto" }}>
          {Array.from({ length: 8 }, (_, index) => (
            <div
              className="leave-scroll-row"
              id={`leave-scroll-row-${index}`}
              key={index}
              onMouseLeave={index === 6 ? () => setLeft(true) : undefined}
              style={{ height: 40 }}
            >Row {index}</div>
          ))}
        </div>
        {left && (
          <>
            <span id="leave-scroll-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
            <button id="leave-scroll-added" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="leave-scroll-added-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Added"}
            </button>
          </>
        )}
      </>
    );
  }
  const found = await checkStory(Rows);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^after hover of div#leave-scroll-row-6/), element: expect.stringMatching(/leave-scroll-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#leave-scroll-added.*while after hover of div#leave-scroll-row-6/), element: expect.stringMatching(/leave-scroll-added-time/) }),
  ]));
}, storyScanTimeout);

it("does not recheck an unchanged scrolled page for each later focus", async () => {
  const reads = { first: 0, later: 0 };
  await checkStory(() => (
    <div style={{ width: 220, height: 100, overflow: "auto" }}>
      <div
        ref={(element) => {
          if (!element) return;
          const box = element.getBoundingClientRect.bind(element);
          vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => {
            if (document.activeElement?.id === "retained-first") reads.first++;
            if (document.activeElement?.id === "retained-later") reads.later++;
            return box();
          });
        }}
        style={{ position: "sticky", top: 0, height: 20 }}
      >Header</div>
      <div style={{ height: 260 }} />
      <div style={{ display: "flex", gap: 8 }}>
        <button id="retained-first" style={{ outline: "none" }}>First</button>
        <button id="retained-later" style={{ outline: "none" }}>Later</button>
      </div>
    </div>
  ));
  expect(reads.first).toBeGreaterThan(0);
  expect(reads.later).toBeLessThan(reads.first / 2);
}, storyScanTimeout);

it("checks paint added by a scroll listener before moving to the next row", async () => {
  let scroller: HTMLDivElement | null = null;
  function Rows() {
    const [scrolled, setScrolled] = useState(false);
    return (
      <div
        ref={(element) => { scroller = element; }}
        onScroll={(event) => {
          const moved = event.currentTarget.scrollTop > 0;
          startTransition(() => setScrolled(moved));
        }}
        style={{ width: 180, height: 80, overflow: "auto" }}
      >
        <div style={{ position: "sticky", top: 0, height: 0 }}>
          {scrolled && <span id="scroll-listener-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
        </div>
        {Array.from({ length: 8 }, (_, index) => <div key={index} style={{ height: 40 }}>Row {index}</div>)}
      </div>
    );
  }
  const found = await checkStory(Rows);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of /), element: expect.stringMatching(/scroll-listener-time/) }),
  ]));
  expect(scroller!.scrollTop).toBe(0);
}, storyScanTimeout);

it("checks an offscreen control revealed by a row mounted during a scroll", async () => {
  function Rows() {
    const [scrolled, setScrolled] = useState(false);
    const [revealed, setRevealed] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div style={{ width: 180, height: 100, overflow: "auto" }} onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}>
        <div style={{ position: "relative", height: 300 }}>
          <button id="virtual-initial" style={{ position: "absolute", top: 120, left: 0 }}>First</button>
          {scrolled && (
            <div id="virtual-row" onMouseEnter={() => setRevealed(true)} style={{ position: "absolute", top: 120, left: 70, width: 80, height: 30 }}>
              Row
            </div>
          )}
          {revealed && (
            <button id="virtual-action" onFocus={() => setFocused(true)} style={{ position: "absolute", top: 220, left: 70 }}>
              {focused ? <span id="virtual-action-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Action"}
            </button>
          )}
        </div>
      </div>
    );
  }
  const found = await checkStory(Rows);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#virtual-action/), element: expect.stringMatching(/virtual-action-time/) }),
  ]));
}, storyScanTimeout);

it("checks paint revealed by hovering a disabled control", async () => {
  const found = await checkStory(() => (
    <>
      <style>{"#disabled-time { visibility: hidden } #disabled-action:hover + #disabled-time { visibility: visible }"}</style>
      <button id="disabled-action" disabled title="Not available yet">Unavailable</button>
      <span id="disabled-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of button#disabled-action/), element: expect.stringMatching(/disabled-time/) }),
  ]));
}, storyScanTimeout);

it("checks a focused control's ring when hovering a neighboring row moves it", async () => {
  const found = await checkStory(() => (
    <>
      <style>{`
        #hover-ring-control:focus-visible { outline:2px solid var(--ring); outline-offset:-2px }
        #hover-ring-row:hover ~ #hover-ring-control:focus-visible { outline-offset:3px }
      `}</style>
      <div style={{ display: "flex", alignItems: "center" }}>
        <div id="hover-ring-row" style={{ position: "relative", width: 40, height: 40 }}>
          <span id="hover-ring-paint" style={{ position: "absolute", right: 2, top: 10, width: 3, height: 12, background: "gray" }} />
        </div>
        <input id="hover-ring-control" aria-label="Action" autoFocus style={{ width: 100, height: 40 }} />
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#hover-ring-row/), detail: expect.stringMatching(/focus ring/) }),
  ]));
}, storyScanTimeout);

it("checks a new shadow scale when focus changes only a shadow", async () => {
  const found = await checkStory(() => (
    <>
      <style>{"#shadow-focus:focus-visible { box-shadow:0 6px 6px rgba(0, 0, 0, 0.3) }"}</style>
      <div style={{ display: "flex", gap: 16 }}>
        {[1, 2, 3, 4, 5].map((size) => (
          <div key={size} style={{ width: 24, height: 24, boxShadow: `0 ${size}px ${size}px rgba(0, 0, 0, 0.3)` }} />
        ))}
        <button id="shadow-focus" style={{ outline: "none" }}>Action</button>
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "shadow-scale", state: expect.stringMatching(/^focus of button#shadow-focus/) }),
  ]));
}, storyScanTimeout);

it.each([
  ["avatar", { "data-ouro": "avatar" }],
  ["toolbar", { role: "toolbar" }],
  ["tooltip", { role: "tooltip" }],
  ["control", { role: "button", tabIndex: 0 }],
] as const)("checks a hover reveal on a row inside a %s", async (_kind, attributes) => {
  const Row = () => {
    const [revealed, setRevealed] = useState(false);
    return (
      <div {...attributes} style={{ position: "relative", width: 200, height: 40 }}>
        <div
          id="avatar-inner-row"
          onMouseEnter={() => setRevealed(true)}
          onMouseLeave={() => setRevealed(false)}
          style={{ position: "absolute", left: 0, top: 0, width: 40, height: 20 }}
        >
          {revealed && <span id="avatar-inner-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
        </div>
        <div id="avatar-inner-bubble" style={{ position: "absolute", left: 44, top: 0, width: 100, height: 40, background: "gray" }} />
      </div>
    );
  };
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#avatar-inner-row/), element: expect.stringMatching(/avatar-inner-time/) }),
  ]));
}, storyScanTimeout);

it.each(["before", "on hover", "on the next frame"])("checks paint from a closed shadow root attached %s", async (when) => {
  const attached = new WeakSet<HTMLElement>();
  const attach = (element: HTMLElement) => {
    if (attached.has(element)) return;
    attached.add(element);
    element.attachShadow({ mode: "closed" }).innerHTML = "<style>:host(:hover){--shadow-paint:var(--foreground)}</style><slot></slot>";
  };
  const found = await checkStory(() => (
    <div style={{ display: "flex", gap: 8 }}>
      <div
        id="closed-shadow-row"
        ref={(element) => { if (element && when === "before") attach(element); }}
        onMouseEnter={(event) => {
          if (when === "on hover") attach(event.currentTarget);
          if (when === "on the next frame") {
            const element = event.currentTarget;
            requestAnimationFrame(() => attach(element));
          }
        }}
        style={{ position: "relative", width: 32, height: 40 }}
      >
        <span id="closed-shadow-paint" style={{ position: "absolute", left: 32, width: 16, height: 20, background: "var(--shadow-paint, transparent)" }} />
      </div>
      <div id="closed-shadow-bubble" style={{ width: 80, height: 40, background: "var(--foreground)" }} />
    </div>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#closed-shadow-row/), element: expect.stringMatching(/closed-shadow-paint.*closed-shadow-bubble/) }),
  ]));
}, storyScanTimeout);

it.each(["single", "sweep"] as const)("stops an interrupted %s story walk before starting the next check", async (mode) => {
  if (server.browser !== "chromium") return;
  let stopping: Promise<void> | undefined;
  let entered!: () => void;
  const focused = new Promise<void>((resolve) => { entered = resolve; });
  const Story = () => (
    <button
      type="button"
      onFocus={() => {
        const page = window as unknown as { __ouroCheckStoryDriver?: unknown };
        if (page.__ouroCheckStoryDriver && !stopping) {
          stopping = stopStoryCheck();
          entered();
        }
      }}
    >
      Check action
    </button>
  );
  const restore = [window.innerWidth, window.innerHeight] as const;
  const work = mode === "single"
    ? checkStory(Story)
    : sweepStoryCheck({ id: "Fixture/Interrupted", Story, sizes: [[800, 600]], schemes: ["light", "dark"], known: [], restore });
  const result = work.then(() => null, (error: unknown) => error);
  await focused;
  await stopping;
  expect(String(await result)).toMatch(/abort/i);
  expect((window as unknown as { __ouroCheckStoryDriver?: unknown }).__ouroCheckStoryDriver).toBeUndefined();
  expect([window.innerWidth, window.innerHeight]).toEqual(restore);
  await cleanupStories();
  const next = await checkStory(() => (
    <button id="next-story" onFocus={(event) => {
      const button = event.currentTarget;
      window.setTimeout(() => {
        if (!button.querySelector("span")) button.insertAdjacentHTML("beforeend", '<span id="next-story-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
      }, 5);
    }}>Next story</button>
  ), "centered", undefined, "states", undefined, false);
  expect(next).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#next-story/), element: expect.stringMatching(/next-story-time/) }),
  ]));
}, storyScanTimeout);

it("checks a row's revealed time on hover and across the bubble's focus ring", async () => {
  const found = await checkStory(() => (
    <>
      <style>{`
        .clearance-row { display: flex; align-items: center }
        .clearance-time { display: block; width: 32px; white-space: nowrap; visibility: hidden; font: 12px/20px monospace }
        .clearance-row:hover .clearance-time, .clearance-row:focus-within .clearance-time { visibility: visible }
        .clearance-bubble { margin-left: 4px; background: gray }
        .clearance-bubble:focus-visible { outline: 2px solid blue; outline-offset: 2px }
      `}</style>
      <div className="clearance-row">
        <span className="clearance-time">10:45 am</span>
        <button className="clearance-bubble">A message</button>
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of .*clearance-row/), element: expect.stringMatching(/clearance-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of .*clearance-bubble/), detail: expect.stringMatching(/focus ring/) }),
  ]));
}, storyScanTimeout);

it("checks a row's direct pointer reveal when its usual hover points are occupied", async () => {
  function Row() {
    const [revealed, setRevealed] = useState(false);
    return (
      <div id="direct-row" style={{ position: "relative", width: 200, height: 200 }}
        onPointerMove={(event) => { if (event.target === event.currentTarget) setRevealed(true); }}
        onPointerLeave={() => setRevealed(false)}>
        {[["4px", "4px"], ["164px", "4px"], ["4px", "164px"], ["164px", "164px"], ["84px", "84px"]].map(([left, top], index) => (
          <button key={index} type="button" aria-label={`Control ${index + 1}`} style={{ position: "absolute", left, top, width: 32, height: 32 }} />
        ))}
        <span id="direct-time" style={{ position: "absolute", left: 60, top: 120, display: revealed ? "block" : "none", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
        <div style={{ position: "absolute", left: 96, top: 116, width: 80, height: 24, background: "gray" }} />
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#direct-row/), element: expect.stringMatching(/direct-time/) }),
  ]));
}, storyScanTimeout);

it("checks a visible control's focus ring while its row reveals paint", async () => {
  const found = await checkStory(() => (
    <>
      <style>{`
        #existing-paint { display: none }
        #existing-row:hover #existing-paint { display: block }
        #existing-control:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px }
      `}</style>
      <div id="existing-row" style={{ position: "relative", width: 160, height: 60 }}>
        <button id="existing-control" style={{ position: "absolute", left: 50, top: 10, width: 80, height: 40 }}>Action</button>
        <span id="existing-paint" style={{ position: "absolute", left: 47, top: 15, width: 4, height: 20, background: "gray" }} />
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({
      rule: "clearance",
      state: expect.stringMatching(/^focus of button#existing-control.*while hover of div#existing-row/),
      detail: expect.stringMatching(/focus ring/),
    }),
  ]));
}, storyScanTimeout);

it("checks a visible control's focus ring while its row paints an existing element on hover", async () => {
  const found = await checkStory(() => (
    <>
      <style>{`
        #painted-row:hover #painted-badge { background: gray }
        #painted-control:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px }
      `}</style>
      <div id="painted-row" style={{ position: "relative", width: 160, height: 60 }}>
        <button id="painted-control" style={{ position: "absolute", left: 50, top: 10, width: 80, height: 40 }}>Action</button>
        <span id="painted-badge" style={{ position: "absolute", left: 47, top: 15, width: 4, height: 20 }} />
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({
      rule: "clearance",
      state: expect.stringMatching(/^focus of button#painted-control.*while hover of div#painted-row/),
      detail: expect.stringMatching(/focus ring/),
    }),
  ]));
}, storyScanTimeout);

it("does not focus every control again when reaching a quiet row scrolls the page", async () => {
  const focusedWhileHovered: boolean[] = [];
  function Row() {
    return (
      <div style={{ height: 80, overflow: "auto" }}>
        <div style={{ height: 600 }} />
        <div id="quiet-scrolled-row" style={{ height: 40 }}>
          <button onFocus={() => focusedWhileHovered.push(document.querySelector("#quiet-scrolled-row:hover") !== null)}>Action</button>
        </div>
      </div>
    );
  }
  await checkStory(Row);
  expect(focusedWhileHovered).toContain(false);
  expect(focusedWhileHovered).not.toContain(true);
}, storyScanTimeout);

it("does not treat scroll-driven paint as a row's hover reveal", async () => {
  const focusedWhileHovered: boolean[] = [];
  function Row() {
    const [scrolled, setScrolled] = useState(false);
    return (
      <div style={{ height: 80, overflow: "auto" }} onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}>
        <div style={{ height: 600, background: scrolled ? "gray" : "transparent" }} />
        <div id="painted-scrolled-row" style={{ height: 40 }}>
          <button onFocus={() => focusedWhileHovered.push(document.querySelector("#painted-scrolled-row:hover") !== null)}>Action</button>
        </div>
      </div>
    );
  }
  await checkStory(Row);
  expect(focusedWhileHovered).toContain(false);
  expect(focusedWhileHovered).not.toContain(true);
}, storyScanTimeout);

it("reaches a row that moves when scrolling brings it into view", async () => {
  const entered: boolean[] = [];
  function Row() {
    const [scrolled, setScrolled] = useState(false);
    return (
      <div style={{ width: 300, height: 80, overflow: "auto" }} onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 0)}>
        <div style={{ height: 600 }} />
        <div id="moving-scrolled-row" style={{ width: 40, height: 40, transform: scrolled ? "translateX(200px)" : undefined }} onMouseEnter={() => entered.push(true)}>Row</div>
      </div>
    );
  }
  await checkStory(Row);
  expect(entered).toContain(true);
}, storyScanTimeout);

it("checks a focus ring against paint revealed by a row after scrolling to it", async () => {
  const found = await checkStory(() => (
    <>
      <style>{`
        #scrolled-reveal { display: none }
        #scrolled-reveal-row:hover #scrolled-reveal { display: block }
        #scrolled-reveal-control:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px }
      `}</style>
      <div style={{ height: 80, overflow: "auto" }}>
        <div style={{ height: 600 }} />
        <div id="scrolled-reveal-row" style={{ position: "relative", width: 160, height: 60 }}>
          <button id="scrolled-reveal-control" style={{ position: "absolute", left: 50, top: 10, width: 80, height: 40 }}>Action</button>
          <span id="scrolled-reveal" style={{ position: "absolute", left: 47, top: 15, width: 4, height: 20, background: "gray" }} />
        </div>
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({
      rule: "clearance",
      state: expect.stringMatching(/^focus of button#scrolled-reveal-control.*while hover of div#scrolled-reveal-row/),
      detail: expect.stringMatching(/focus ring/),
    }),
  ]));
}, storyScanTimeout);

it("checks a focus ring when scrolling brings a row under the pointer", async () => {
  function Row() {
    const [revealed, setRevealed] = useState(false);
    return (
      <>
        <style>{`
          #scroll-hover-paint { display: none }
          #scroll-hover-row:hover #scroll-hover-paint { display: block }
          #scroll-hover-control:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px }
        `}</style>
        <div style={{ width: 160, height: 80, overflow: "auto" }} onMouseEnter={() => setRevealed(true)}>
          <div style={{ height: 600 }} />
          {revealed && (
            <div id="scroll-hover-row" style={{ position: "relative", width: 160, height: 80 }}>
              <button id="scroll-hover-control" style={{ position: "absolute", left: 50, top: 10, width: 80, height: 40 }}>Action</button>
              <span id="scroll-hover-paint" style={{ position: "absolute", left: 47, top: 15, width: 4, height: 20, background: "gray" }} />
            </div>
          )}
        </div>
      </>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({
      rule: "clearance",
      state: expect.stringMatching(/^focus of button#scroll-hover-control.*while .*hover of div#scroll-hover-row/),
      detail: expect.stringMatching(/focus ring/),
    }),
  ]));
}, storyScanTimeout);

it("keeps a scroll-driven animation at its scroll position while checking a hovered row", async () => {
  if (!("ScrollTimeline" in window)) return;
  function Row() {
    useEffect(() => {
      const scroller = document.querySelector<HTMLElement>("#timeline-scroller")!;
      const shade = document.querySelector<HTMLElement>("#timeline-shade")!;
      const animation = shade.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 1000,
        fill: "both",
        timeline: new ScrollTimeline({ source: scroller, axis: "inline" }),
      });
      return () => animation.cancel();
    }, []);
    return (
      <>
        <style>{"#timeline-row:hover { background: #eee }"}</style>
        <div id="timeline-row">
          <div id="timeline-scroller" style={{ width: 100, overflowX: "auto" }}>
            <div style={{ width: 200, height: 20 }} />
          </div>
          <div id="timeline-shade" style={{ width: 20, height: 20, background: "gray" }} />
        </div>
      </>
    );
  }
  await checkStory(Row);
  expect(getComputedStyle(document.querySelector("#timeline-shade")!).opacity).toBe("1");
}, storyScanTimeout);

it("checks a visually hidden control when focus reveals it", async () => {
  const found = await checkStory(() => (
    <>
      <style>{`
        #hidden-focus { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); opacity: 0 }
        #hidden-focus:focus { width: 32px; height: 20px; overflow: visible; clip-path: none; opacity: 1; white-space: nowrap; font: 12px monospace }
      `}</style>
      <a id="hidden-focus" href="#content">10:45 am</a>
      <main id="content">Content</main>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({
      rule: "clearance",
      state: expect.stringMatching(/^focus of a#hidden-focus/),
      element: expect.stringMatching(/hidden-focus/),
    }),
  ]));
}, storyScanTimeout);

it("checks text that grows into a neighbor only on hover", async () => {
  const found = await checkStory(() => (
    <>
      <style>{"#ink-row:hover #ink-word { text-transform: uppercase }"}</style>
      <div id="ink-row" style={{ display: "flex", alignItems: "center" }}>
        <span id="ink-word" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px Arial" }}>hello</span>
        <div id="ink-neighbor" style={{ width: 80, height: 32, marginLeft: 4, background: "gray" }} />
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#ink-row/), element: expect.stringMatching(/ink-word/) }),
  ]));
}, storyScanTimeout);

it("checks a time mounted by a row's React hover handler", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    return (
      <div id="react-row" style={{ width: 120, height: 40 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        {hovered && <span id="react-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#react-row/), element: expect.stringMatching(/react-time/) }),
  ]));
}, storyScanTimeout);

it("keeps rest finding references while releasing references to inspected states", async () => {
  const found = await checkStory(() => (
    <>
      <style>{"#reference-time { visibility: hidden } #reference-action:focus-visible + #reference-time { visibility: visible }"}</style>
      <span id="reference-rest" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
      <button id="reference-action">Action</button>
      <span id="reference-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
    </>
  ));
  const rest = found.find((issue) => !issue.state && issue.rule === "clearance" && issue.element.includes("reference-rest"));
  const state = found.find((issue) => issue.state?.startsWith("focus of button#reference-action") && issue.element.includes("reference-time"));
  expect(rest).toBeDefined();
  expect(state, JSON.stringify(found)).toBeDefined();
  expect(document.querySelector(`[data-ouro-check-ref~="${rest!.ref}"]`)).not.toBeNull();
  expect(document.querySelector(`[data-ouro-check-ref~="${state!.ref}"]`)).toBeNull();
}, storyScanTimeout);

it.each(["microtask", "transition", "frame"] as const)("checks a time mounted by a %s React hover update", async (kind) => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const reveal = () => {
      if (kind === "microtask") queueMicrotask(() => setHovered(true));
      else if (kind === "transition") startTransition(() => setHovered(true));
      else requestAnimationFrame(() => setHovered(true));
    };
    return (
      <div id="scheduled-row" style={{ width: 120, height: 40 }} onMouseEnter={reveal} onMouseLeave={() => setHovered(false)}>
        {hovered && <span id="scheduled-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#scheduled-row/), element: expect.stringMatching(/scheduled-time/) }),
  ]));
}, storyScanTimeout);

it("focuses a visible row control that becomes interactive on hover", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div id="activation-row" style={{ width: 120, height: 40 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        <div id="activated-control" tabIndex={hovered ? 0 : undefined} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
          {focused ? <span id="focus-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Action"}
        </div>
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of div#activated-control.*while hover of div#activation-row/), element: expect.stringMatching(/focus-time/) }),
  ]));
}, storyScanTimeout);

it("checks a later focus after an earlier focus changes and scrolls the page", async () => {
  function Controls() {
    const [expanded, setExpanded] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div style={{ height: 100, overflow: "auto" }}>
        <button id="first-focus" onFocus={() => setExpanded(true)}>First</button>
        {expanded && <span>Expanded</span>}
        <div style={{ height: 200 }} />
        <button id="later-focus" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
          Later{focused && <span id="later-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
        </button>
      </div>
    );
  }
  const found = await checkStory(Controls);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#later-focus/), element: expect.stringMatching(/later-time/) }),
  ]));
}, storyScanTimeout);

it("checks a later focus after an earlier focus changes the page without scrolling", async () => {
  function Controls() {
    const [expanded, setExpanded] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div>
        <button id="first-persistent-focus" onFocus={() => setExpanded(true)}>First</button>
        {expanded && <span>Expanded</span>}
        <button id="later-persistent-focus" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
          Later{focused && <span id="later-persistent-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
        </button>
      </div>
    );
  }
  const found = await checkStory(Controls);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#later-persistent-focus/), element: expect.stringMatching(/later-persistent-time/) }),
  ]));
}, storyScanTimeout);

it("checks paint and controls mounted on blur before comparing later focus states", async () => {
  function Controls() {
    const [opened, setOpened] = useState(false);
    const [blurred, setBlurred] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div>
        <button id="blur-first" onFocus={() => setOpened(true)} onBlur={() => setBlurred(true)}>First</button>
        {opened && <span>Opened</span>}
        <button id="blur-later">Later</button>
        {blurred && (
          <>
            <span id="blur-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
            <button id="blur-added" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="blur-added-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Added"}
            </button>
          </>
        )}
      </div>
    );
  }
  const found = await checkStory(Controls);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^after focus of button#blur-first/), element: expect.stringMatching(/blur-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#blur-added.*while after focus of button#blur-first/), element: expect.stringMatching(/blur-added-time/) }),
  ]));
}, storyScanTimeout);

it("checks paint and controls mounted on blur within a hovered row", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [opened, setOpened] = useState(false);
    const [blurred, setBlurred] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div id="nested-blur-row" style={{ width: 220, height: 160 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        {hovered && (
          <>
            <button id="nested-blur-first" onFocus={() => setOpened(true)} onBlur={() => setBlurred(true)}>First</button>
            {opened && <span>Opened</span>}
            <button id="nested-blur-later">Later</button>
            {blurred && (
              <>
                <span id="nested-blur-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
                <button id="nested-blur-added" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
                  {focused ? <span id="nested-blur-added-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Added"}
                </button>
              </>
            )}
          </>
        )}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^after focus of button#nested-blur-first.*while hover of div#nested-blur-row/), element: expect.stringMatching(/nested-blur-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#nested-blur-added.*while hover of div#nested-blur-row and after focus of button#nested-blur-first/), element: expect.stringMatching(/nested-blur-added-time/) }),
  ]));
}, storyScanTimeout);

it.each(["page", "row"] as const)("checks paint and controls mounted on blur after an unchanged focus in a %s", async (scope) => {
  function Controls() {
    const [hovered, setHovered] = useState(false);
    const [blurred, setBlurred] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div
        id="unchanged-focus-row"
        style={{ width: 220, height: 160 }}
        onMouseEnter={scope === "row" ? () => setHovered(true) : undefined}
        onMouseLeave={scope === "row" ? () => { setHovered(false); setBlurred(false); } : undefined}
      >
        {(scope === "page" || hovered) && (
          <>
            <button id="unchanged-focus-first" onBlur={() => setBlurred(true)}>First</button>
            {blurred && (
              <>
                <span id="unchanged-focus-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
                <button id="unchanged-focus-added" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
                  {focused ? <span id="unchanged-focus-added-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Added"}
                </button>
              </>
            )}
          </>
        )}
      </div>
    );
  }
  const found = await checkStory(Controls);
  const context = scope === "row" ? ".*while hover of div#unchanged-focus-row" : "";
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(new RegExp(`^after focus of button#unchanged-focus-first${context}`)), element: expect.stringMatching(/unchanged-focus-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(new RegExp(`^focus of button#unchanged-focus-added.*after focus of button#unchanged-focus-first`)), element: expect.stringMatching(/unchanged-focus-added-time/) }),
  ]));
}, storyScanTimeout);

it.each(["painted", "plain"] as const)("checks paint and controls mounted when leaving a %s child inside a hovered row", async (appearance) => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [inside, setInside] = useState(false);
    const [left, setLeft] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div
        id="nested-leave-row"
        style={{ position: "relative", width: 220, height: 160 }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => { setHovered(false); setLeft(false); }}
      >
        Row
        {hovered && (
          <div
            id="nested-leave-child"
            style={{ position: "absolute", top: 0, left: 0, width: 80, height: 30, background: appearance === "painted" && inside ? "gray" : "transparent" }}
            onMouseEnter={() => setInside(true)}
            onMouseLeave={() => { setInside(false); setLeft(true); }}
          >
            Child
          </div>
        )}
        {hovered && left && (
          <>
            <span id="nested-leave-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
            <button id="nested-leave-added" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="nested-leave-added-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Added"}
            </button>
          </>
        )}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^after hover of div#nested-leave-child.*while hover of div#nested-leave-row/), element: expect.stringMatching(/nested-leave-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#nested-leave-added.*while hover of div#nested-leave-row.*and after hover of div#nested-leave-child/), element: expect.stringMatching(/nested-leave-added-time/) }),
  ]));
}, storyScanTimeout);

it.each(["immediately", "on the next frame"] as const)("checks paint and controls mounted %s when an unchanged hover ends", async (when) => {
  function Row() {
    const [left, setLeft] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <>
        <div id="unchanged-leave-row" style={{ width: 120, height: 40 }} onMouseLeave={() => {
          if (when === "immediately") setLeft(true);
          else requestAnimationFrame(() => setLeft(true));
        }}>Row</div>
        {left && (
          <>
            <span id="unchanged-leave-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>
            <button id="unchanged-leave-added" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="unchanged-leave-added-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Added"}
            </button>
          </>
        )}
      </>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^after hover of div#unchanged-leave-row/), element: expect.stringMatching(/unchanged-leave-time/) }),
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#unchanged-leave-added.*while after hover of div#unchanged-leave-row/), element: expect.stringMatching(/unchanged-leave-added-time/) }),
  ]));
}, storyScanTimeout);

it("focuses the same revealed control for each row that reveals it", async () => {
  function Rows() {
    const [active, setActive] = useState(0);
    const [focused, setFocused] = useState(false);
    return (
      <div style={{ display: "flex", gap: 20 }}>
        <div id="first-row" style={{ width: 80, height: 40 }} onMouseEnter={() => setActive(1)}>First</div>
        <div id="second-row" style={{ width: 80, height: 40 }} onMouseEnter={() => setActive(2)}>Second</div>
        {active > 0 && (
          <button id="shared-action" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
            {focused && active === 2 ? <span id="second-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Action"}
          </button>
        )}
      </div>
    );
  }
  const found = await checkStory(Rows);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#shared-action.*while hover of div#second-row/), element: expect.stringMatching(/second-time/) }),
  ]));
}, storyScanTimeout);

it("checks each revealed action after an earlier focus replaces its toolbar", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [version, setVersion] = useState(0);
    const [focused, setFocused] = useState(false);
    return (
      <div id="remount-row" style={{ position: "relative", width: 220, height: 80 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        Row
        {hovered && (
          <div key={version} style={{ position: "absolute", top: 20, left: 0 }}>
            <button id="remount-first" onFocus={() => setVersion(1)}>First</button>
            <button id="remount-second" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="remount-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Second"}
            </button>
          </div>
        )}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#remount-second/), element: expect.stringMatching(/remount-time/) }),
  ]));
}, storyScanTimeout);

it("checks a remounted action at the same address when focus changes its behavior", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [version, setVersion] = useState(0);
    const [focused, setFocused] = useState(false);
    return (
      <div id="remounted-action-row" style={{ width: 220, height: 100 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        {hovered && (
          <button key={version} id="remounted-action" onFocus={() => version === 0 ? setVersion(1) : setFocused(true)} onBlur={() => setFocused(false)}>
            Action{focused && <span id="remounted-action-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span>}
          </button>
        )}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#remounted-action/), element: expect.stringMatching(/remounted-action-time/) }),
  ]));
}, storyScanTimeout);

it("reopens a row's actions after an earlier focus hides them", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div id="hidden-actions-row" style={{ position: "relative", width: 220, height: 80 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        Row
        {hovered && (
          <div style={{ position: "absolute", top: 20, left: 0 }}>
            <button id="hidden-actions-first" onFocus={() => setHovered(false)}>First</button>
            <button id="hidden-actions-second" onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="hidden-actions-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Second"}
            </button>
          </div>
        )}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#hidden-actions-second/), element: expect.stringMatching(/hidden-actions-time/) }),
  ]));
}, storyScanTimeout);

it("reopens the same action elements when focus hides their toolbar", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div id="persistent-actions-row" style={{ position: "relative", width: 220, height: 80 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        Row
        <div style={{ position: "absolute", top: 20, left: 0, display: hovered ? "block" : "none" }}>
          <button onFocus={() => setHovered(false)}>First</button>
          <button onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
            {focused ? <span id="persistent-actions-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Second"}
          </button>
        </div>
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button/), element: expect.stringMatching(/persistent-actions-time/) }),
  ]));
}, storyScanTimeout);

it("reopens the right one of identically named actions after focus hides them", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div id="matching-actions-row" style={{ position: "relative", width: 220, height: 80 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        Row
        {hovered && (
          <div style={{ position: "absolute", top: 20, left: 0 }}>
            <button onFocus={() => setHovered(false)}>Action</button>
            <button onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="matching-actions-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Action"}
            </button>
          </div>
        )}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button/), element: expect.stringMatching(/matching-actions-time/) }),
  ]));
}, storyScanTimeout);

it("reopens actions when their row is replaced during an earlier focus", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [version, setVersion] = useState(0);
    const [focused, setFocused] = useState(false);
    return (
      <div key={version} id="replaced-actions-row" style={{ position: "relative", width: 220, height: 80 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
        Row
        {hovered && (
          <div style={{ position: "absolute", top: 20, left: 0 }}>
            <button onFocus={() => { setHovered(false); setVersion(1); }}>First</button>
            <button onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
              {focused ? <span id="replaced-actions-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Second"}
            </button>
          </div>
        )}
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button/), element: expect.stringMatching(/replaced-actions-time/) }),
  ]));
}, storyScanTimeout);

it("reopens actions after focusing one scrolls the row under the pointer", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);
    return (
      <div style={{ width: 240, height: 80, overflow: "auto" }} onScroll={() => setHovered(false)}>
        <div style={{ height: 50 }} />
        <div id="scrolled-actions-row" style={{ position: "relative", width: 220, height: 100 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
          Row
          {hovered && (
            <div style={{ position: "absolute", top: 60, left: 0 }}>
              <button>First</button>
              <button onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
                {focused ? <span id="scrolled-actions-time" style={{ display: "block", width: 32, whiteSpace: "nowrap", font: "12px monospace" }}>10:45 am</span> : "Second"}
              </button>
            </div>
          )}
        </div>
        <div style={{ height: 150 }} />
      </div>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button/), element: expect.stringMatching(/scrolled-actions-time/) }),
  ]));
}, storyScanTimeout);

it("checks a linked card's new dead zone while its link is hovered", async () => {
  const found = await checkStory(() => (
    <>
      <style>{`
        #linked-row { position:relative; width:160px; height:80px }
        #linked-row a::after { content:""; position:absolute; inset:0 }
        #cover { display:none; position:absolute; inset:0 }
        #linked-row:hover #cover { display:block }
      `}</style>
      <div id="linked-row" data-linked="">
        <a id="linked-action" data-stretched-link="" href="#target">Open</a>
        <span id="cover" />
      </div>
    </>
  ));
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "linked-card-dead-zone", state: expect.stringMatching(/^hover of a#linked-action/) }),
  ]));
}, storyScanTimeout);

it("checks theme tokens in content mounted by a hover", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    return (
      <>
        <style>{".hover-fixed-ink { color: #ff00ff }"}</style>
        <div id="theme-row" style={{ width: 120, height: 40 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
          {hovered ? <span className="hover-fixed-ink">Ready</span> : "Hover"}
        </div>
      </>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "off-theme", state: expect.stringMatching(/^hover of div#theme-row/), detail: expect.stringMatching(/hover-fixed-ink/) }),
  ]));
}, storyScanTimeout);

it("checks theme tokens when hovering changes an existing element's class", async () => {
  function Row() {
    const [hovered, setHovered] = useState(false);
    return (
      <>
        <style>{".hover-class-ink { color: #ff00ff } [data-hover-fixed] { background-color: #ef00ef }"}</style>
        <div id="class-row" style={{ width: 120, height: 40 }} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
          <span className={hovered ? "hover-class-ink" : undefined} data-hover-fixed={hovered || undefined}>Ready</span>
        </div>
      </>
    );
  }
  const found = await checkStory(Row);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining({ rule: "off-theme", state: expect.stringMatching(/^hover of div#class-row/), detail: expect.stringMatching(/hover-class-ink/) }),
    expect.objectContaining({ rule: "off-theme", state: expect.stringMatching(/^hover of div#class-row/), detail: expect.stringMatching(/data-hover-fixed/) }),
  ]));
}, storyScanTimeout);
