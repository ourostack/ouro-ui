# Changes in this release

- Changed: ScrollArea knows from its orientation whether its viewport scrolls up and down, so a scroll, or React's `<Activity>` hiding and showing it again, reads no style for it ([the test](registry/ouro/components/ouro/scroll-area/scroll-area.test.tsx "verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.test.tsx::ScrollArea > reads no style to know its viewport scrolls up and down: not on a scroll, nor when an Activity hides it and shows it again)")).
