# Changes in this release

- Changed: [Ouro Current records the HX census changes a release makes to Ouro's own controls](scripts/current/current.test.mjs "verify:testExists(scripts/current/current.test.mjs::an update whose own census run changed only Ouro's controls records them in the census baseline, the run after, and keeps them while the next checks run)") in the app's census baseline, from the update's own census run, so a renamed Ouro control no longer fails the update's census with no way to accept it (found by spoonjoy/spoonjoy-v2#1074).
- Fixed: `useRowHover` skips calling `document.elementFromPoint` on mount when the pointer is outside the list or keyboard focus already owns a row, avoiding synchronous layout and hit-testing on newly mounted lists.
