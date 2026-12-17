# Changes in this release

- New: FluidSurface runs an Ouro Fluid program, a surface's behaviour as data: its views, state and own controls (the next step, a peek and back, filtering, picking) come from a program core checks and lowers, so a new program or a patch takes effect at once and the person keeps their place.
- Fixed: [The motion sweep waits out a modal's close and calls a control the modal never uncovers unjudged](feel/motion.mts "verify:testExists(scripts/feel-motion-reach-waits.test.mjs::the motion sweep waits out a modal's slow close before pressing keys, and calls a control a modal never uncovers unjudged, never gone)"), so a slow runner cannot record a control as having no keys.
