# Changes in this release

- Perf: `MessageList` isolates "Jump to latest" and its spacer into memoized leaf components, reuses scroll-epoch geometry across `keepAnchor` and `windowSync` with a constant-time steady-scroll fast path, coalesces wheel rest timers onto one deadline timer, guards redundant `willChange` writes, and lifts focused message rows to `z-1`.
- Fix: `ouro-check` resets scroll after its paint scan and skips `fixed` or scrolled `sticky` headers paired with scrolling page content in `near-miss`.
