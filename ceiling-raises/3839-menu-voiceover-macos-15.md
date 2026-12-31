ceiling-raise: dashboard-page JavaScript +157 A dropdown menu hides its own focus guards from VoiceOver, so it stays open on macOS 15 (#3839): 97,243 bytes as CI job 163788117849 measured this pull request's tree, 149 over its base's 97,094, and 8 spare.[^guards]

ceiling-raise: settings-page JavaScript +176 The same menu change, on the settings page: 118,031 bytes in the same job, 168 over its base's 117,863, and 8 spare.[^guards]

[^guards]: https://github.com/ourostack/ouro-ui/actions/jobs/163788117849 registry/ouro/components/ouro/menu/menu.tsx verify:fileLine(registry/ouro/components/ouro/menu/menu.tsx, /function hideOwnGuards\(positioner/)
