# Changes in this release

- Fixed: The line under Tabs carries its speed on when another tab is chosen mid-slide, instead of stopping and starting again. It now moves on a spring, so changing `--ouro-duration-fast` no longer changes the slide ([test](registry/ouro/components/ouro/tabs/tabs.test.tsx "verify:testExists(registry/ouro/components/ouro/tabs/tabs.test.tsx::Tabs > keeps the indicator moving at its current speed when another tab is chosen mid-slide)")).
