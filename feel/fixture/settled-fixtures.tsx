import { useState, type ComponentType } from "react";

// Two made-up components for the settled-stillness check's own test (scripts/feel-settled.test.mjs): one whose group opens with a
// transition and then snaps 16 px once the transition has ended, as a consuming app's sidebar group did, and one that opens and stays put.

function Group({ snap }: { snap: boolean }) {
  const [open, setOpen] = useState(false);
  const [snapped, setSnapped] = useState(false);
  return (
    <div style={{ padding: 24 }}>
      <button
        type="button"
        data-ouro-control="fixture"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        style={{ display: "block", marginBottom: snapped ? 16 : 0 }}
      >
        Group
      </button>
      <div
        data-testid="group"
        onTransitionEnd={() => snap && setTimeout(() => setSnapped(true), 60)}
        style={{ height: open ? 120 : 0, overflow: "hidden", transition: "height 120ms ease-out", background: "#ccc" }}
      >
        Items
      </div>
      <p>Below the group</p>
    </div>
  );
}

/** The made-up stories, by the name the check runs them under. */
export const fixtures: Record<string, ComponentType> = {
  "feel-fixture/Snaps": () => <Group snap />,
  "feel-fixture/Settles": () => <Group snap={false} />,
};
