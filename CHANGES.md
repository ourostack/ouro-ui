# Changes in this release

- Fixed: [the cut-text check reads heavy glass as a wash and skips a line scrolled out of its own box](test/feel-text-cut.test.tsx "verify:testExists(test/feel-text-cut.test.tsx::cut text proves it can fail > reads heavy glass over a scrolled row as a wash, not a cut)"): glass with a blur of 48px or more is no hard edge, and a line outside its scrollport is not on screen.
