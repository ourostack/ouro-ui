# Changes in this release

- Fix: `MessageList` mounts the "Jump to latest" spacer (`JumpRoom`) urgently in its isolated leaf instead of inside `startTransition`, so keyboard `Home` and programmatic reveals settle `scrollHeight` immediately instead of deferring the spacer to a later render.
