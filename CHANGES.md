# Changes in this release

- Fixed: [a fitted Lightbox starts its entrance at the thumbnail that opened it](registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx "verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.fit.test.tsx::Lightbox fit > starts its entrance at the thumbnail's place, with no move from the middle of the screen before it)"): its first frame was drawn at 0.9 in the middle of the screen, heading for the thumbnail before it grew out.
- Changed: Select's list fades under reduced motion instead of scaling.
