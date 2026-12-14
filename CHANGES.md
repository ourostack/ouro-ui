# Changes in this release

- Fixed: [`watchSquircleHosts` skips `getComputedStyle` on non-stylesheet `<head>` mutations while `--sq-hosts` is unset, trims `--sq-hosts`, and guards against a missing `document.head`](registry/ouro/lib/ouro/squircle-size.test.tsx "verify:testExists(registry/ouro/lib/ouro/squircle-size.test.tsx::watchSquircleHosts > skips getComputedStyle on non-stylesheet head mutations while the host list is unset)").
