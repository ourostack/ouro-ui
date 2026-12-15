# Changes in this release

- Fix: `Sheet` stops Base UI's virtual-keyboard input hit slop from redirecting touch taps on non-focusable ARIA composite items (`[role="option"]`, `[role="menuitem"]`, etc.) to a nearby input, without changing keyboard `tabindex` (#5022).
