# Changes in this release

- Fixed: [AX X-ray compiles in an app that uses `@types/node` 25](registry/ouro/ax/xray.ts "verify:fileLine(registry/ouro/ax/xray.ts, /^type PlatformPath = typeof nodePath;/)"), which no longer exports the `PlatformPath` type it imported (#7782).
