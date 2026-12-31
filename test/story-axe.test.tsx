import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Menu, MenuItem } from "@/registry/ouro/components/ouro/menu/menu";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { Toolbar } from "@/registry/ouro/components/ouro/toolbar/toolbar";
import { doneToNextStory, handedOverOnPress, nextStory, pageHandedOver } from "./next-story.tsx";
import { scanStoryViolations } from "./story-axe";
import { cleanupStories, closeOverlay, endStories, openListed, openPopup, overlayOpeners, pressOpener, renderStory, runsEnded, storyRun } from "./stories.tsx";

// The story scan reaches what a person's pointer reaches. Runs in Chromium and WebKit.

// Without this, a later test's "closed" scan finds an earlier test's main still mounted beside
// its own (landmark-no-duplicate-main): #1856 and #1857 never assert the scan is violation-free,
// so neither caught it, but a test that does (below) would fail on leftover DOM, not its own bug.
afterEach(cleanupStories);

const Mic = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 2v12" />
  </svg>
);

it("opens a tooltip in a toolbar that auto-hid before the scan reached it (#1856)", async () => {
  await page.viewport(390, 844);
  // Already faded when the scan gets to it, as a slow runner leaves the story's 3 s bar; a pointer move over its area brings it back.
  const Faded = () => {
    const [hidden, setHidden] = useState(true);
    return (
      <div style={{ position: "relative", height: 240 }}>
        <Toolbar label="Call controls" floating autoHide={3000} hidden={hidden} onHiddenChange={setHidden} items={[{ type: "toggle", label: "Mute", icon: Mic, hideLabel: true }]} />
      </div>
    );
  };
  const { phases, text } = await scanStoryViolations("Toolbar/AutoHide", Faded);
  expect(phases).toContain('with the tooltip of "Mute" open');
  expect(text).toBe("");
});

it("hovers a tooltip trigger below the fold once, as before #1857, since nothing covers it", async () => {
  await page.viewport(390, 844);
  // Below the fold, as a MessageList reaction is at 390 px: off screen, nothing is at its centre, though nothing covers it.
  const BelowFold = () => (
    <div style={{ paddingTop: 1600 }}>
      <Tooltip content="Liked by Ana">
        <button type="button">Like, 1</button>
      </Tooltip>
    </div>
  );
  const hover = vi.spyOn(userEvent, "hover");
  try {
    const { phases } = await scanStoryViolations("Tooltip/Playground", BelowFold);
    expect(phases).toContain('with the tooltip of "Like, 1" open');
    // Forced hovers other than parking the pointer off the page.
    expect(hover.mock.calls.filter(([target, options]) => options?.force && target !== document.documentElement).length, "the extra move over the corner").toBe(0);
  } finally {
    hover.mockRestore();
  }
});

it("recovers a trigger that covers itself again while a slow hover waits on it, as Toolbar/AutoHide's did on a loaded runner", async () => {
  await page.viewport(390, 844);
  // Covers itself the moment the scan's first unforced hover begins, and uncovers on the next pointer move (the
  // retry's nudge): a stand-in for a bar whose own idle timer runs out again while a later hover is still in
  // flight. The cover is set with pointerEvents on the trigger itself, as Toolbar's own fade does on its root
  // (toolbar.tsx's fadeClass), not a covering sibling: a sibling overlay leaves the browser's last-hovered target
  // stale once it is removed, so the trigger's own pointerenter never fires again and the tooltip never opens no
  // matter how long a wait allows (job 137188100324, ourostack/ouro-ui#2937) — this component instead lets the
  // real DOM mutation the fade performs produce a genuine pointerenter, so it stays bounded and does not depend on
  // a loaded runner. The cover is driven directly by the mock below, not by a timer racing the hover's own round
  // trip, since a timer tuned to outlast that round trip once raced the tooltip's own open delay too and lost on
  // one, kept covering the trigger again every beat, long after the hover it was written for had recovered from it.
  let recover: (() => void) | undefined;
  const Refades = () => {
    const [cover, setCover] = useState(false);
    // Setting the outer `recover` during render would reassign a variable declared outside
    // the component, which react-hooks' purity rule flags; an effect runs after render instead.
    useEffect(() => {
      recover = () => setCover(true);
    });
    return (
      <div style={{ position: "relative", height: 60 }} onPointerMove={() => setCover(false)}>
        <Tooltip content="Liked by Ana">
          <button type="button" style={cover ? { pointerEvents: "none" } : undefined}>
            Like, 1
          </button>
        </Tooltip>
      </div>
    );
  };
  const originalHover = userEvent.hover;
  let coveredOnce = false;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
    const [, options] = args;
    if (!options?.force && !coveredOnce) {
      coveredOnce = true;
      recover?.();
    }
    return originalHover.apply(userEvent, args);
  });
  try {
    const { phases, text } = await scanStoryViolations("Tooltip/Playground", Refades);
    expect(phases).toContain('with the tooltip of "Like, 1" open');
    expect(text).toBe("");
  } finally {
    hover.mockRestore();
  }
});

it("opens a menu again when a re-render replaces its trigger just before the scan presses it (NavigationRail/Overflow, #5654)", async () => {
  await page.viewport(1280, 800);
  // The rail re-partitions as fonts settle and mounts a new More. Here the trigger is replaced the moment the scan marks it for its press.
  let replaced = 0;
  const Replaced = () => {
    const [generation, setGeneration] = useState(0);
    useEffect(() => {
      const watch = new MutationObserver(() => {
        if (replaced === 0 && document.querySelector("[data-testid^=ouro-opener-]")) {
          replaced += 1;
          setGeneration(1);
        }
      });
      watch.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["data-testid"] });
      return () => watch.disconnect();
    }, []);
    return (
      <Menu key={generation} trigger={<Button>Actions</Button>}>
        <MenuItem onClick={() => {}}>Copy</MenuItem>
      </Menu>
    );
  };
  const { phases } = await scanStoryViolations("Menu/Playground", Replaced);
  expect(replaced).toBe(1);
  expect(phases.some((phase) => phase.includes("Actions"))).toBe(true);
});

it("points at the owner again to bring back a trigger that mounts only while it is hovered, which a message's Like does", async () => {
  await page.viewport(390, 844);
  // Gone the moment the scan's first unforced hover begins, as a message's action bar is once the pointer has
  // moved on; it mounts again on a pointer move over its owner, so only pointing at the owner reaches it.
  let drop: (() => void) | undefined;
  const Owner = () => {
    const [shown, setShown] = useState(true);
    useEffect(() => {
      drop = () => setShown(false);
    });
    return (
      <div data-ouro="message" style={{ position: "relative", height: 80 }} onPointerMove={() => setShown(true)} onPointerLeave={() => setShown(false)}>
        {shown ? (
          <div data-ouro="toolbar" style={{ paddingInlineStart: 40 }}>
            <Tooltip content="Liked by Ana">
              <button type="button">Like, 1</button>
            </Tooltip>
          </div>
        ) : null}
      </div>
    );
  };
  const originalHover = userEvent.hover;
  let dropped = false;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
    const [, options] = args;
    if (!options?.force && !dropped) {
      dropped = true;
      drop?.();
    }
    return originalHover.apply(userEvent, args);
  });
  try {
    const { phases, text } = await scanStoryViolations("Tooltip/Playground", Owner);
    expect(phases).toContain('with the tooltip of "Like, 1" open');
    expect(text).toBe("");
  } finally {
    hover.mockRestore();
  }
});

it("brings back a trigger that goes once the scan has found it covered and its nudge is on its way, as Message/Chat's Like did in WebKit (#6230)", async () => {
  await page.viewport(390, 844);
  // Covered when the scan looks, so it nudges the trigger; the bar then goes after that hover has found its element and
  // before the browser looks it up, as a message's action bar did on a loaded runner. A move over the owner brings it back.
  let drop: (() => void) | undefined;
  const Owner = () => {
    const [shown, setShown] = useState(true);
    const [cover, setCover] = useState(true);
    useEffect(() => {
      drop = () =>
        flushSync(() => {
          setShown(false);
          setCover(false);
        });
    });
    return (
      <div data-ouro="message" style={{ position: "relative", height: 80 }} onPointerMove={() => setShown(true)}>
        {shown ? (
          <Tooltip content="Liked by Ana">
            <button type="button" style={cover ? { pointerEvents: "none" } : undefined}>
              Like, 1
            </button>
          </Tooltip>
        ) : null}
      </div>
    );
  };
  const originalHover = userEvent.hover;
  let dropped = false;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation((...args) => {
    const [target, options] = args;
    const nudge = options?.force === true && target instanceof HTMLButtonElement && !dropped;
    const hovered = originalHover.apply(userEvent, args);
    if (nudge) {
      dropped = true;
      drop?.();
    }
    return hovered;
  });
  try {
    const { phases, text } = await scanStoryViolations("Tooltip/Playground", Owner);
    expect(dropped).toBe(true);
    expect(phases).toContain('with the tooltip of "Like, 1" open');
    expect(text).toBe("");
  } finally {
    hover.mockRestore();
  }
});

it("keeps a Select open when the pointer release arrives after Base UI's 400ms option-release window (#6057)", async () => {
  await page.viewport(390, 844);
  const SelectStory = () => (
    <Select
      label="Course"
      name="course"
      placeholder="Choose a course"
      options={[
        { value: "starter", label: "Starter" },
        { value: "main", label: "Main" },
        { value: "side", label: "Side" },
        { value: "dessert", label: "Dessert" },
      ]}
    />
  );
  const originalClick = userEvent.click;
  const click = vi.spyOn(userEvent, "click").mockImplementation((target, options) =>
    // A loaded WebKit runner can pause >400ms between mousedown and mouseup (job 150909371933 saw 463ms);
    // Base UI's Select opens over the trigger on mousedown and commits the option under the pointer on
    // mouseup once its 400ms SELECTED_DELAY fires unless the page's clock is held across the press.
    originalClick.call(userEvent, target, { ...options, delay: 450 }),
  );
  try {
    const { phases, text } = await scanStoryViolations("Select/Playground", SelectStory);
    expect(phases).toContain('with "Course" open');
    expect(text).toBe("");
  } finally {
    click.mockRestore();
  }
});

it("runs a timer the page sets while the scan is giving the clock back after pressing a Select (#7100)", async () => {
  await page.viewport(390, 844);
  const originalClick = userEvent.click;
  const originalAdvance = vi.advanceTimersByTime;
  const ran = vi.fn();
  let pressed = false;
  let set = false;
  const click = vi.spyOn(userEvent, "click").mockImplementation(async (...args) => {
    await originalClick.apply(userEvent, args);
    pressed = true;
  });
  // Set just after the scan's flush that follows the press, where a slow frame put Select's own timer in WebKit: its list never opened.
  const advance = vi.spyOn(vi, "advanceTimersByTime").mockImplementation((ms) => {
    originalAdvance.call(vi, ms);
    if (pressed && !set) {
      set = true;
      queueMicrotask(() => setTimeout(ran, 0));
    }
    return vi;
  });
  try {
    const { phases } = await scanStoryViolations("Select/Playground", () => <Select label="Course" options={[{ value: "main", label: "Main" }]} />);
    expect(phases).toContain('with "Course" open');
    expect(set).toBe(true);
    expect(ran).toHaveBeenCalledTimes(1);
  } finally {
    advance.mockRestore();
    click.mockRestore();
  }
});

async function scanReplacedTrigger(when: "next frame" | "under pointer") {
  await page.viewport(390, 844);
  const entered = vi.fn();
  // A completed Playwright hover doesn't say whether the replacement received an entry or opened and closed again.
  const events: string[] = [];
  const start = performance.now();
  const note = (what: string) => events.push(`${Math.round(performance.now() - start)}ms ${what}`);
  const opened = new MutationObserver((changes) => {
    for (const change of changes) note(change.oldValue === null ? "data-popup-open added" : "data-popup-open removed");
  });
  const watch = new AbortController();
  const pointer = (event: PointerEvent) => {
    const from = event.relatedTarget instanceof Element ? ` related=${event.relatedTarget.localName}` : "";
    note(`${event.type} at ${Math.round(event.clientX)},${Math.round(event.clientY)}${from}`);
  };
  const replacement = (button: HTMLButtonElement | null) => {
    if (!button) return;
    note("replacement mounted");
    opened.observe(button, { attributes: true, attributeFilter: ["data-popup-open"], attributeOldValue: true });
    for (const kind of ["pointerover", "pointerenter", "pointermove", "pointerout", "pointerleave"] as const) {
      button.addEventListener(kind, pointer, { signal: watch.signal });
    }
  };
  let replace: (() => void) | undefined;
  let remount: (() => void) | undefined;
  const Replaced = () => {
    const [generation, setGeneration] = useState(0);
    const [mounted, setMounted] = useState(true);
    useEffect(() => {
      replace = () => {
        flushSync(() => setMounted(false));
        const mount = () => {
          setGeneration(1);
          setMounted(true);
        };
        if (when === "next frame") requestAnimationFrame(mount);
        else remount = mount;
      };
    }, []);
    return (
      <div key={generation} data-ouro="combobox" style={{ position: "relative", height: 80 }}>
        {mounted ? (
          <Tooltip content="Clear search">
            <button
              type="button"
              ref={generation === 1 ? replacement : undefined}
              onPointerEnter={() => {
                note(`React enter ${generation}`);
                entered(generation);
              }}
              onPointerLeave={() => note(`React leave ${generation}`)}
            >
              Clear search
            </button>
          </Tooltip>
        ) : null}
      </div>
    );
  };
  const originalHover = userEvent.hover;
  let replaced = false;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
    const [target, options] = args;
    if (!options?.force && target instanceof HTMLButtonElement && !replaced) {
      replaced = true;
      replace?.();
    }
    await originalHover.apply(userEvent, args);
    // Replace the empty owner under the pointer before the scan can inspect the new button.
    if (options?.force && target instanceof HTMLDivElement && remount) {
      flushSync(remount);
      remount = undefined;
    }
  });
  try {
    const { phases, text } = await scanStoryViolations("Combobox/SearchWithChips", Replaced);
    expect(replaced).toBe(true);
    expect(entered).toHaveBeenCalledWith(1);
    expect(phases).toContain('with the tooltip of "Clear search" open');
    expect(text).toBe("");
  } catch (error) {
    if (error instanceof Error) error.message += `\nClear search (${when}): ${events.join(" | ")}`;
    throw error;
  } finally {
    watch.abort();
    opened.disconnect();
    hover.mockRestore();
  }
}

it("recovers a detached hover trigger whose replacement mounts on the next frame instead of hovering a detached node (#6565)", async () => {
  await scanReplacedTrigger("next frame");
});

it("enters the replacement tooltip trigger when its owner remounts under the pointer (#6954)", async () => {
  await scanReplacedTrigger("under pointer");
});

it.each([false, true])("recovers the same row's tooltip after its trigger detaches (reordered: %s, #6897)", async (reorder) => {
  await page.viewport(390, 844);
  let drop: (() => void) | undefined;
  const entered: string[] = [];
  const scanned: string[] = [];
  const Rows = () => {
    const [shown, setShown] = useState(true);
    const [reversed, setReversed] = useState(false);
    useEffect(() => {
      drop = () => flushSync(() => {
        setShown(false);
        setReversed(reorder);
      });
    });
    return (
      <div data-ouro="list">
        {(reversed ? ["second", "first"] : ["first", "second"]).map((row) => (
          <div key={row} data-ouro="row" data-row={row} style={{ height: 80 }} onPointerMove={() => row === "second" && setShown(true)}>
            {row === "first" || shown ? (
              <Tooltip content={`${row} tooltip`}>
                <button type="button" onPointerEnter={() => entered.push(row)}>Like</button>
              </Tooltip>
            ) : null}
          </div>
        ))}
      </div>
    );
  };
  const originalHover = userEvent.hover;
  const originalUnhover = userEvent.unhover;
  let dropped = false;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
    const [target, options] = args;
    if (!options?.force && target instanceof HTMLElement && target.closest('[data-row="second"]') && !dropped) {
      dropped = true;
      drop?.();
    }
    return originalHover.apply(userEvent, args);
  });
  const unhover = vi.spyOn(userEvent, "unhover").mockImplementation(async (...args) => {
    scanned.push(document.querySelector('[data-ouro="tooltip"][data-open]')?.textContent ?? "");
    return originalUnhover.apply(userEvent, args);
  });
  try {
    const { phases, text } = await scanStoryViolations("Tooltip/Playground", Rows);
    expect(dropped).toBe(true);
    expect(entered.at(-1)).toBe("second");
    expect(scanned).toEqual(["first tooltip", "second tooltip"]);
    expect(phases.filter((phase) => phase === 'with the tooltip of "Like" open')).toHaveLength(2);
    expect(text).toBe("");
  } finally {
    hover.mockRestore();
    unhover.mockRestore();
  }
}, 30_000);

it("does not credit a different row when the original tooltip owner disappears (#6897)", async () => {
  await page.viewport(390, 844);
  let remove: (() => void) | undefined;
  const Rows = () => {
    const [second, setSecond] = useState(true);
    useEffect(() => {
      remove = () => flushSync(() => setSecond(false));
    });
    return (
      <div data-ouro="list">
        {["first", ...(second ? ["second"] : [])].map((row) => (
          <div key={row} data-ouro="row" data-row={row} style={{ height: 80 }}>
            <Tooltip content={`${row} tooltip`}><button type="button">Like</button></Tooltip>
          </div>
        ))}
      </div>
    );
  };
  const originalHover = userEvent.hover;
  let removed = false;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
    const [target, options] = args;
    if (!options?.force && target instanceof HTMLElement && target.closest('[data-row="second"]') && !removed) {
      removed = true;
      remove?.();
    }
    return originalHover.apply(userEvent, args);
  });
  try {
    await expect(scanStoryViolations("Tooltip/Playground", Rows)).rejects.toThrow('the tooltip of "Like" left the page or its identity cannot be established');
    expect(removed).toBe(true);
  } finally {
    hover.mockRestore();
  }
}, 30_000);

it.each([
  { peer: "row", present: true },
  { peer: "panel", present: true },
  { peer: "panel", present: false },
])("does not credit a $peer peer (initially present: $present) whose trigger appears after the original owner disappears (#6897)", async ({ peer, present }) => {
  await page.viewport(390, 844);
  let swap: (() => void) | undefined;
  const Rows = () => {
    const [swapped, setSwapped] = useState(false);
    useEffect(() => {
      swap = () => flushSync(() => setSwapped(true));
    });
    return (
      <div data-ouro="list">
        {(present || swapped) && (
          <div data-ouro={peer} data-row="first" style={{ height: 80 }}>
            {swapped && <Tooltip content="first tooltip"><button type="button">Like</button></Tooltip>}
          </div>
        )}
        {!swapped && (
          <div data-ouro="row" data-row="second" style={{ height: 80 }}>
            <Tooltip content="second tooltip"><button type="button">Like</button></Tooltip>
          </div>
        )}
      </div>
    );
  };
  const originalHover = userEvent.hover;
  let swapped = false;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
    const [target, options] = args;
    if (!options?.force && target instanceof HTMLElement && target.closest('[data-row="second"]') && !swapped) {
      swapped = true;
      swap?.();
    }
    return originalHover.apply(userEvent, args);
  });
  try {
    await expect(scanStoryViolations("Tooltip/Playground", Rows)).rejects.toThrow('the tooltip of "Like" left the page or its identity cannot be established');
    expect(swapped).toBe(true);
  } finally {
    hover.mockRestore();
  }
}, 30_000);

it("reports a live tooltip trigger's hover failure after the bounded retry (#6897)", async () => {
  await page.viewport(390, 844);
  const originalHover = userEvent.hover;
  const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
    const [target, options] = args;
    if (!options?.force && target instanceof HTMLButtonElement) throw new Error("live hover failed");
    return originalHover.apply(userEvent, args);
  });
  try {
    await expect(scanStoryViolations("Tooltip/Playground", () => <Tooltip content="Help"><button type="button">Help</button></Tooltip>))
      .rejects.toThrow("live hover failed");
  } finally {
    hover.mockRestore();
  }
}, 30_000);

it("lists the tooltips to open once a closing list has left the page, since a multiple Combobox empties its text, and drops its clear button, only then (#7016)", async () => {
  await page.viewport(390, 844);
  // A list that is still closing for a while after Escape, as on a loaded runner, with the clear button that goes with it.
  const Closing = () => {
    const [list, setList] = useState<"closed" | "open" | "ending" | "gone">("closed");
    useEffect(() => {
      // On the document: WebKit leaves focus where it was when a button is pressed.
      const onEscape = (event: KeyboardEvent) => {
        if (event.key === "Escape") setList((now) => (now === "open" ? "ending" : now));
      };
      document.addEventListener("keydown", onEscape);
      return () => document.removeEventListener("keydown", onEscape);
    }, []);
    useEffect(() => {
      if (list !== "ending") return;
      let frame = 0;
      const next = (left: number) => {
        if (left === 0) setList("gone");
        else frame = requestAnimationFrame(() => next(left - 1));
      };
      next(60);
      return () => cancelAnimationFrame(frame);
    }, [list]);
    return (
      <div>
        <button type="button" aria-haspopup="listbox" aria-expanded={list === "open"} onClick={() => setList("open")}>Herbs</button>
        {list === "open" || list === "ending" ? (
          <div {...(list === "open" ? { "data-open": "" } : { "data-ending-style": "" })}>
            <ul role="listbox" aria-label="Herbs"><li role="option" aria-selected="false">Dill</li></ul>
          </div>
        ) : null}
        {list === "gone" ? null : <Tooltip content="Clear search"><button type="button">Clear search</button></Tooltip>}
      </div>
    );
  };
  const { phases, text } = await scanStoryViolations("Combobox/SearchWithChips", Closing);
  expect(phases).toEqual(["closed", 'with "Herbs" open']);
  expect(text).toBe("");
});

it("leaves the next story alone once its scan's test has ended with an overlay open", async () => {
  expect(await doneToNextStory((Story) => scanStoryViolations("Menu/Playground", Story))).toEqual([]);
});

it("gives the page to the next test only once its axe scan has stopped", async () => {
  expect(await handedOverOnPress((Story) => scanStoryViolations("Menu/Playground", Story))).toEqual([]);
});

it("waits for a popup no more once its story is cleaned up, since nothing can open then", async () => {
  await renderStory(() => <button type="button" aria-haspopup="menu">Open</button>);
  const lookups = vi.spyOn(document, "querySelector");
  try {
    const pressed = expect(pressOpener({ name: "Open", open: async () => { lookups.mockClear(); } })).rejects.toThrow('the story was cleaned up while "Open" was opening');
    // It has looked for a popup and found none, so it is waiting for one.
    await expect.poll(() => lookups.mock.calls.length).toBeGreaterThan(0);
    await cleanupStories();
    await pressed;
  } finally {
    lookups.mockRestore();
  }
});

it("stops hovering a tooltip's trigger once its scan's test has ended, and keeps what it had scanned", async () => {
  const originalHover = userEvent.hover;
  let phases: string[] | undefined;
  const handed = await pageHandedOver(async (end) => {
    const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (...args) => {
      const [target, options] = args;
      if (options?.force || !(target instanceof HTMLButtonElement)) return originalHover.apply(userEvent, args);
      end();
      throw new Error("the trigger has gone");
    });
    try {
      ({ phases } = await scanStoryViolations("Tooltip/Playground", () => <Tooltip content="Help"><button type="button">Help</button></Tooltip>));
    } finally {
      hover.mockRestore();
    }
  });
  expect(handed).toEqual([]);
  expect(phases).toEqual(["closed"]);
});

it("stops waiting for a tooltip's trigger that left once its scan's test has ended", async () => {
  const Leaves = () => {
    const [there, setThere] = useState(true);
    useEffect(() => { leave = () => flushSync(() => setThere(false)); }, []);
    return there ? <Tooltip content="Help"><button type="button">Help</button></Tooltip> : <p>No help</p>;
  };
  let leave = () => {};
  let looks = 0;
  let phases: string[] | undefined;
  const handed = await pageHandedOver(async (end) => {
    const hover = vi.spyOn(userEvent, "hover").mockImplementation(async (target) => {
      if (target instanceof HTMLButtonElement) {
        leave();
        throw new Error("the trigger has gone");
      }
      // The scan points at the story to bring the trigger back, each time it finds it gone.
      if (++looks === 2) end();
    });
    try {
      ({ phases } = await scanStoryViolations("Tooltip/Playground", Leaves));
    } finally {
      hover.mockRestore();
    }
  });
  expect(looks).toBe(2);
  expect(handed).toEqual([]);
  expect(phases).toEqual(["closed"]);
});

it("renders no story when a scan's test ends as it parks the pointer", async () => {
  let renders = 0;
  await pageHandedOver(async (end) => {
    const scan = scanStoryViolations("Menu/Playground", () => <button type="button">{`Render ${++renders}`}</button>);
    end();
    await scan;
  });
  expect(renders).toBe(0);
});

it("clears away a story that a check renders after its test has ended", async () => {
  expect(await pageHandedOver((end) => storyRun("a check that renders late", async () => {
    end();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await renderStory(() => <button type="button">Late</button>);
  }))).toEqual([]);
});

/**
 * Two menu buttons named "More", the page drawing the later ones listed in `redrawn` anew as the first menu closes, and
 * the second's menu holding a button with no name.
 */
function TwoMores({ redrawn, extra = false }: { redrawn: number[]; extra?: boolean }) {
  const [open, setOpen] = useState<number>();
  const [version, setVersion] = useState(0);
  return (
    <div>
      {[0, 1, ...(extra && version > 0 ? [2] : [])].map((at) => (
        <div key={`${at}-${redrawn.includes(at) ? version : 0}`}>
          <button type="button" aria-haspopup="dialog" aria-expanded={open === at} onClick={() => setOpen(at)}>More</button>
          {open === at && (
            <div role="dialog" aria-label={`Choices ${at}`} data-open="" onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              setOpen(undefined);
              setVersion(1);
            }}>
              <button type="button" ref={(button) => button?.focus()}>Close</button>
              {at === 1 && <button type="button" />}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

it.each([[[1]], [[0, 1]]])("opens each of two menus that share a name when the page draws %j anew between them", async (redrawn) => {
  const { violations, phases } = await scanStoryViolations("Menu/Playground", () => <TwoMores redrawn={redrawn} />);
  expect(phases).toEqual(["closed", 'with "More" open', 'with "More" open']);
  expect(violations.map(({ rule }) => rule)).toContain("button-name");
});

it("fails rather than open another menu of the same name when it can't tell which one it listed", async () => {
  const host = await renderStory(() => <TwoMores redrawn={[1]} extra />);
  const list = () => overlayOpeners("Menu/Playground", host);
  const listed = list();
  await openListed(listed[0]!, listed, list, () => true);
  await closeOverlay();
  // The third stays, so how long it may take to go decides nothing, and nor does a press slower than that.
  await expect(openListed(listed[1]!, listed, list, () => true, { timeout: 1, interval: 20 })).rejects.toThrow("2 had that name, now 3");
  expect(openPopup()).toBeNull();
});

it("leaves no story of its own, and the next one drawn, when a scan's test ends between a page layout's two renders", async () => {
  let mounts = 0;
  let unmounts = 0;
  expect(await pageHandedOver((end) => scanStoryViolations("Menu/Playground", () => {
    useEffect(() => {
      mounts++;
      return () => {
        unmounts++;
        // As the first render leaves the page, while React is still finishing with it.
        queueMicrotask(end);
      };
    }, []);
    return <main>Page</main>;
  }))).toEqual([]);
  expect({ mounts, unmounts }).toEqual({ mounts: 2, unmounts: 2 });
  const next = await renderStory(() => <button type="button">Drawn</button>);
  expect(next.textContent).toBe("Drawn");
});

it("presses no key in the next story when a scan's test ends as the pointer leaves a tooltip's trigger", async () => {
  let next: ReturnType<typeof nextStory> | undefined;
  // As wide as its button, so the pointer leaves it: a page-wide one would still be under it.
  const Story = () => (
    <div style={{ inlineSize: "fit-content" }} onPointerLeave={() => queueMicrotask(() => (next ??= nextStory()))}>
      <Tooltip content="More"><button type="button">Info</button></Tooltip>
    </div>
  );
  try {
    const { phases } = await scanStoryViolations("Menu/Playground", Story);
    expect(phases).toEqual(["closed", 'with the tooltip of "Info" open']);
    expect(next).toBeDefined();
    expect((await next!.done()).filter((what) => what.startsWith("keydown"))).toEqual([]);
  } finally {
    await next?.done();
  }
});

it("clears away a story whose render never ends after 5 s, and draws the next one", async () => {
  let stop = false;
  let commits = 0;
  // Each commit asks for another before React's `act` can end, so only clearing it away ends it.
  const Endless = () => {
    const [, again] = useState(0);
    useEffect(() => {
      commits++;
      queueMicrotask(() => {
        if (!stop) again((count) => count + 1);
      });
    });
    return <p>Endless</p>;
  };
  const drawing = renderStory(Endless);
  await expect.poll(() => document.body.textContent).toContain("Endless");
  try {
    // The wait's own clock, held, so the test sees the page before and after the 5 s without waiting them out.
    const waits: { ms: number; end: () => void }[] = [];
    let ended = false;
    const clearing = endStories(undefined, (end, ms) => void waits.push({ ms, end })).then(() => (ended = true));
    await expect.poll(() => waits.map(({ ms }) => ms)).toEqual([5_000]);
    const before = commits;
    await expect.poll(() => commits).toBeGreaterThan(before + 20);
    expect(document.body.textContent).toContain("Endless");
    waits[0]!.end();
    await expect.poll(() => ended).toBe(true);
    await clearing;
    expect(document.body.textContent).not.toContain("Endless");
  } finally {
    stop = true;
  }
  await drawing;
  const next = await renderStory(() => <button type="button">Drawn</button>);
  expect(next.textContent).toBe("Drawn");
});

it("names a check that never stops, and waits for it no more", async () => {
  void storyRun("the endless check", () => new Promise(() => {}));
  await expect(runsEnded(50)).rejects.toThrow("the endless check");
  await runsEnded(0);
});
