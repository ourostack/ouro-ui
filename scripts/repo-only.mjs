// The registry files no item ships: scripts/registry.mts leaves them out of registry.json, and scripts/gen-docs.mts out
// of the README's item list.

/** Registry files that test this repository itself and never ship. */
export const repoOnly = new Set(["registry/ouro/theme/theme.test.tsx", "registry/ouro/theme/corner-bridge-layer.test.tsx", "registry/ouro/theme/round-parts.test.tsx", "registry/ouro/theme/control-shape.test.tsx", "registry/ouro/theme/hover-tokens.test.tsx", "registry/ouro/theme/squircle-hosts.test.tsx", "registry/ouro/theme/plain-classes.touch.test.tsx", "registry/ouro/theme/focus-ring-scope.test.tsx", "registry/ouro/e2e/ouro-fixtures.ts", "registry/ouro/e2e/storybook.spec.ts"]);

// Exact upstream assets are kept beside the generated bundle, but only the bundle is installed.
repoOnly.add("registry/ouro/lib/ouro/ouro-composed.mts");
repoOnly.add("registry/ouro/lib/ouro/ouro-screen.mts");
// What OuroApp will run on (#7607). No item ships it until that component does.
for (const file of ["app-host-core.ts", "app-host-model.ts", "app-host-model.test.ts", "app-host-brain.ts", "app-host-brain.test.ts", "app-host-browser.ts", "app-host-browser.test.ts", "app-host-device.ts", "app-host-device.test.ts", "app-host-runtime.ts", "app-host-runtime.test.ts"]) repoOnly.add(`registry/ouro/lib/ouro/${file}`);
