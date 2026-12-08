export { updateStates, stateInfo, root, updateSurfaceAx, allowedUpdateActions, describeUpdate, readUpdateProjection };
export type { UpdateState, UpdateAction, UpdateSnapshot, UpdateProjection };

import { defineComponentAx } from "@/registry/ouro/ax/component";

// The export list comes first because the shadcn CLI drops comments before a file's
// first statement.

/** The states of Ouro's release-update model, in Swift's `ReleaseUpdateStateKind` order. */
const updateStates = ["notChecked", "checking", "current", "updateAvailable", "installing", "readyToRelaunch", "installed", "unavailable", "failed"] as const;
type UpdateState = (typeof updateStates)[number];

/** A state's label, badge tone and bar, as Swift's `ReleaseUpdateViewState` has them. */
const stateInfo: Readonly<Record<UpdateState, { label: string; tone: "secondary" | "success" | "warning" | "destructive"; progress: boolean; wash: string }>> = {
  notChecked: { label: "Not Checked", tone: "secondary", progress: false, wash: "" },
  checking: { label: "Checking", tone: "secondary", progress: true, wash: "" },
  current: { label: "Current", tone: "success", progress: false, wash: "" },
  updateAvailable: { label: "Available", tone: "warning", progress: false, wash: "bg-[color-mix(in_oklab,var(--warning)_8%,var(--card))]" },
  installing: { label: "Installing", tone: "secondary", progress: true, wash: "" },
  readyToRelaunch: { label: "Ready", tone: "warning", progress: false, wash: "bg-[color-mix(in_oklab,var(--warning)_8%,var(--card))]" },
  installed: { label: "Installed", tone: "success", progress: false, wash: "" },
  unavailable: { label: "Unavailable", tone: "secondary", progress: false, wash: "" },
  failed: { label: "Failed", tone: "destructive", progress: false, wash: "bg-[color-mix(in_oklab,var(--destructive)_8%,var(--card))]" },
};

/** Root classes by presentation. */
const root = {
  inline: "grid gap-3 text-sm text-foreground",
  window: "grid max-w-sm gap-2 p-4 text-sm text-foreground",
  prominent: "flex flex-wrap items-start gap-x-3 gap-y-2 rounded-ouro-xl border border-border bg-card px-4 py-3 text-sm text-card-foreground ring-1 ring-border/60",
} as const;

/** An action the surface can offer, named as its callbacks are: `check`, `download`, `relaunch`, `goBack`. */
type UpdateAction = "check" | "download" | "relaunch" | "goBack";

/**
 * UpdateSurface's agent side, declared with Ouro AX's `defineComponentAx`. An agent may read the update's state and
 * check for updates. Download, relaunch and going back change the person's installed app, so they are the person's:
 * no agent door offers them.
 *
 * @example
 * updateSurfaceAx.reads.map((read) => read.id); // ["update"]
 */
const updateSurfaceAx = defineComponentAx({
  component: "UpdateSurface",
  reads: [
    {
      id: "update",
      summary: "The app's update state, versions, progress, What's New and which actions are allowed now.",
      fields: ["state", "current", "version", "progress", "message", "whatsNew", "back", "actions"],
      consent: "none",
    },
  ],
  actions: [
    { id: "check", summary: "Check for a new version.", effect: "private", agent: true },
    { id: "download", summary: "Download and install the available update.", effect: "private", personOnly: "You can't install an update for the person; only they can." },
    { id: "relaunch", summary: "Restart the app to finish the update.", effect: "private", personOnly: "You can't restart the person's app; only they can." },
    { id: "go-back", summary: "Go back to the earlier version.", effect: "private", personOnly: "You can't roll the person's app back; only they can." },
  ],
});

/** The actions a state offers, by the rule the buttons follow. */
function allowedUpdateActions(state: UpdateState, hasBack = false): UpdateAction[] {
  const out: UpdateAction[] = [];
  if (state === "notChecked" || state === "current" || state === "installed" || state === "failed") out.push("check");
  if (state === "updateAvailable") out.push("download");
  if (state === "readyToRelaunch") out.push("relaunch");
  if (hasBack && state !== "installing") out.push("goBack");
  return out;
}

/** The surface's state as data, for an agent: the same names and fields the person sees, plus the allowed actions. */
interface UpdateSnapshot {
  state: UpdateState;
  label: string;
  current?: string;
  version?: string;
  progress?: number | null;
  message?: string;
  whatsNew?: { version?: string; text: string };
  back?: { version: string };
  actions: UpdateAction[];
}

/**
 * Reads an update's state as an `UpdateSnapshot`: the state name, versions, `progress` (a fraction,
 * or null when indeterminate), What's New, the earlier version and the actions
 * allowed now.
 *
 * @example
 * describeUpdate({ state: "updateAvailable", version: "1.4" }).actions; // ["download"]
 */
function describeUpdate(input: Omit<UpdateSnapshot, "label" | "actions" | "progress"> & { progress?: number | undefined }): UpdateSnapshot {
  const info = stateInfo[input.state] ?? stateInfo.notChecked;
  const state = (stateInfo[input.state] ? input.state : "notChecked") as UpdateState;
  const { progress, ...rest } = input;
  const snap: UpdateSnapshot = { ...rest, state, label: info.label, actions: allowedUpdateActions(state, input.back !== undefined) };
  if (info.progress) snap.progress = state === "checking" ? null : (progress ?? null);
  return snap;
}

/** An app's own projection of its update: top-level fields, and a `surface` naming the state and the actions it offers. */
interface UpdateProjection {
  version?: string;
  current?: string;
  message?: string;
  whatsNew?: { version?: string; text: string };
  back?: { version: string };
  progress?: number;
  surface: { state: string; actions: { name: string; by?: "anyone" | "person"; command?: string }[] };
}

/**
 * Reads an app's update projection as an `UpdateSnapshot`. The state comes from `surface.state` and the actions
 * from `surface.actions`, so an updater that leaves out `checking`, `installing`, `progress` or `download` can still be read.
 *
 * @example
 * readUpdateProjection({ surface: { state: "current", actions: [{ name: "check", by: "anyone" }] } }).actions; // ["check"]
 */
function readUpdateProjection(projection: UpdateProjection): UpdateSnapshot {
  const { surface, ...rest } = projection;
  const snap = describeUpdate({ ...rest, state: surface.state as UpdateState });
  const names: Record<string, UpdateAction> = { check: "check", download: "download", relaunch: "relaunch", goBack: "goBack", "go-back": "goBack" };
  snap.actions = surface.actions.flatMap((action) => (names[action.name] ? [names[action.name] as UpdateAction] : []));
  return snap;
}
