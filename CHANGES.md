# Changes in this release

- Ouro Feel: [`motionInterruption` judges only an animation that moves something](scripts/feel-motion.test.mjs "verify:testExists(scripts/feel-motion.test.mjs::Feel motion leaves a colour fade a press runs through out of the interruption measure, and still counts motion beside it)"), so a colour change that runs through a press, as a pressed Resizable handle's does, is no longer counted as motion the press failed to stop.
