# Changes in this release

- New: `Message` takes `fillsMeasure`, so an app that already knows a chat bubble holds a code block or table can say so and skip the CSS `:has()` check for it; left out, the bubble looks for itself as before.
- MessageList: isolate JumpRoom in a memoized leaf with startTransition, skip forced-layout innerText reads for plain-text arrival announcements, and measure cold-open rows in place when estimateItemHeight or estimatedItemHeight covers undrawn slots.
