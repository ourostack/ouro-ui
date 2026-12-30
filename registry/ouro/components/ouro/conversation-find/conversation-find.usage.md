# ConversationFind

Generated from the source beside it and installed with it, so the two match.

The find bar for a conversation: a box with previous and next buttons, the match's place ("2 of 5") and a close button. Enter and Shift+Enter in the box step to the next and previous match, F3 and Shift+F3 and Cmd+G or Ctrl+G with Shift do the same from anywhere on the page while the bar is open, and Escape closes it and puts focus back where it was before the bar opened. A step never moves focus out of the box; the list brings the current match into view. The place is a polite status announced once per change.

```tsx
import { ConversationFind } from "@/components/ouro/conversation-find/conversation-find";

<ConversationFind label="Find in conversation" query={query} onQueryChange={setQuery} count={report.count} current={report.current} onCurrentChange={setCurrent} onClose={() => setOpen(false)} />
```

- Use TextField `type="search"` instead when the search is for a list of things and not for the text of one conversation.

Use MessageList's own `find` for the highlighting and the count; use ConversationFind for the box that drives it.

Props (* is required):
- className: string. Layout only: margins, width, grid placement (`mt-2`, `w-full`). Appearance classes warn in development.
- closeLabel: string = "Close find". The name of the close button, as visually hidden text.
- count*: number. How many matches there are: the `count` a MessageList reports through `onFindMatches`.
- current*: number | null. The index of the current match, or null when the list has not found one: pass it to the list's `find={{ current }}` too.
- label*: string. What the bar finds in, for screen readers: "Find in conversation". It names the bar's region and its box. Required, so both have a name.
- nextLabel: string = "Next match". The name of the next button, as visually hidden text.
- noMatchesLabel: string = "No matches". What the bar and its announcement say for a search without a match.
- onClose*: () => void. Called when the reader closes the bar with Escape or its close button. Put focus back and stop passing `find` to the list.
- onCurrentChange*: (current: number) => void. Called with the match a step lands on (Enter, F3, the buttons). It wraps round past either end.
- onQueryChange*: (query: string) => void. Called with what the reader typed.
- partial: boolean = false. True while more matches may lie in history not loaded yet (the report's `partial`): the count reads as a lower bound, "2 of 5+".
- placeholder: string = "Find". The name of the box's text, as a placeholder.
- previousLabel: string = "Previous match". The name of the previous button, as visually hidden text.
- query*: string. What is typed in the box. The bar is controlled: keep it in state and pass it to the list's `find={{ query }}`.
- ref: Ref<HTMLDivElement>. The bar's `<div>`.
- resultLabel: ((current: number, count: number) => string). What the bar and its announcement say for the current match: `(2, 5)` is "2 of 5". Translate it with your app.

It also takes the element's own attributes and handlers, such as `id`, `aria-*` and `onClick`.
