import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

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

/** A menu that every choice closes, handing focus back to its button except after `drops`; `brings` joins it once "First" is chosen, and with `once` it opens a single time. */
function ChoiceMenu({ choices, brings = [], drops, once = false }: { choices: string[]; brings?: string[]; drops?: string; once?: boolean }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(choices);
  const opener = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const press = () => {
    if (once && opened.current) return;
    opened.current = true;
    setOpen(true);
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
    if (choice === "First") setShown([...choices, ...brings]);
    if (choice === drops) setOpen(false);
    else close();
  };
  return (
    <div>
      <button type="button" ref={opener} aria-haspopup="menu" aria-expanded={open} onClick={press}>
        Choose
      </button>
      {open ? (
        <div role="menu" aria-label="Choices" data-open="" onKeyDown={escape}>
          {shown.map((choice, index) => (
            <button key={choice} type="button" role="menuitem" autoFocus={index === 0} onClick={() => choose(choice)}>
              {choice}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Focus: a menu that closes on each choice, and whose second choice alone hands focus nowhere. */
export const SecondChoiceDropsFocus: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} drops="Second" /> };

/** Focus: a menu whose first choice brings another, which alone hands focus nowhere. */
export const ChoiceBringsFocusDrop: Story = { render: () => <ChoiceMenu choices={["First"]} brings={["Brought"]} drops="Brought" /> };

/** Focus: a menu whose first choice closes it for good, so its second is never offered again. */
export const ChoicesNotOfferedAgain: Story = { render: () => <ChoiceMenu choices={["First", "Second"]} once /> };

const herbs = ["Basil", "Sage"];

function HerbField() {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const found = herbs.filter((herb) => herb.toLowerCase().includes(text.toLowerCase()));
  const choose = (herb: string) => {
    setText(herb);
    setOpen(false);
    if (herb !== "Sage") field.current?.focus();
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

function DialogMenu() {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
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
          <ChoiceMenu choices={["First", "Second"]} drops="Second" />
        </div>
      ) : null}
    </div>
  );
}

/** Focus: a menu inside a dialog, whose second choice alone hands focus nowhere. */
export const DialogMenuDropsFocus: Story = { render: () => <DialogMenu /> };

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

function TwoRegions() {
  const [saved, setSaved] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setSaved(true)}>Save</button>
      <p role="status">{saved ? "Saved" : ""}</p>
      <p aria-live="polite">{saved ? "Saved" : ""}</p>
    </div>
  );
}

/** Announcements: one press announces the same text in two live regions. */
export const SameTextTwoRegions: Story = { render: () => <TwoRegions /> };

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
