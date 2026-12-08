import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState, type CSSProperties, type JSX } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Popover } from "@/registry/ouro/components/ouro/popover/popover";
import { SegmentedControl } from "@/registry/ouro/components/ouro/segmented-control/segmented-control";
import { TimeGrid, type TimeGridEvent, type TimeGridView } from "@/registry/ouro/components/ouro/time-grid/time-grid";
import { TimeGridNav } from "@/registry/ouro/components/ouro/time-grid/time-grid-parts";

// Layout here uses inline styles and the theme's CSS variables (shadcn's names). The stories show
// a made-up team's week in March 2026, in New York's time zone with the clock held at 10:41 on
// Thursday the 12th, so the now line and today's mark never move a screenshot.

const zone = "America/New_York";
const now = "2026-03-12T10:41:00-04:00";
const at = (day: number, time: string) => `2026-03-${String(day).padStart(2, "0")}T${time}:00-04:00`;

/** A made-up team's week: overlaps, short meetings, every status, all-day and multi-day events. */
const week: TimeGridEvent[] = [
  { id: "offsite", title: "Team offsite", start: "2026-03-10", end: "2026-03-11", tone: "success", description: "Harbour Hall" },
  { id: "holiday", title: "Office closed", start: "2026-03-13", tone: "secondary" },
  { id: "standup-9", title: "Standup", start: at(9, "09:30"), end: at(9, "09:45") },
  { id: "plan", title: "Sprint planning", start: at(9, "10:00"), end: at(9, "11:30"), description: "Room 4" },
  { id: "lunch-9", title: "Lunch with Maya", start: at(9, "12:00"), end: at(9, "13:00"), status: "free", tone: "secondary" },
  { id: "standup-10", title: "Standup", start: at(10, "09:30"), end: at(10, "09:45") },
  { id: "interview", title: "Interview: front-end engineer", start: at(10, "14:00"), end: at(10, "15:00"), tone: "warning", description: "Video call" },
  { id: "standup-11", title: "Standup", start: at(11, "09:30"), end: at(11, "09:45") },
  { id: "design", title: "Design review: onboarding flow", start: at(11, "11:00"), end: at(11, "12:00"), description: "Room 2" },
  { id: "pairing", title: "Pairing with Jo", start: at(11, "11:30"), end: at(11, "13:00"), status: "tentative" },
  { id: "budget", title: "Budget check-in", start: at(11, "12:00"), end: at(11, "12:30"), tone: "destructive" },
  { id: "standup-12", title: "Standup", start: at(12, "09:30"), end: at(12, "09:45") },
  { id: "forum", title: "Architecture forum", start: at(12, "10:00"), end: at(12, "11:00"), status: "unanswered", description: "Main auditorium" },
  { id: "focus", title: "Focus time", start: at(12, "10:30"), end: at(12, "12:00"), tone: "secondary" },
  { id: "launch", title: "Launch rehearsal", start: at(12, "13:00"), end: at(12, "14:30"), tone: "success", description: "Room 4" },
  { id: "retro", title: "Retro", start: at(12, "15:00"), end: at(12, "16:00"), status: "cancelled" },
  { id: "late", title: "Call with the Sydney office", start: at(12, "18:30"), end: at(12, "19:15"), status: "tentative" },
  { id: "demo", title: "Demo day", start: at(13, "13:00"), end: at(13, "15:00"), tone: "success" },
];

const meta = {
  title: "Data/TimeGrid",
  component: TimeGrid,
  parameters: { layout: "padded" },
  args: { label: "Team calendar", date: "2026-03-12", events: week, timeZone: zone, now, className: "h-[36rem]" },
  argTypes: {
    view: { control: "inline-radio", options: ["day", "work-week", "week"] },
    locale: { control: "inline-radio", options: ["en-US", "en-GB", "de-DE", "ja-JP"] },
  },
} satisfies Meta<typeof TimeGrid>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A week: overlapping meetings side by side, all-day events on top, and the now line across Thursday. */
export const Playground: Story = {
  parameters: { screenshot: { name: "time-grid" } },
};

const caption: CSSProperties = { margin: "8px 0 0", fontSize: "12px", lineHeight: "16px", color: "var(--muted-foreground)" };

/** The work week, with a pressed event selected: the app keeps the selection and shows what it opens. */
export const WorkWeek: Story = {
  render: function Render(args) {
    const [selected, setSelected] = useState<TimeGridEvent | null>(null);
    return (
      <div>
        <TimeGrid {...args} view="work-week" selectedId={selected?.id ?? null} onEventSelect={setSelected} />
        <p style={caption}>{selected ? `Opened ${selected.title}` : "Press an event, or Tab to the grid and use the arrow keys"}</p>
      </div>
    );
  },
};

/** One day. A press on an empty slot adds an event there; a mouse shows the slot first. */
export const Day: Story = {
  render: function Render(args) {
    const [events, setEvents] = useState<TimeGridEvent[]>(week);
    return (
      <TimeGrid
        {...args}
        view="day"
        events={events}
        onSlotSelect={({ start, end }) => setEvents((list) => [...list, { id: `new-${list.length}`, title: "New event", start, end, status: "tentative" }])}
      />
    );
  },
};

/** Every status, in each tone. Screen readers hear the status after the title. */
export const Statuses: Story = {
  args: {
    view: "day",
    workingHours: { start: 9, end: 18 },
    events: (["busy", "tentative", "free", "unanswered", "cancelled", "away"] as const).flatMap((status, row) =>
      (["primary", "secondary", "success", "warning", "destructive"] as const).map((tone, column) => ({
        id: `${status}-${tone}`,
        title: `${status} ${tone}`,
        start: at(12, `${String(9 + row * 2).padStart(2, "0")}:00`),
        end: at(12, `${String(10 + row * 2).padStart(2, "0")}:${column === 0 ? "30" : "00"}`),
        status,
        tone,
      })),
    ),
  },
};

/** Events with `href` are links to their pages. */
export const Links: Story = {
  args: {
    view: "day",
    events: [
      { id: "forum", title: "Architecture forum", start: at(12, "10:00"), end: at(12, "11:00"), href: "#forum", description: "Main auditorium" },
      { id: "launch", title: "Launch rehearsal", start: at(12, "13:00"), end: at(12, "14:30"), href: "#launch", tone: "success" },
    ],
  },
  parameters: { mode: "link" },
};

// A subset of the week's events: an all-day one for the all-day label, an overlapping pair for the
// tones, and a couple more spread across the days for the hour formatting. Three calendars of the
// full week would scan the same locale formatting three times over, at three times the DOM.
const localeSample: TimeGridEvent[] = week.filter((event) => ["offsite", "plan", "design", "pairing", "demo"].includes(event.id));

/** The locale sets the day names, the hours and the first day of the week; a right-to-left page mirrors the grid. */
export const Locales: Story = {
  render: (args) => (
    <div style={{ display: "grid", gap: 24 }}>
      <TimeGrid {...args} label="Teamkalender" locale="de-DE" allDayLabel="Ganztägig" events={localeSample} className="h-[20rem]" />
      <TimeGrid {...args} label="チームの予定" locale="ja-JP" view="work-week" allDayLabel="終日" events={localeSample} className="h-[20rem]" />
      <div dir="rtl">
        <TimeGrid {...args} label="تقويم الفريق" locale="ar-EG" view="work-week" allDayLabel="طوال اليوم" events={localeSample} className="h-[20rem]" />
      </div>
    </div>
  ),
};

/** A sun rides the now line in the hours column. */
export const NowAdornment: Story = {
  args: {
    view: "day",
    nowAdornment: (
      <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" style={{ color: "var(--warning)", display: "block" }}>
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
      </svg>
    ),
  },
};

/**
 * A made-up design team's shared calendar, drawn beside the person's own week. Each event is a popover trigger the story
 * scans open in turn, so a few that show the overlap and the tones are enough (#1568).
 */
const shared: TimeGridEvent[] = [
  { id: "crit-9", title: "Design crit", start: at(9, "11:00"), end: at(9, "12:00"), tone: "secondary", description: "Studio 2" },
  { id: "research", title: "Research readout", start: at(10, "10:00"), end: at(10, "11:30"), description: "18 people" },
  { id: "portfolio", title: "Portfolio review", start: at(12, "10:00"), end: at(12, "11:00"), description: "Studio 2" },
  { id: "hands", title: "All hands", start: at(12, "10:30"), end: at(12, "11:30"), tone: "success", description: "412 people" },
];

/** A load bar with words of its own: how many of a day's working hours are taken. */
function DayLoad({ day, events }: { day: string; events: TimeGridEvent[] }): JSX.Element {
  const mine = events.filter((event) => typeof event.start === "string" && event.start.startsWith(`${day}T`) && event.end !== undefined);
  const hours = mine.reduce((sum, event) => sum + (Date.parse(String(event.end)) - Date.parse(String(event.start))) / 3_600_000, 0);
  const share = Math.min(1, hours / 9);
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span style={{ flex: "1 1 auto", height: 4, borderRadius: 2, background: "var(--muted)", overflow: "hidden" }} aria-hidden="true">
        <span style={{ display: "block", width: `${share * 100}%`, height: "100%", background: "var(--primary)" }} />
      </span>
      <span style={{ whiteSpace: "nowrap" }}>{hours === 0 ? "Free" : `${Math.round(hours * 10) / 10} h`}</span>
    </span>
  );
}

/**
 * The design team's shared calendar beside the person's own week: thin bars that name
 * themselves in a tooltip, each opening a popover of the app's own, anchored to the bar. The
 * popover leaves the week live (`modal={false}`), so a press on another bar opens that one's at
 * once, and the page skips a layout of the whole grid each time it opens. Under each date the app
 * shows how full the day is.
 */
export const BackgroundEvents: Story = {
  render: function Render(args): JSX.Element {
    const anchor = useRef<HTMLElement | null>(null);
    const [open, setOpen] = useState<TimeGridEvent | null>(null);
    return (
      <div>
        <TimeGrid
          {...args}
          view="work-week"
          backgroundEvents={shared}
          backgroundLabel="Design team"
          expandedId={open?.id ?? null}
          onEventSelect={(event, { element, background }) => {
            if (!background) return;
            anchor.current = element;
            setOpen(event);
          }}
          renderDaySummary={(day) => <DayLoad day={day} events={week} />}
        />
        <Popover title={open?.title ?? "Event"} open={open !== null} onOpenChange={(next) => !next && setOpen(null)} anchor={anchor} side="right" align="start" modal={false}>
          <p style={{ margin: 0, fontSize: "14px", lineHeight: "20px" }}>{open?.description ?? "On the design team's calendar"}</p>
          <Button size="sm" variant="outline" onClick={() => setOpen(null)}>
            Add to my calendar
          </Button>
        </Popover>
      </div>
    );
  },
};

/** A day has room to label the shared calendar's events, in a lane beside the person's own. */
export const BackgroundEventsDay: Story = {
  args: { view: "day", backgroundEvents: shared, backgroundLabel: "Design team" },
};

const toolbar: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 12, color: "var(--foreground)" };

/**
 * The toolbar's events: one a day and the all-day offsite, enough to see the dates move. The story scan opens each of
 * the toolbar's three tooltips and scans the whole page every time, so a full week put it past its 30 s in WebKit
 * (#2250); Playground scans that week.
 */
const toolbarWeek = week.filter((event) => ["offsite", "plan", "interview", "design", "launch", "demo"].includes(event.id));

/** A toolbar around the grid: TimeGridNav's Today, Previous and Next move `date`, as Page Up, Page Down, ⌥↑, ⌥↓ and ⌥⇧Y do in the grid; the segmented control sets `view`. */
export const WithToolbar: Story = {
  args: { events: toolbarWeek },
  render: function Render(args): JSX.Element {
    const [date, setDate] = useState("2026-03-12");
    const [view, setView] = useState<TimeGridView>("work-week");
    return (
      <div>
        <div style={toolbar}>
          <TimeGridNav date={date} view={view} timeZone={args.timeZone} onDateChange={setDate} />
          <SegmentedControl
            label="View"
            hideLabel
            items={[
              { value: "day", label: "Day" },
              { value: "work-week", label: "Work week" },
              { value: "week", label: "Week" },
            ]}
            value={view}
            onValueChange={(value) => setView(value as TimeGridView)}
          />
        </div>
        <TimeGrid {...args} date={date} view={view} onDateChange={setDate} />
      </div>
    );
  },
};

const crowded: TimeGridEvent[] = [
  { id: "c1", title: "Architecture forum", start: at(12, "10:00"), end: at(12, "11:30") },
  { id: "c2", title: "Focus time", start: at(12, "10:15"), end: at(12, "11:45"), tone: "secondary" },
  { id: "c3", title: "Pairing with Jo", start: at(12, "10:30"), end: at(12, "12:00"), tone: "success" },
  { id: "c4", title: "Budget check-in", start: at(12, "10:45"), end: at(12, "12:15"), tone: "warning" },
];

/** A week whose Thursday has four overlapping events: a narrow day keeps the first ones and folds the rest into a "+N" chip that lists them. */
export const CrowdedDay: Story = {
  args: { view: "week", events: crowded },
};

/** A week whose Thursday has three all-day events and an all-day row held at one lane: the two past it fold into a "+2 more events" menu at the end of that lane. */
export const AllDayLaneLimit: Story = {
  args: {
    view: "week",
    allDayLaneLimit: 1,
    events: [
      { id: "trip", title: "Trip to Lisbon", start: "2026-03-12" },
      { id: "offsite", title: "Team offsite", start: "2026-03-12", tone: "success" },
      { id: "holiday", title: "Office closed", start: "2026-03-12", tone: "secondary" },
      ...crowded,
    ],
  },
};
