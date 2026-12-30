# TimeGrid

Generated from the source beside it and installed with it, so the two match.

A day, work week or week of hours, with events placed by their times: the calendar grid of a mail or meeting app. Each day has a column under a header, today's marked; all-day events have a row of their own; hours run down the side in the locale's words. Events that overlap sit side by side, each a button (a link with `href`) that shows its title first and is named for screen readers by the words it shows, in their order, then its day and its status ("Design review, 9:00 – 10:00 AM, Thursday, needs your answer").

```tsx
import { TimeGrid } from "@/components/ouro/time-grid/time-grid";

<TimeGrid
  label="Team calendar"
  date="2026-03-12"
  view="work-week"
  events={[{ id: "1", title: "Design review", start: "2026-03-12T09:00:00Z", end: "2026-03-12T10:00:00Z", status: "unanswered" }]}
  onEventSelect={(event) => open(event.id)}
  className="h-[40rem]"
/>
```

- Use `Calendar` instead to pick a date from a month, and `Table` or `ItemGroup` for an agenda list of events.

Props (* is required):
- allDayLabel: string = "All day". The all-day row's name, shown beside it and heard in each all-day event's name. Translate it with your app.
- backgroundEvents: readonly TimeGridEvent[]. Events that are not the person's own, such as a shared calendar, a colleague's or a room's.
- backgroundLabel: string = "Other calendars". What the background events are, heard after each one's title, time and day, and as the name of each day's lane: `"Shared calendar"`. Translate it with your app.
- className: string. Layout only: the grid's height (`h-full`, `h-[40rem]`), width and margins. Appearance classes warn in development. In a grid taller than a day, the hours grow so the day ends at its foot.
- date*: string. The day to show, as an ISO date (`"2026-03-12"`). `week` and `work-week` show the week it is in. Move it with your own Today, Previous and Next buttons.
- events*: readonly TimeGridEvent[]. The events. Each shows on every day it covers that the grid shows; the rest are left out.
- expandedId: string | null. The id of the event whose popover of your own is open: it says so to screen readers (`aria-expanded`) and gets an outline until you clear it.
- hourHeight: number. The shortest an hour is drawn, in rem: `3`, or `3.5` on a touch screen, unless you give one. A taller hour gives a short event lines for a longer title, as a week of narrow days needs (Teams' Week draws `5`).
- label*: string. What the grid shows, read by screen readers as its name: `"Team calendar"`. Required, because a scrolling page of hours says nothing on its own. It is not shown.
- locale: string = "en-US". The BCP 47 locale for the day names, the hours (`"9 AM"`, `"09"`), the times and the first day of the week: `"en-GB"` starts weeks on Monday. The default is the same on the server and in the browser, so hydration matches.
- markedDays: Readonly<Record<string, TimeGridMark>>. Days to mark, such as the days someone is out of office or a public holiday: an ISO date maps to the words that say why, and a tone (primary unless you give one).
- moreLabel: ((count: number) => string) = (count) => `+${count} more events`. The words on the chip that folds a day's overlapping events when its columns are too narrow to read a few characters of a title: the earliest events stay in their columns and the rest fold into a chip that opens their list.
- now: Date | string | number. The current time, when your app keeps the clock (a demo, a test, a time it shares with other views). Without it, the grid reads the browser's clock and moves the now line each minute.
- nowAdornment: ReactNode. Something small drawn where the now line meets the hours: a mascot, an avatar. Decoration only; screen readers skip it.
- onDateChange: ((date: string) => void). Called with the ISO date to show when a key moves the days while focus is in the grid: Page Down and ⌥↓ (Alt+↓) the next day or week, Page Up and ⌥↑ the one before, and ⌥⇧Y (Alt+Shift+Y) today, as in Teams.
- onEventSelect: ((event: TimeGridEvent, details: TimeGridSelectDetails) => void). Called with the event when someone presses it, or presses Enter on it, and with its element and whether it is a background event, so a popover of your own can point at it.
- onSlotSelect: ((slot: TimeGridSlot) => void). Called when someone presses an empty part of a day, with the slot under the pointer, for a new event there.
- opensAtNow: boolean = false. Open a grid that shows today an hour above its now line, whatever the working day and the events are, so the reader meets the present, not the small hours. Days that don't include today open as without it.
- ref: Ref<HTMLDivElement>. The grid's root element.
- renderDaySummary: ((day: string) => ReactNode). Content of your own under each day's header, such as a count or a load bar. It gets the day as an ISO date. Screen readers read it, so give a bar words of its own.
- selectedId: string | null. The selected event's id: it gets a deeper fill of its own colour and `aria-current`.
- slotMinutes: 15 | 30 | 60 = 30. How long a slot `onSlotSelect` gets is, in minutes: 15, 30 or 60.
- slotsLabel: string = "Time slots". The keyboard's slots' name, heard when focus enters them. Translate it with your app.
- stackLabel: ((count: number) => string) = (count) => `${count} events`. The words on a stack of a day's background events drawn as one: in a day too narrow to label each of them, overlapping background events show as one block with their count, which opens their list. Translate it with your app.
- statusLabels: TimeGridStatusLabels = { tentative: "tentative", free: "free", unanswered: "needs your answer", cancelled: "cancelled", away: "out of office" }. The words screen readers hear for each status, after the event's title. Translate them with your app.
- timeZone: string. The IANA time zone the grid's clock reads (`"Europe/Berlin"`): which day and hour each event falls on, where the now line is, and the times shown.
- view: "day" | "week" | "work-week" = "week". `day`, `work-week` (the week without the locale's weekend) or `week`, from the locale's first day of the week.
- workingHours: { start: number; end: number } = { start: 8, end: 17 }. The working day, in hours from midnight (`{ start: 8.5, end: 17 }`). The hours outside it, and weekend days, are shaded, and the grid opens half an hour before the earlier of its start and the first event shown.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.

```ts
interface TimeGridEvent {
  /** Unique among the grid's events. `onEventSelect` gets the event back, and `selectedId` names it. */
  id: string;
  /** What the event is, shown first and read first: `"Design review"`. It wraps over the lines the event holds, and no line of an event is ever cut with "…": each is drawn whole or not at all. */
  title: string;
  /** When it starts: a `Date`, an ISO string or a timestamp in milliseconds. A calendar date with no time (`"2026-03-12"`) makes the event all day, on that day for every reader, in the all-day row. */
  start: Date | string | number;
  /** When it ends. A timed event needs one. An all-day event's `end` is its last day, included (`"2026-03-14"` for three days from the 12th); without it the event is one day. */
  end?: Date | string | number | undefined;
  /** A second line where there is room: a place, a room, who organised it. It shows only where it fits whole on its line. Screen readers hear it last. */
  description?: string | undefined;
  /** Its colour, from your theme. @default "primary" */
  tone?: TimeGridTone | undefined;
  /** What it does to the person's time. @default "busy" */
  status?: TimeGridStatus | undefined;
  /** Makes the event a link to its page, through `OuroProvider`'s router link for a path in your app. */
  href?: string | undefined;
}
interface TimeGridMark {
  /** The words that say why, such as "Out of office". */
  label: string;
  /** The tint's tone; `"away"` is the colour of an `away` event, so an out-of-office day and its meetings agree. @default "primary" */
  tone?: TimeGridTone | "away" | undefined;
}
interface TimeGridSelectDetails {
  /** The event's element, to anchor a popover of your own to (`<Popover anchor={ref}>`). */
  element: HTMLElement;
  /** Whether it is one of `backgroundEvents`. */
  background: boolean;
}
interface TimeGridSlot {
  start: Date;
  end: Date;
}
type TimeGridStatus = "busy" | "tentative" | "free" | "unanswered" | "cancelled" | "away";
type TimeGridStatusLabels = Partial<Record<Exclude<TimeGridStatus, "busy">, string>>;
type TimeGridTone = "primary" | "secondary" | "success" | "warning" | "destructive";
```

For a layout these props can't express, see the parts in `time-grid-parts.tsx`.
