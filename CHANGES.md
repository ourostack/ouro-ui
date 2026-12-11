# Changes in this release

- Fixed: TimeGrid's day header edge, once the hours scroll beneath it, is a [soft shadow rather than a hairline](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > draws its day header as glass over the hours scrolled beneath it, with no mask on the scroller)"), so an hour rule that scrolls under it no longer draws a second line beside it; forced colours keep the hairline.
