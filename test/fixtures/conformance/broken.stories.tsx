import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AFTER_ACTION_MS, announce, announceIndependent } from "@/registry/ouro/lib/ouro/announce";

// Stories that break the conformance matrix on purpose, one defect each, so each check proves it
// can fail (test/conformance/*.test.tsx, "proves it can fail"). They are not Ouro components and
// are not in Storybook: only the conformance checks render them. Inline styles and a <style>
// element, since Tailwind does not scan this folder.

const meta = { title: "Conformance/Broken" } satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

function SelfRemoving() {
  const [gone, setGone] = useState(false);
  return gone ? <p>Removed.</p> : <button type="button" onClick={() => setGone(true)}>Remove me</button>;
}

/** Focus: a button that removes itself when pressed, and hands focus nowhere. */
export const SelfRemovingButton: Story = { render: () => <SelfRemoving /> };

/** A menu that every choice closes, handing focus back to its button except after `drops`; `brings` joins it and `takes` leaves it once "First" is chosen, with `once` it opens a single time, with `slow` its choices load each time it opens again, with `late` it takes 400 ms to open again (every time, with "always"), with `trails` what was brought is listed 400 ms after the rest, with `covers` a choice lays a sheet over its button (for four seconds, with "a moment"), and `ends` calls `onEnd`, for the button to be turned off, or taken away with `goes`, with `ended`. With `counts`, each choice builds the button again under another name; with `plain` the button doesn't say it opens a menu. */
function ChoiceMenu({ label = "Choose", choices, brings = [], takes, drops, once = false, slow = false, late = false, trails = false, covers = false, ends, ended = false, goes = false, counts = false, plain = false, onEnd }: { label?: string; choices: string[]; brings?: string[]; takes?: string; drops?: string; once?: boolean; slow?: boolean; late?: boolean | "always"; trails?: boolean; covers?: boolean | "a moment"; ends?: string; ended?: boolean; goes?: boolean; counts?: boolean; plain?: boolean; onEnd?: () => void }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(choices);
  const [loaded, setLoaded] = useState(true);
  const [covered, setCovered] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const [trailed, setTrailed] = useState(!trails);
  const [chosen, setChosen] = useState(0);
  useEffect(() => {
    if (!trails || !open) return;
    const answer = setTimeout(() => setTrailed(true), 400);
    return () => {
      clearTimeout(answer);
      setTrailed(false);
    };
  }, [trails, open]);
  useEffect(() => {
    if (covers !== "a moment" || !covered) return;
    const leaves = setTimeout(() => setCovered(false), 4000);
    return () => clearTimeout(leaves);
  }, [covers, covered]);
  useEffect(() => {
    if (counts && chosen > 0) opener.current?.focus();
  }, [counts, chosen]);
  useEffect(() => {
    if (!slow || !open) return;
    const answer = setTimeout(() => setLoaded(true), 600);
    return () => {
      clearTimeout(answer);
      setLoaded(false);
    };
  }, [slow, open]);
  const press = () => {
    if (once && opened.current) return;
    if (late === "always" || (late && opened.current)) setTimeout(() => setOpen(true), 400);
    else setOpen(true);
    opened.current = true;
  };
  const close = () => {
    opener.current?.focus();
    setOpen(false);
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  };
  const choose = (choice: string) => {
    if (choice === "First") setShown([...choices, ...brings].filter((each) => each !== takes));
    if (covers) setCovered(true);
    if (choice !== drops) setChosen(chosen + 1);
    if (choice === drops) setOpen(false);
    else close();
    if (choice === ends) {
      onEnd?.();
      next.current?.focus();
    }
  };
  return (
    <div>
      {ended && goes ? null : (
        <button key={counts ? chosen : 0} type="button" ref={opener} aria-haspopup={plain ? undefined : "menu"} aria-expanded={open} disabled={ended} onClick={press}>
          {counts ? `${label} ${chosen}` : label}
        </button>
      )}
      {ends ? <button type="button" ref={next}>Continue</button> : null}
      {open ? (
        <div role="menu" aria-label="Choices" data-open="" onKeyDown={escape}>
          {(loaded ? shown : []).filter((choice) => trailed || choices.includes(choice)).map((choice, index) => (
            <button key={choice} type="button" role="menuitem" autoFocus={index === 0} onClick={() => choose(choice)}>
              {choice}
            </button>
          ))}
        </div>
      ) : null}
      {covered ? <div style={{ position: "fixed", inset: 0 }} /> : null}
    </div>
  );
}

/** Focus: a menu that closes on each choice, and whose second choice alone hands focus nowhere. */
export const SecondChoiceDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" /> };

/** Focus: a menu whose first choice brings another, which alone hands focus nowhere. */
export const ChoiceBringsFocusDrop: Story = { render: () => <ChoiceMenu choices={["First"]} brings={["Brought"]} drops="Brought" /> };

/** Focus: a menu whose first choice closes it for good, so its second is never offered again. */
export const ChoicesNotOfferedAgain: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} once /> };

/** Focus: a menu that opens once and says why, so nothing is wrong with it. */
export const NotOfferedAgainForAReason: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => <ChoiceMenu choices={["First", "Second"]} once />,
};

/** Focus: a menu that offers everything again, though its story says it does not. */
export const NotOfferedAgainOutlived: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => <ChoiceMenu choices={["First", "Second"]} />,
};

/** Focus: a menu whose choices load each time it opens again, and whose second alone hands focus nowhere. */
export const SlowListDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" slow /> };

/** Focus: a menu whose first choice lays a sheet over its button, so it can't be opened again. */
export const CoveredAfterChoice: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} covers /> };

/** Focus: such a menu whose story says why it isn't offered again. What it left was never used, so it fails all the same. */
export const CoveredAfterChoiceForAReason: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => <ChoiceMenu choices={["First", "Second"]} covers />,
};

/** Focus: a menu that takes a moment to open again, and whose second choice alone hands focus nowhere. */
export const LateMenuDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" late /> };

/** Focus: a menu that takes a moment to open every time, the first too, and whose second choice alone hands focus nowhere. */
export const FirstLateMenuDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" late="always" /> };

/** Focus: the same menu, whose button doesn't say it opens one. */
export const PlainLateMenuDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" late="always" plain /> };

/** Focus: a button that says it opens a menu, and opens none. */
export const MenuNeverOpens: Story = { render: () => <button type="button" aria-haspopup="menu" aria-expanded={false}>Choose</button> };

/** Focus: a menu whose choices load each time it opens again, and whose first brings another, which alone hands focus nowhere. */
export const SlowListBringsFocusDrop: Story = { render: () => <ChoiceMenu choices={["First"]} brings={["Brought"]} drops="Brought" slow /> };

/** Focus: a menu whose first choice brings another, listed a moment after the rest, which alone hands focus nowhere. */
export const SlowlyJoinedListDropsFocus: Story = { render: () => <ChoiceMenu choices={["First"]} brings={["Brought"]} drops="Brought" trails /> };

/** Focus: a menu whose choice covers its button for four seconds, as a toast can, and whose second choice alone hands focus nowhere. */
export const CoveredForAMomentDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" covers="a moment" /> };

/** Focus: a menu whose button is built again under another name after each choice, and whose second choice alone hands focus nowhere. */
export const RenamedMenuDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" counts /> };

/** A menu whose first choice puts the button of another menu in its button's place. */
function AnotherMenu() {
  const [ended, setEnded] = useState(false);
  return (
    <>
      <ChoiceMenu choices={["First", "Second"]} ends="First" ended={ended} goes onEnd={() => setEnded(true)} />
      {ended ? <ChoiceMenu label="Paint" choices={["Red"]} /> : null}
    </>
  );
}

/** Focus: such a menu, whose second choice is never offered again. The other menu has one, as a run uses three menu items of a story. */
export const AnotherMenuInItsPlace: Story = { render: () => <AnotherMenu /> };

/** Focus: such a menu that says why. */
export const NotOfferedAgainAnotherInItsPlace: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the first choice is final" } } },
  render: () => <AnotherMenu />,
};

/** Rows that each go when their button is pressed, the first with a menu button after it. */
function RemovableRow() {
  const [gone, setGone] = useState(false);
  const after = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (gone) after.current?.focus();
  }, [gone]);
  return gone ? <p ref={after} tabIndex={-1}>Archived.</p> : <div><button type="button" onClick={() => setGone(true)}>Archive</button><ChoiceMenu choices={["First", "Second"]} once /></div>;
}

/** Focus: a menu that opens once and says why, after a button that takes the menu's button away. */
export const NotOfferedAgainAfterOneThatRemovesIt: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => <RemovableRow />,
};

/** Focus: a menu's button that something covers from the start, though its story says the menu isn't offered again. */
export const CoveredFromTheStartForAReason: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => <><ChoiceMenu choices={["First", "Second"]} /><div style={{ position: "fixed", inset: 0 }} /></>,
};

/** Focus: a button that something covers from the start, so the run never presses it. */
export const CoveredFromTheStart: Story = {
  render: () => (
    <div>
      <button type="button">Save</button>
      <div style={{ position: "fixed", inset: 0 }} />
    </div>
  ),
};

/** Focus: a menu whose story gives a reason under a name no control has. */
export const NotOfferedAgainMisspelt: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Chose": "asked once" } } },
  render: () => <ChoiceMenu choices={["First", "Second"]} />,
};

/** A row whose menu button shows only while the pointer is over the row, as a message's actions do, or from the start with `starts`. `onFirst` takes the place of what the first choice does. */
function HoveredRow({ starts = true, onFirst }: { starts?: boolean; onFirst?: () => void }) {
  const [over, setOver] = useState(starts);
  const [open, setOpen] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const close = () => {
    row.current?.focus();
    setOpen(false);
  };
  return (
    <div onKeyDown={(event) => event.key === "Escape" && close()}>
      <div ref={row} tabIndex={-1} style={{ height: 60 }} onMouseEnter={() => setOver(true)} onMouseLeave={() => setOver(false)}>
        Row {over || open ? <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)}>Choose</button> : null}
      </div>
      {open ? (
        <div role="menu" aria-label="Choices" data-open="" style={{ position: "fixed", insetInlineStart: 0, bottom: 0 }}>
          <button type="button" role="menuitem" autoFocus onClick={onFirst ?? close}>First</button>
          <button type="button" role="menuitem" onClick={() => setOpen(false)}>Second</button>
        </div>
      ) : null}
    </div>
  );
}

/** Focus: such a menu, whose second choice hands focus nowhere. */
export const MenuWhileHoveredDropsFocus: Story = { render: () => <HoveredRow /> };

function HoveredRows() {
  const [removed, setRemoved] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const remove = () => {
    setRemoved(true);
    status.current?.focus();
  };
  return (
    <div>
      {removed ? null : <HoveredRow key="first" onFirst={remove} />}
      <HoveredRow key="second" starts={false} />
      <p ref={status} tabIndex={-1} style={{ margin: 0 }}>Rows</p>
    </div>
  );
}

/** Focus: two such rows, the first of which goes with its menu's first choice. The second's button has the same name, and is not the first's. */
export const HoveredRowRemoved: Story = { render: () => <HoveredRows /> };

function WhenWide({ children }: { children: ReactNode }) {
  return window.innerWidth >= 640 ? children : <button type="button">More</button>;
}

/** Focus: a menu that opens once and says why, and that a phone's width doesn't show. */
export const NotOfferedAgainOnlyWhenWide: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => <WhenWide><ChoiceMenu choices={["First", "Second"]} once /></WhenWide>,
};

/** A row whose button gives way to its menu, and comes back after its first choice. The second replaces both for good. */
function ChoiceRow() {
  const [shown, setShown] = useState("");
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => main.current?.focus(), [shown]);
  if (shown === "done") return <div key="done"><button type="button" ref={main}>Done</button></div>;
  if (shown !== "menu") return <div key="button"><button type="button" ref={shown === "" ? undefined : main} aria-haspopup="menu" aria-expanded={false} onClick={() => setShown("menu")}>Choose</button></div>;
  return (
    <div key="menu" role="menu" aria-label="Choices" data-open="" onKeyDown={(event) => event.key === "Escape" && setShown("button")}>
      <button type="button" role="menuitem" ref={main} onClick={() => setShown("button")}>First</button>
      <button type="button" role="menuitem" onClick={() => setShown("done")}>Second</button>
      <button type="button" role="menuitem" onClick={() => setShown("button")}>Third</button>
    </div>
  );
}

/** Focus: two such rows, where the second row's button is not the first's built again, and the story says why nothing is offered again. */
export const NotOfferedAgainBesideARowLikeIt: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the second choice is final" } } },
  render: () => <><ChoiceRow /><ChoiceRow /></>,
};

/** Focus: two such rows that don't say why. */
export const NamesakeOfARemovedButton: Story = { render: () => <><ChoiceRow /><ChoiceRow /></> };

function RebuiltRows() {
  const [rows, setRows] = useState([1, 2, 3]);
  const [ended, setEnded] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const end = (row: number) => {
    if (rows.length > 1) setRows(rows.filter((each) => each !== row));
    setEnded(ended + 1);
    heading.current?.focus();
  };
  return (
    <div>
      <h2 ref={heading} tabIndex={-1}>Rows</h2>
      {rows.map((row) => <RebuiltRow key={`${ended} ${row}`} onEnd={() => end(row)} />)}
    </div>
  );
}

function RebuiltRow({ onEnd }: { onEnd: () => void }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    opener.current?.focus();
    setOpen(false);
  };
  return (
    <div onKeyDown={(event) => event.key === "Escape" && close()}>
      <button type="button" ref={opener} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(true)}>Choose</button>
      {open ? (
        <div role="menu" aria-label="Choices" data-open="">
          <button type="button" role="menuitem" autoFocus onClick={close}>First</button>
          <button type="button" role="menuitem" onClick={onEnd}>Second</button>
          <button type="button" role="menuitem" onClick={close}>Third</button>
        </div>
      ) : null}
    </div>
  );
}

/** Focus: rows whose second choice removes its row, unless it is the last, and builds every other again, which the story says. */
export const NotOfferedAgainInRebuiltRows: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the second choice removes its row" } } },
  render: () => <RebuiltRows />,
};

/** Focus: three menus that each open once and say why. Together they have more choices than the run uses of one part. */
export const ThreeNotOfferedAgainForAReason: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Size": "asked once", "unmarked/? Colour": "asked once", "unmarked/? Shape": "asked once" } } },
  render: () => <>{["Size", "Colour", "Shape"].map((label) => <ChoiceMenu key={label} label={label} choices={["First", "Second"]} once />)}</>,
};

/** Focus: four menus, the last of which opens once and says why. Elsewhere the run uses three buttons of one part, and here it uses them all. */
export const NotOfferedAgainPastTheLimit: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Fit": "asked once" } } },
  render: () => <>{["Size", "Colour", "Shape", "Fit"].map((label) => <ChoiceMenu key={label} label={label} choices={["First", "Second"]} once={label === "Fit"} />)}</>,
};

/** Focus: a menu that opens once and says why, after three choices of the same part on the page. */
export const NotOfferedAgainAfterOthers: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => (
    <>
      <div role="menu" aria-label="Always shown">
        {["Cut", "Copy", "Paste"].map((label) => <button key={label} type="button" role="menuitem">{label}</button>)}
      </div>
      <ChoiceMenu choices={["First", "Second"]} once />
    </>
  ),
};

/** Focus: three menus, the last of which offers everything again once its choices load, though its story says it does not. */
export const ThirdNotOfferedAgainOutlived: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Shape": "asked once" } } },
  render: () => <>{["Size", "Colour", "Shape"].map((label) => <ChoiceMenu key={label} label={label} choices={["First", "Second"]} slow={label === "Shape"} />)}</>,
};

/** Focus: a menu that opens once and says why, before as many buttons as one run uses, so the run ends with some unused and can't show whether that is so. */
export const NotOfferedAgainPastTheRun: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => (
    <>
      <ChoiceMenu choices={["First", "Second"]} once />
      {Array.from({ length: 60 }, (_, index) => <button key={index} type="button">Button {index + 1}</button>)}
    </>
  ),
};

/** Focus: a menu that offers everything again, though its story says it does not, before so many buttons that the run ends without opening it again. */
export const NotOfferedAgainBeforeTheRunEnds: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => (
    <>
      <ChoiceMenu choices={["First", "Second"]} />
      {Array.from({ length: 60 }, (_, index) => <button key={index} type="button">Button {index + 1}</button>)}
    </>
  ),
};

/** Focus: a menu whose first choice takes away its third, and which says why. The second is offered again. */
export const OneNotOfferedAgainForAReason: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the first choice uses up the third" } } },
  render: () => <ChoiceMenu choices={["First", "Second", "Third"]} takes="Third" />,
};

/** Focus: such a menu that doesn't say why. Something it left came back, so nothing is wrong with it. */
export const OneNotOfferedAgain: Story = { render: () => <ChoiceMenu choices={["First", "Second", "Third"]} takes="Third" /> };

/** A dialog that opens once: its checkbox leaves it open, and OK closes it for good, turning its button off too when `off`. */
function ConfirmedOnce({ off = false }: { off?: boolean }) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const after = useRef<HTMLButtonElement>(null);
  const close = () => {
    opener.current?.focus();
    setOpen(false);
  };
  const confirm = () => {
    setConfirmed(true);
    close();
    if (off) after.current?.focus();
  };
  return (
    <div onKeyDown={(event) => event.key === "Escape" && close()}>
      <button type="button" ref={opener} aria-haspopup="dialog" aria-expanded={open} disabled={off && confirmed} onClick={() => setOpen(!confirmed)}>Choose</button>
      {off ? <button type="button" ref={after}>Continue</button> : null}
      {open ? (
        <div role="dialog" aria-label="Choose" data-open="">
          <label><input type="checkbox" autoFocus /> Remember this</label>
          <button type="button" onClick={confirm}>OK</button>
        </div>
      ) : null}
    </div>
  );
}

/** Focus: such a dialog after two buttons, whose last button closes it for good, and which says why. */
export const NotOfferedAgainOnceConfirmed: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => (
    <>
      <button type="button">Back</button>
      <button type="button">Next</button>
      <ConfirmedOnce />
    </>
  ),
};

/** Focus: such a dialog whose last button turns off the button that opens it, and which says why. */
export const NotOfferedAgainTurnedOff: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => <ConfirmedOnce off />,
};

/** A menu whose second choice turns its button off for good, or takes it away with `goes`, in a dialog with `inDialog`, which Escape doesn't close with `stays`. */
function FinalSecond({ inDialog = false, stays = false, goes = false }: { inDialog?: boolean; stays?: boolean; goes?: boolean }) {
  const [ended, setEnded] = useState(false);
  const menu = <ChoiceMenu choices={["First", "Second", "Third"]} ends="Second" ended={ended} goes={goes} onEnd={() => setEnded(true)} />;
  return inDialog ? <DialogMenu stays={stays}>{menu}</DialogMenu> : menu;
}

/** Focus: a menu whose second choice turns its button off, so its third is never offered again. */
export const TurnedOffAfterChoice: Story = { render: () => <FinalSecond /> };

/** Focus: a menu whose second choice takes its button away, so its third is never offered again. */
export const RemovedAfterChoice: Story = { render: () => <FinalSecond goes /> };

/** Focus: a menu that offers the rest again after its first choice, and whose second turns its button off for good, which its story says. */
export const NotOfferedAgainAfterTheSecond: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the second choice is final" } } },
  render: () => <FinalSecond />,
};

/** Focus: the same menu in a dialog that stays open, so the walk opens the dialog again to look for what was left. */
export const NotOfferedAgainAfterTheSecondInDialog: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the second choice is final" } } },
  render: () => <FinalSecond inDialog />,
};

/** Focus: the same menu in a dialog that Escape doesn't close, where the run ends with the menu's button turned off in front of it. */
export const NotOfferedAgainInDialogThatStays: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the second choice is final" } } },
  render: () => <FinalSecond inDialog stays />,
};

/** Focus: the same menu beside another whose button has the same name and which offers everything each time. */
export const NotOfferedAgainBesideItsNamesake: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the second choice is final" } } },
  render: () => (
    <>
      <FinalSecond />
      <ChoiceMenu choices={["First", "Second"]} />
    </>
  ),
};

/** A dialog with a checkbox and no button, open from the start with `starts`. Escape closes it, except with `stays`. */
function CheckboxDialog({ stays = false, starts = false }: { stays?: boolean; starts?: boolean }) {
  const [open, setOpen] = useState(starts);
  const opener = useRef<HTMLButtonElement>(null);
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || stays) return;
    opener.current?.focus();
    setOpen(false);
  };
  return (
    <div onKeyDown={escape}>
      <button type="button" ref={opener} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>Open</button>
      {open ? (
        <div role="dialog" aria-label="Settings" data-open="">
          <label><input type="checkbox" autoFocus /> Remember this</label>
        </div>
      ) : null}
    </div>
  );
}

/** Focus: a menu that offers everything again, though its story says it does not, before a dialog that Escape doesn't close, where the run ends. */
export const NotOfferedAgainBehindDialog: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => (
    <>
      <ChoiceMenu choices={["First", "Second"]} />
      <CheckboxDialog stays />
    </>
  ),
};

/** Focus: a menu that opens once and says why, behind a dialog that is open from the start and that Escape doesn't close, so the run never reaches the menu. */
export const NotOfferedAgainPastDialog: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "asked once" } } },
  render: () => (
    <>
      <CheckboxDialog stays starts />
      <ChoiceMenu choices={["First", "Second"]} once />
    </>
  ),
};

/** Focus: a dialog that nothing in it closes, nor Escape, though its story says it isn't offered again after a choice. */
export const NotOfferedAgainStaysOpen: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Open": "asked once" } } },
  render: () => <CheckboxDialog stays />,
};

/** Focus: a menu whose story gives a reason under a name no control has, before a dialog that Escape doesn't close, where the run ends. */
export const NotOfferedAgainMisspeltPastDialog: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Chose": "asked once" } } },
  render: () => (
    <>
      <ChoiceMenu choices={["First", "Second"]} />
      <CheckboxDialog stays />
    </>
  ),
};

/** A dialog that Escape doesn't close at once: it asks first, a single time with `once`, or with `clears` empties the dialog's search box. */
function ReluctantDialog({ clears = false, once = false }: { clears?: boolean; once?: boolean }) {
  const asked = useRef(false);
  const [open, setOpen] = useState(false);
  const [asks, setAsks] = useState(false);
  const [text, setText] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) (asks ? keep : field).current?.focus();
  }, [open, asks]);
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    if (!clears && !(once && asked.current)) {
      asked.current = true;
      setAsks(!asks);
    } else if (clears && text !== "") setText("");
    else {
      opener.current?.focus();
      setOpen(false);
    }
  };
  return (
    <div onKeyDown={escape}>
      <button type="button" ref={opener} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>Edit</button>
      {open ? (
        <div role="dialog" aria-label="Edit" data-open="">
          <input ref={field} aria-label="Find" value={text} onChange={(event) => setText(event.target.value)} />
        </div>
      ) : null}
      {open && asks ? (
        <div role="alertdialog" aria-label="Discard changes?" data-open="">
          <button type="button" ref={keep} onClick={() => setAsks(false)}>Keep editing</button>
          <button type="button" onClick={() => setOpen(false)}>Discard</button>
        </div>
      ) : null}
    </div>
  );
}

/** Focus: a dialog that asks before Escape closes it, and whose question's second button hands focus nowhere. */
export const EscapeAsksFirstDropsFocus: Story = { render: () => <ReluctantDialog /> };

/** Focus: such a dialog that asks a single time, so its question's second button is never offered again. */
export const EscapeAsksOnce: Story = { render: () => <ReluctantDialog once /> };

/** Focus: a dialog whose first Escape only clears its search box, before a button on the page that hands focus nowhere. */
export const EscapeClearsFirstDropsFocus: Story = { render: () => <><ReluctantDialog clears /><SelfRemoving /></> };

/** Focus: a menu that offered the rest again after its first choice, and whose second is the last action the run takes, so nothing shows what follows it. */
export const NotOfferedAgainAtTheLimit: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Choose": "the second choice is final" } } },
  render: () => (
    <>
      {Array.from({ length: 56 }, (_, index) => <button key={index} type="button">Button {index + 1}</button>)}
      <ChoiceMenu choices={["First", "Second", "Third"]} />
    </>
  ),
};

/** Focus: a dialog with nothing in it that closes it, though its story says it isn't offered again after a choice. */
export const NotOfferedAgainNeverChosen: Story = {
  parameters: { conformance: { notOfferedAgain: { "unmarked/? Open": "asked once" } } },
  render: () => <CheckboxDialog />,
};

/** A dialog with a menu in it, both closed by each choice. The first choice brings another, which alone hands focus nowhere. */
function DialogOfChoices() {
  const [shown, setShown] = useState("");
  const [choices, setChoices] = useState(["First"]);
  const opener = useRef<HTMLButtonElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => (shown === "menu" ? first : choose).current?.focus(), [shown]);
  const close = () => {
    opener.current?.focus();
    setShown("");
  };
  const pick = (choice: string) => {
    setChoices(["First", "Brought"]);
    if (choice === "Brought") setShown("");
    else close();
  };
  return (
    <div onKeyDown={(event) => event.key === "Escape" && (shown === "menu" ? setShown("dialog") : close())}>
      <button type="button" ref={opener} aria-haspopup="dialog" aria-expanded={shown !== ""} onClick={() => setShown("dialog")}>Edit</button>
      {shown ? (
        <div role="dialog" aria-label="Edit" data-open="">
          <button type="button" ref={choose} aria-haspopup="menu" aria-expanded={shown === "menu"} onClick={() => setShown("menu")}>Choose</button>
          {shown === "menu" ? (
            <div role="menu" aria-label="Choices" data-open="">
              {choices.map((choice, index) => <button key={choice} type="button" role="menuitem" ref={index === 0 ? first : undefined} onClick={() => pick(choice)}>{choice}</button>)}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Focus: a choice that closes its menu and the dialog around it, leaves nothing unused, and brings a choice that drops focus. */
export const ChoiceBringsFocusDropInDialog: Story = { render: () => <DialogOfChoices /> };

/** A menu whose choices each close it and open a dialog. With `slow` its choices load each time it opens again; with `covers`, Cancel lays a sheet over its button; with `spent`, it no longer lists Delete once that was cancelled, or lists it turned off with "off". */
function MenuOfDialogs({ slow = false, covers = false, spent = false }: { slow?: boolean; covers?: boolean; spent?: boolean | "off" }) {
  const [shown, setShown] = useState("");
  const [loaded, setLoaded] = useState(true);
  const [covered, setCovered] = useState(false);
  const [listed, setListed] = useState(true);
  const opener = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), [shown, loaded]);
  useEffect(() => {
    if (!slow || shown !== "menu") return;
    const answer = setTimeout(() => setLoaded(true), 600);
    return () => {
      clearTimeout(answer);
      setLoaded(false);
    };
  }, [slow, shown]);
  const close = () => {
    opener.current?.focus();
    setShown("");
  };
  const cancel = () => {
    if (covers) setCovered(true);
    if (spent && shown === "delete") setListed(false);
    close();
  };
  return (
    <div onKeyDown={(event) => event.key === "Escape" && close()}>
      <button type="button" ref={opener} aria-haspopup="menu" aria-expanded={shown === "menu"} onClick={() => setShown("menu")}>
        Actions
      </button>
      {shown === "menu" ? (
        <div role="menu" aria-label="Actions" data-open="">
          {loaded ? <button type="button" role="menuitem" ref={first} onClick={() => setShown("rename")}>Rename</button> : null}
          {loaded && (listed || spent === "off") ? <button type="button" role="menuitem" disabled={!listed} onClick={() => setShown("delete")}>Delete</button> : null}
        </div>
      ) : null}
      {shown === "rename" || shown === "delete" ? (
        <div role="dialog" aria-label={shown} data-open="" key={shown}>
          <button type="button" ref={first} onClick={cancel} data-ouro-control="broken" data-ouro-part={`cancel-${shown}`}>Cancel</button>
          <button type="button" onClick={() => (shown === "delete" ? setShown("") : close())}>Confirm {shown}</button>
        </div>
      ) : null}
      {covered ? <div style={{ position: "fixed", inset: 0 }} /> : null}
    </div>
  );
}

/** Focus: a menu whose two choices each open a dialog, where only the second one's confirmation hands focus nowhere. */
export const RepeatedPressDropsFocus: Story = { render: () => <MenuOfDialogs /> };

/** Focus: the same, in a menu whose choices load each time it opens again. */
export const SlowWayBackDropsFocus: Story = { render: () => <MenuOfDialogs slow /> };

/** Focus: a dialog that lays a sheet over the menu's button as it is cancelled, so its other button can't be reached again. */
export const WayBackCovered: Story = { render: () => <MenuOfDialogs covers /> };

/** Focus: a menu that no longer lists the choice that leads to a dialog's other button. */
export const WayBackGone: Story = { render: () => <MenuOfDialogs spent /> };

/** Focus: a menu that lists the choice that leads to a dialog's other button, but turned off. */
export const WayBackTurnedOff: Story = { render: () => <MenuOfDialogs spent="off" /> };

/** Focus: such a menu with nothing wrong, after so many buttons that the run's last action is one on the way back. */
export const WayBackAtTheLimit: Story = {
  render: () => (
    <>
      {Array.from({ length: 47 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

/** A dialog in a wrapper that is open too, whose list goes, or comes, when a button in it is pressed. With `closes` each herb closes it, and the second hands focus nowhere. */
function ListDialog({ joins = false, closes = false }: { joins?: boolean; closes?: boolean }) {
  const [open, setOpen] = useState(false);
  const [listed, setListed] = useState(!joins);
  const opener = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) first.current?.focus();
  }, [open, listed]);
  const close = () => {
    opener.current?.focus();
    setOpen(false);
  };
  return (
    <div>
      <button type="button" ref={opener} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        Pick
      </button>
      {open ? (
        <div data-open="" style={{ position: "fixed", inset: 0 }} onKeyDown={(event) => event.key === "Escape" && close()}>
          <div role="dialog" aria-label="Pick" data-open="">
            {listed ? (
              <div role="listbox" aria-label="Herbs">
                <button type="button" role="option" aria-selected={false} ref={first} onClick={() => (closes ? close() : !joins && setListed(false))}>Basil</button>
                {closes ? <button type="button" role="option" aria-selected={false} onClick={() => setOpen(false)}>Sage</button> : null}
              </div>
            ) : (
              <button type="button" ref={first} onClick={() => joins && setListed(true)}>{joins ? "Show" : "Done"}</button>
            )}
          </div>
        </div>
      ) : null}
      <SelfRemoving />
    </div>
  );
}

/** Focus: a dialog whose list becomes a button, before a button on the page that hands focus nowhere. */
export const ListLeavesDialogDropsFocus: Story = { render: () => <ListDialog /> };

/** Focus: a dialog whose list appears after it opens, before a button on the page that hands focus nowhere. */
export const ListJoinsDialogDropsFocus: Story = { render: () => <ListDialog joins /> };

/** Focus: such a dialog that each herb closes, whose second alone hands focus nowhere. The run opens it again only if it takes the wrapper, once the list is in it, for the same popup. */
export const ListJoinsDialogChoiceDropsFocus: Story = { render: () => <ListDialog joins closes /> };

function HerbField({ initial = "", herbs = ["Basil", "Sage"], drops = "Sage" }: { initial?: string; herbs?: string[]; drops?: string }) {
  const [text, setText] = useState(initial);
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const found = herbs.filter((herb) => herb.toLowerCase().includes(text.toLowerCase()));
  const choose = (herb: string) => {
    setText(herb);
    setOpen(false);
    if (herb !== drops) field.current?.focus();
  };
  return (
    <div onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <input
        ref={field}
        role="combobox"
        aria-label="Herb"
        aria-expanded={open}
        aria-controls="broken-herbs"
        value={text}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
        }}
      />
      {open && found.length > 0 ? (
        <div data-open="">
          <div role="listbox" id="broken-herbs" aria-label="Herbs">
            {found.map((herb) => (
              <button key={herb} type="button" role="option" aria-selected={herb === text} onClick={() => choose(herb)}>
                {herb}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Focus: a text field whose choice fills it and closes its list, and whose second choice alone hands focus nowhere. */
export const FieldChoiceDropsFocus: Story = { render: () => <HerbField /> };

/** Focus: the same field, holding a choice from the start: text added to it matches none. */
export const PrefilledFieldDropsFocus: Story = { render: () => <HerbField initial="Basil" /> };

/** Focus: a field holding its only choice, which the letter the run types is not in. */
export const PrefilledFieldNoMatchDropsFocus: Story = { render: () => <HerbField initial="Mint" herbs={["Mint"]} drops="Mint" /> };

function DialogMenu({ children, stays = false }: { children: ReactNode; stays?: boolean }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || stays) return;
    opener.current?.focus();
    setOpen(false);
  };
  return (
    <div>
      <button type="button" ref={opener} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        Open
      </button>
      {open ? (
        <div role="dialog" aria-label="Settings" data-open="" onKeyDown={escape}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** Focus: a menu inside a dialog, whose second choice alone hands focus nowhere. */
export const DialogMenuDropsFocus: Story = { render: () => <DialogMenu><ChoiceMenu choices={["First", "Second"]} drops="Second" /></DialogMenu> };

function Submenu() {
  const [level, setLevel] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    (level === 2 ? more : opener).current?.focus();
    setLevel(level - 1);
  };
  return (
    <div>
      <button type="button" ref={opener} aria-haspopup="menu" aria-expanded={level > 0} onClick={() => setLevel(1)}>
        Open
      </button>
      {level > 0 ? (
        <div role="menu" aria-label="Actions" data-open="" onKeyDown={escape}>
          <button type="button" role="menuitem" ref={more} autoFocus aria-haspopup="menu" aria-expanded={level > 1} onClick={() => setLevel(2)}>
            More
          </button>
        </div>
      ) : null}
      {level > 1 ? (
        <div role="menu" aria-label="More actions" data-open="" onKeyDown={escape}>
          <button type="button" role="menuitem" autoFocus>
            Deep
          </button>
        </div>
      ) : null}
      <SelfRemoving />
    </div>
  );
}

/** Focus: a menu that opens another, before a button on the page that removes itself and hands focus nowhere. */
export const PastSubmenuDropsFocus: Story = { render: () => <Submenu /> };

/** Messages: one button prints the message the story declares, and another prints one it does not. */
export const MessageNotDeclared: Story = {
  parameters: { conformance: { logs: { Expected: "As declared" } } },
  render: () => (
    <div>
      <button type="button" onClick={() => console.warn("As declared")}>Expected</button>
      <button type="button" onClick={() => console.warn("Something else")}>Other</button>
    </div>
  ),
};

/** Messages: a story declares a message its button never prints. */
export const DeclaredMessageNotPrinted: Story = {
  parameters: { conformance: { logs: { Quiet: "Never printed" } } },
  render: () => <button type="button">Quiet</button>,
};

function LateAnswer() {
  const [state, setState] = useState<"idle" | "busy" | "gone">("idle");
  useEffect(() => {
    if (state !== "busy") return;
    const answer = setTimeout(() => setState("gone"), 800);
    return () => clearTimeout(answer);
  }, [state]);
  return state === "gone" ? <p>Deleted.</p> : <button type="button" aria-busy={state === "busy"} onClick={() => setState("busy")}>Delete</button>;
}

/** Focus: a button that is busy until its answer arrives, then goes and hands focus nowhere. */
export const LateAnswerDropsFocus: Story = { render: () => <LateAnswer /> };

function TwoRegions({ afterMs }: { afterMs?: number }) {
  const [saved, setSaved] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => (afterMs === undefined ? setSaved(true) : setTimeout(() => setSaved(true), afterMs))}>Save</button>
      <p role="status">{saved ? "Saved" : ""}</p>
      <p aria-live="polite">{saved ? "Saved" : ""}</p>
    </div>
  );
}

/** Announcements: one press announces the same text in two live regions. */
export const SameTextTwoRegions: Story = { render: () => <TwoRegions /> };

/** Announcements: the same text in two live regions, once the person pauses after the press. */
export const SameTextTwoRegionsLate: Story = { render: () => <TwoRegions afterMs={AFTER_ACTION_MS} /> };

function OwnAnnouncer() {
  const [saved, setSaved] = useState(false);
  const save = () => {
    setSaved(true);
    announceIndependent("Saved");
  };
  return (
    <div>
      <button type="button" onClick={() => announce("Ready")}>Get ready</button>
      <button type="button" onClick={() => setTimeout(save, AFTER_ACTION_MS)}>Save</button>
      <p role="status">{saved ? "Saved" : ""}</p>
    </div>
  );
}

/** Announcements: the same text once the person pauses, in a live region and in an announcer of the message's own, written a moment later. The shared announcer already has text by then. */
export const SameTextOwnAnnouncerLate: Story = { render: () => <OwnAnnouncer /> };

// One formatter per options, made in whatever locale the page had when it was first asked for,
// as a library that caches `Intl.NumberFormat` at module level does.
const formatters = new Map<string, Intl.NumberFormat>();
function format(value: number, options: Intl.NumberFormatOptions): string {
  const key = JSON.stringify(options);
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, options);
    formatters.set(key, formatter);
  }
  return formatter.format(value);
}

/** Hydration: a number formatted in the page's locale through a module-level formatter cache. */
export const CachedFormatter: Story = { render: () => <p>{format(1234.5, { maximumFractionDigits: 1 })}</p> };

/** Right to left: a part placed at `left: 100%` of a box at the inline start, past the viewport's right edge in a right-to-left page. */
export const LeftFull: Story = {
  render: () => (
    <div style={{ position: "relative", width: 160, height: 40 }}>
      <span style={{ position: "absolute", left: "100%", top: 0, width: 160, height: 16, background: "currentColor" }} />
    </div>
  ),
};

const styles = `
.broken-shadow-focus { border: 1px solid GrayText; outline: none; background: transparent; padding: 4px 8px; }
.broken-shadow-focus:focus-visible { box-shadow: 0 0 0 3px royalblue; }
.broken-fill-edge { border: 0; background: #334; color: white; padding: 4px 8px; }
.broken-fill-edge:focus-visible { outline: 2px solid; }
`;

/** Forced colours: a focus ring drawn only with a box shadow, which forced colours drop. */
export const ShadowFocusRing: Story = {
  render: () => (
    <div>
      <style>{styles}</style>
      <button type="button" className="broken-shadow-focus">Shadow focus</button>
    </div>
  ),
};

/** Forced colours: a button whose only edge is its fill, which forced colours drop. */
export const FillOnlyEdge: Story = {
  render: () => (
    <div>
      <style>{styles}</style>
      <button type="button" className="broken-fill-edge">Fill edge</button>
    </div>
  ),
};

const pairStyles = `
.broken-pair-outline, .broken-pair-shadow { border: 1px solid GrayText; outline: none; background: transparent; padding: 4px 8px; }
.broken-pair-outline:focus-visible { outline: 2px solid; outline-offset: 2px; }
.broken-pair-shadow:focus-visible { box-shadow: 0 0 0 3px royalblue; }
`;

/**
 * Forced colours: two buttons of one component, the first with an outline focus ring and the
 * second with a ring drawn only with a box shadow. Focus moving from the first to the second takes
 * the first's ring away, which is no cue on the second.
 */
export const SiblingShadowFocus: Story = {
  render: () => (
    <div data-ouro="broken-pair">
      <style>{pairStyles}</style>
      <button type="button" className="broken-pair-outline">Outline</button>
      <button type="button" className="broken-pair-shadow">Shadow</button>
    </div>
  ),
};

/**
 * Forced colours: two parts of one component, where the second refuses focus: its focus handler
 * sends focus to the first, another part. When the first already has focus, focus never moves;
 * from outside, it lands on a part that is not the second's kind. Neither is a redirect (as
 * OtpField's slot sends focus on to another slot), and the second never shows a cue.
 */
export const FocusRefused: Story = {
  render: () => (
    <div data-ouro="broken-refuse">
      <style>{pairStyles}</style>
      <button type="button" className="broken-pair-outline broken-refuse-first" data-ouro-control="broken-refuse" data-ouro-part="first">
        Takes focus
      </button>
      <button
        type="button"
        className="broken-pair-outline"
        data-ouro-control="broken-refuse"
        data-ouro-part="second"
        onFocus={(event) => event.currentTarget.parentElement?.querySelector<HTMLElement>(".broken-refuse-first")?.focus()}
      >
        Refuses focus
      </button>
    </div>
  ),
};

const loneStyles = `
.broken-lone { border: 1px solid; padding: 4px 8px; }
.broken-lone[data-highlighted] { background: royalblue; color: white; }
`;

/**
 * Forced colours: the only option of a list, highlighted from the start, with a border at rest
 * and a highlight drawn only with a fill, which forced colours drop.
 */
export const LoneFillHighlight: Story = {
  render: () => (
    <div role="listbox" aria-label="Lone">
      <style>{loneStyles}</style>
      <div role="option" aria-selected="false" className="broken-lone" data-highlighted="">
        Only option
      </div>
    </div>
  ),
};

const wrapStyles = `
.broken-wrap { display: inline-block; padding: 2px; }
.broken-wrap:has(:focus-visible) { outline: 2px solid; outline-offset: 2px; }
.broken-wrap-button, .broken-wrap-shadow { border: 1px solid GrayText; outline: none; background: transparent; padding: 4px 8px; }
.broken-wrap-shadow:focus-visible { box-shadow: 0 0 0 3px royalblue; }
`;

function WrappedRing() {
  const [open, setOpen] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) first.current?.focus({ focusVisible: true } as FocusOptions);
  }, [open]);
  return (
    <div>
      <style>{pairStyles + wrapStyles}</style>
      <button type="button" className="broken-pair-outline" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        Open
      </button>
      {open ? (
        <div role="dialog" aria-label="Wrapped" data-open="" onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
          <div data-ouro="broken-wrapped">
            <span className="broken-wrap">
              <button type="button" ref={first} className="broken-wrap-button">
                Wrapped
              </button>
            </span>
            <button type="button" className="broken-wrap-shadow">
              Shadow
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Forced colours: an overlay that opens with focus inside it, on a button whose ring its wrapper
 * draws (`:has(:focus-visible)`, as a card or a slider thumb's wrapper does), next to a button
 * whose ring is only a box shadow, which forced colours drop. Focus moving to the second takes the
 * wrapper's ring away, which is no cue on the second.
 */
export const WrapperRingThenShadow: Story = { render: () => <WrappedRing /> };

/** Density: an icon sized by the spacing scale (`calc(var(--spacing) * 4)`, what `size-4` compiles to), so a compact app shrinks it. */
export const SpacingSizedIcon: Story = {
  render: () => (
    <div data-ouro="broken">
      <svg aria-hidden="true" viewBox="0 0 16 16" style={{ width: "calc(var(--spacing) * 4)", height: "calc(var(--spacing) * 4)" }}>
        <path d="M2 8h12" stroke="currentColor" />
      </svg>
    </div>
  ),
};

export const WayBackAt44: Story = {
  render: () => (
    <>
      {Array.from({ length: 44 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt45: Story = {
  render: () => (
    <>
      {Array.from({ length: 45 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt46: Story = {
  render: () => (
    <>
      {Array.from({ length: 46 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt47: Story = {
  render: () => (
    <>
      {Array.from({ length: 47 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt48: Story = {
  render: () => (
    <>
      {Array.from({ length: 48 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt49: Story = {
  render: () => (
    <>
      {Array.from({ length: 49 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt50: Story = {
  render: () => (
    <>
      {Array.from({ length: 50 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt51: Story = {
  render: () => (
    <>
      {Array.from({ length: 51 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt52: Story = {
  render: () => (
    <>
      {Array.from({ length: 52 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt53: Story = {
  render: () => (
    <>
      {Array.from({ length: 53 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt54: Story = {
  render: () => (
    <>
      {Array.from({ length: 54 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt55: Story = {
  render: () => (
    <>
      {Array.from({ length: 55 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt56: Story = {
  render: () => (
    <>
      {Array.from({ length: 56 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt57: Story = {
  render: () => (
    <>
      {Array.from({ length: 57 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt58: Story = {
  render: () => (
    <>
      {Array.from({ length: 58 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};

export const WayBackAt59: Story = {
  render: () => (
    <>
      {Array.from({ length: 59 }, (_, index) => <button key={index} type="button" data-ouro-control="broken" data-ouro-part={`part-${index}`}>Button {index + 1}</button>)}
      <MenuOfDialogs />
    </>
  ),
};
