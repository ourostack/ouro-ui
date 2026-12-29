# Changes in this release

- Fixed: [a tool's `--help` leaves out "Only you see these" or "Other people see these" when no command is under it](registry/ouro/ax/help.test.mts "verify:testExists(registry/ouro/ax/help.test.mts::an overview heading with no commands under it is left out)"), so a tool whose commands are all private no longer ends on an empty heading.
- Fixed: Ouro check's `squircle-paint` [checks a mark between two wrapped lines against the nearer line](test/check-corners-in-page.test.ts "verify:testExists(test/check-corners-in-page.test.ts::finds a mark between two wrapped lines at the corner of %s)"), and against the first when both are as near.
