export { bootSquircle };

/** Runs `run` after the first frames have laid out, on a one-shot size report of the root, so what it reads forces no style pass at launch. */
function afterFirstLayout(run: () => void): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const once = new ResizeObserver(() => {
        once.disconnect();
        run();
      });
      once.observe(document.documentElement);
    }),
  );
}

/**
 * Starts the squircle size watcher in an engine without `corner-shape`, which draws corners with `clip-path: shape()` and needs the hosts' size.
 *
 * Internal: runs once when this module loads.
 *
 * @example
 * bootSquircle();
 */
function bootSquircle(): void {
  if (typeof CSS !== "undefined" && !CSS.supports("corner-shape", "squircle")) {
    afterFirstLayout(() => void import("@/registry/ouro/lib/ouro/squircle-size").then((module) => module.watchSquircleHosts()));
  }
}

bootSquircle();
