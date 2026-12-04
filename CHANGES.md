# Changes in this release

- Added: Ouro Feel finds the spinning wait cursor (the beach ball) in a screen recording at full frame rate and reports each run with its start and duration, and a still colourful picture is not one ([test](scripts/feel-video-checks.test.mjs "verify:testExists(scripts/feel-video-checks.test.mjs::the beach ball is found as a run of frames with its duration, and a still colourful picture is not one)")).
- Added: Ouro Feel reads the first seconds of a recording as blank, then a skeleton, then the layout, then any re-layout, with the time of each ([test](scripts/feel-video-checks.test.mjs "verify:testExists(scripts/feel-video-checks.test.mjs::boot is read as blank, then a skeleton, then the layout, then a re-layout)")).
