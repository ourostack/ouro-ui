export { bootSquircle };

/**
 * Starts the squircle size watcher in an engine without `corner-shape`, which draws corners with `clip-path: shape()` and needs the hosts' size.
 *
 * Internal: runs once when this module loads.
 *
 * @example
 * bootSquircle();
 */
function bootSquircle(): void {
  if (typeof CSS !== "undefined" && CSS.supports && !CSS.supports("corner-shape", "squircle")) {
    // After the first frames have laid out, on a one-shot size report of the root, so the watcher's reads stay off the launch style pass.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        new ResizeObserver((_, once) => {
          once.disconnect();
          // A page left while this loads makes WebKit reject the import; the corners are decoration, so the page goes on without them.
          void import("@/registry/ouro/lib/ouro/squircle-size").then((module) => module.watchSquircleHosts(), () => {});
        }).observe(document.documentElement);
      }),
    );
  }
}

bootSquircle();
