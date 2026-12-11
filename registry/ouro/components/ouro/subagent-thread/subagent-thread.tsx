"use client";

import { useId, type JSX, type ReactNode, type Ref } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Spinner } from "@/registry/ouro/components/ouro/spinner/spinner";
import {
  bodyClass,
  metaClass,
  nameClass,
  noteClass,
  rowClass,
  statusCellClass,
  stepsWords,
  subagentStatusFix,
  taskClass,
} from "@/registry/ouro/components/ouro/subagent-thread/subagent-thread-styles";
import { formatDuration, statusIconTone, statusLabels, statusWords, type ToolCallStatus } from "@/registry/ouro/components/ouro/tool-call/tool-call-styles";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** Props for {@link SubagentThread}. */
export interface SubagentThreadProps {
  /** Who the agent handed the work to, as the person knows them: "Research helper". */
  name: ReactNode;
  /** What they were asked to do, in a few words: "Find three weeknight dinners". */
  task: ReactNode;
  /**
   * Where their work stands, as a ToolCall's does. `running` shows a spinner; `done` a tick; `failed` a cross and
   * "Failed"; `waiting` (for the person, such as for their permission) a clock and "Waiting for you".
   */
  status: ToolCallStatus | (string & { 'Use "running", "done", "failed" or "waiting"': never });
  /** What they are doing right now, shown while they run or wait: "Reading recipes/roast.md". */
  latest?: ReactNode;
  /** What came of it, shown once they are done or have failed: "Found three weeknight dinners." */
  summary?: ReactNode;
  /** How many steps they have taken so far, such as tool calls: "12 steps". */
  steps?: number | undefined;
  /** How long they have worked, in seconds, shown short: "1m 4s". */
  duration?: number | undefined;
  /**
   * Called when the person presses Open thread: open the helper's thread in your `ThreadRail` beside the conversation.
   * The button shows only when you pass it.
   */
  onOpen?: (() => void) | undefined;
  /** Whether their thread is open now: the button is filled, and says so to a screen reader (`aria-expanded`). */
  open?: boolean | undefined;
  /** The `id` of the `ThreadRail` this button opens: the button points at it (`aria-controls`) while `open`, so a screen reader and Ouro Feel know the rail is its panel. */
  controls?: string | undefined;
  /** The button's label. A screen reader hears it with the helper's name: "Open thread for Research helper". @default "Open thread" */
  openLabel?: string | undefined;
  /** Layout only: margins, width (`mt-1`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;

  /** Not a prop. Who did the work is `name`: `<SubagentThread name="Research helper">`. */
  agent?: { 'Use <SubagentThread name="Research helper">': never };
  /** Not a prop. What they were asked is `task`: `<SubagentThread task="Find three dinners">`. */
  title?: { 'Use <SubagentThread task="Find three dinners">': never };
  /** Not a prop. What they were asked is `task`: `<SubagentThread task="Find three dinners">`. */
  description?: { 'Use <SubagentThread task="Find three dinners">': never };
  /** Not a prop. What came of it is `summary`: `<SubagentThread summary="Found three">`. */
  result?: { 'Use <SubagentThread summary="Found three">': never };
  /** Not a prop. Where the work stands is `status`: `<SubagentThread status="running">`. */
  state?: { 'Use <SubagentThread status="running">': never };
  /** Not a prop. The button calls `onOpen`: `<SubagentThread onOpen={openThread}>`. */
  onClick?: { 'Use <SubagentThread onOpen={openThread}>': never };
}

/**
 * A piece of work your agent handed to a helper agent, as a row in the conversation: who, what for, and where it
 * stands, with what they are doing now while they run and what came of it once they finish, how many steps they took
 * and for how long. Open thread opens everything they did in your `ThreadRail`, inside `ThreadLayout`, which gives
 * focus back to the button when the thread closes. A helper waiting for the person says "Waiting for you"; put the
 * `PermissionPrompt` or `PlanApproval` they wait on in their thread. Status is said in words, not only by colour, and
 * a screen reader hears it with the row's name.
 *
 * Use `ToolCall` instead for one call to a tool, and `ToolCallGroup` for several in a row. Use `AgentPresence`
 * instead for agents listening on the person's behalf outside a conversation.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/subagent-thread
 *
 * @example
 * <ThreadLayout
 *   conversation={<SubagentThread name="Research helper" task="Find three weeknight dinners" status="running" latest="Reading recipes/roast.md" steps={4} duration={38} onOpen={() => setOpen(true)} open={open} />}
 *   thread={open ? <ThreadRail label="Research helper's thread" title="Research helper" onClose={() => setOpen(false)}>{calls}</ThreadRail> : null}
 * />
 * @claim "who, what for, and where it stands" registry/ouro/components/ouro/subagent-thread/subagent-thread.test.tsx verify:testExists(registry/ouro/components/ouro/subagent-thread/subagent-thread.test.tsx::SubagentThread > shows who, what for and where it stands, with what they do now while running and what came of it once done)
 * @claim "Open thread opens everything they did" registry/ouro/components/ouro/subagent-thread/subagent-thread.test.tsx verify:testExists(registry/ouro/components/ouro/subagent-thread/subagent-thread.test.tsx::SubagentThread > opens the thread in a ThreadLayout, and focus comes back to Open thread when it closes)
 * @claim "Status is said in words" registry/ouro/components/ouro/subagent-thread/subagent-thread.test.tsx verify:testExists(registry/ouro/components/ouro/subagent-thread/subagent-thread.test.tsx::SubagentThread > says each status in words, shows Failed and Waiting for you, and names the row with it)
 */
export function SubagentThread(props: SubagentThreadProps): JSX.Element {
  const {
    name,
    task,
    status: statusProp,
    latest,
    summary,
    steps,
    duration,
    onOpen,
    open,
    controls,
    openLabel = "Open thread",
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    agent,
    title,
    description,
    result,
    state,
    onClick,
  } = props;
  // A status that is not one of SubagentThread's (a type error) renders as done and names the fix in development.
  const status: ToolCallStatus = Object.hasOwn(statusLabels, statusProp) ? (statusProp as ToolCallStatus) : "done";
  useAppearanceClassNameCheck(
    "SubagentThread",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; SubagentThread sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "SubagentThread",
    process.env.NODE_ENV !== "production"
      ? () => [
          status !== statusProp && [`status="${String(statusProp)}" is not a status; use "running", "done", "failed" or "waiting"`, subagentStatusFix(String(statusProp))],
          state !== undefined && ["state is not a prop; where the work stands is status", subagentStatusFix(String(state))],
          agent !== undefined && ["agent is not a prop; who did the work is name", '<SubagentThread name="Research helper">'],
          title !== undefined && ["title is not a prop; what they were asked is task", '<SubagentThread task="Find three dinners">'],
          description !== undefined && ["description is not a prop; what they were asked is task", '<SubagentThread task="Find three dinners">'],
          result !== undefined && ["result is not a prop; what came of it is summary", '<SubagentThread summary="Found three">'],
          onClick !== undefined && ["onClick is not a prop; the button calls onOpen", "<SubagentThread onOpen={openThread}>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const headingId = useId();
  const finished = status === "done" || status === "failed";
  const note = finished ? summary : latest;
  const words = statusWords[status];
  const meta = [stepsWords(steps), formatDuration(duration)].filter((part) => part !== undefined).join(" · ");
  return (
    <article ref={ref} data-ouro="subagent-thread" data-slot="subagent-thread" data-status={status} aria-labelledby={headingId} className={cn(rowClass, className)}>
      <span data-slot="subagent-thread-status-cell" className={statusCellClass}>
        <StatusIcon status={status} />
      </span>
      <div data-slot="subagent-thread-body" className={bodyClass}>
        <p id={headingId} data-slot="subagent-thread-heading" className="m-0 min-w-0">
          <span data-slot="subagent-thread-name" className={nameClass}>
            {name}
          </span>{" "}
          <span data-slot="subagent-thread-task" className={taskClass}>
            {task}
          </span>
          <span data-slot="subagent-thread-status-label" className="sr-only">{`, ${statusLabels[status]}`}</span>
        </p>
        {words !== undefined || note != null ? (
          <p data-slot="subagent-thread-note" className={noteClass}>
            {words !== undefined ? (
              <span data-slot="subagent-thread-status" className={cn("font-medium", statusIconTone[status])}>
                {words}
                {note != null ? ": " : null}
              </span>
            ) : null}
            {note}
          </p>
        ) : null}
        {meta !== "" ? (
          <p data-slot="subagent-thread-meta" className={metaClass}>
            {meta}
          </p>
        ) : null}
      </div>
      {onOpen !== undefined ? (
        <Button
          data-ouro-control="subagent-thread"
          data-ouro-part="open"
          variant={open === true ? "soft" : "outline"}
          size="sm"
          aria-expanded={open === true}
          aria-controls={open === true ? controls : undefined}
          onClick={onOpen}
          className="self-center"
        >
          {openLabel}
          <span data-slot="subagent-thread-open-name" className="sr-only"> for {name}</span>
        </Button>
      ) : null}
    </article>
  );
}

/** The status icon, as ToolCall's: a spinner while running, then a tick, a cross or a clock, in the status's colour. */
function StatusIcon({ status }: { status: ToolCallStatus }): JSX.Element {
  if (status === "running") return <Spinner size="sm" label="" aria-hidden="true" />;
  return (
    <svg
      aria-hidden="true"
      data-slot="subagent-thread-icon"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-ouro-4 shrink-0", statusIconTone[status])}
    >
      {status === "done" ? <path d="m3.5 8.5 3 3 6-7" /> : null}
      {status === "failed" ? <path d="m4.5 4.5 7 7m0-7-7 7" /> : null}
      {status === "waiting" ? (
        <>
          <circle cx="8" cy="8" r="5.75" />
          <path d="M8 5v3l2 1.5" />
        </>
      ) : null}
    </svg>
  );
}
