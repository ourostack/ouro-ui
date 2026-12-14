# Changes in this release

- MessageList: read in-place measured heights before cached fallbacks without rebuilding off-screen estimates, and isolate live-region arrival announcements into a memoized child so speech updates do not re-render the list.
