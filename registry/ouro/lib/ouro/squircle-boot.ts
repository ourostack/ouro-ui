export {};

// An engine without corner-shape draws corners with clip-path shape(), which needs each host's size; engines with it load nothing.
if (typeof CSS !== "undefined" && !CSS.supports("corner-shape", "squircle")) {
  void import("@/registry/ouro/lib/ouro/squircle-size").then((module) => module.watchSquircleHosts());
}
