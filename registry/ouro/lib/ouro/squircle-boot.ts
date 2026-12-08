export { bootSquircle };

/**
 * Loads the squircle size watcher in an engine without `corner-shape`, which draws corners with `clip-path: shape()` and needs each host's size; engines with it load nothing.
 *
 * Internal: runs once when this module loads.
 *
 * @example
 * bootSquircle();
 */
function bootSquircle(): void {
  if (typeof CSS !== "undefined" && !CSS.supports("corner-shape", "squircle")) {
    void import("@/registry/ouro/lib/ouro/squircle-size").then((module) => module.watchSquircleHosts());
  }
}

bootSquircle();
