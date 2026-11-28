export { OLDER_CHUNK, isFlingKick, dividerLabel };

/**
 * How many older messages go into a list in a frame when a page of them comes at once, to keep each frame short. Shared with
 * the tests, so they read this number rather than a copy of it.
 *
 * @internal
 * @claim "How many older messages go into a list in a frame" registry/ouro/components/ouro/message/message-list.prepend.test.tsx verify:fileLine(registry/ouro/components/ouro/message/message-list.prepend.test.tsx, /puts a page of \$\{PAGE\} older messages in over several frames/)
 * @claim "How many older messages go into a list in a frame" registry/ouro/components/ouro/message/message-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.windowing.test.tsx::MessageList windowing > commits once in the task a page of older messages lands in, holding the reader's row, and draws the page's rows the overscan reaches in later frames, a chunk at most a frame)
 */
const OLDER_CHUNK = 20;

/**
 * Whether a frame's scrolled distance is a kick of the reader's fling, not a jump (End from far up, a link to an old
 * message): `going` says a scroll event since the last frame went on with one already found to be the reader's, which a long
 * frame (a busy page mid-fling) can leave stale, false, on the one frame that first sees a jump-sized distance the reader's
 * own still-latched scroll produced; `scrolling` never goes stale this way, since only `scrollend` clears it. Shared with the
 * tests, so they read this one decision rather than a copy of it.
 *
 * @internal
 * @claim "`going` says a scroll event since the last frame" registry/ouro/components/ouro/message/message-list.springs.touch.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.springs.touch.test.tsx::follows the whole of a fling through a long frame, and settles only once it stops)
 */
const isFlingKick = (going: boolean, scrolling: boolean, scrolled: number, viewHeight: number) => going || scrolling || Math.abs(scrolled) < viewHeight;

/**
 * A time divider's words for a moment, in the reader's locale and time zone, against `now`: the day ("Today", "Yesterday",
 * the weekday within the week, else the date, with its year when it is another year's) and the time ("1:30 PM").
 *
 * @internal
 * @claim "A time divider's words for a moment" registry/ouro/components/ouro/message/message-list.dividers.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list.dividers.test.tsx::MessageList time dividers > starts each day with one, saying Yesterday, the weekday within the week, and the date beyond)
 */
function dividerLabel(date: Date, now: Date): { day: string; time: string } {
  const midnight = (moment: Date) => new Date(moment.getFullYear(), moment.getMonth(), moment.getDate()).getTime();
  // Rounded, so a day an hour short or long (a clock change) still counts as one.
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  let day: string;
  if (days === 0 || days === 1) {
    const word = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(-days, "day");
    day = word.charAt(0).toLocaleUpperCase() + word.slice(1);
  } else if (days > 1 && days < 7) {
    day = date.toLocaleDateString(undefined, { weekday: "long" });
  } else {
    day = date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
  }
  return { day, time: date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) };
}
