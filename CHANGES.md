# Changes in this release

- Fixed: Ouro check's painted-corner scan now puts a time limit on a capture, and a capture that fails is a finding on that page naming the surface, the size and the theme, so a stuck capture fails the run with a reason instead of holding the shard or passing unscanned.
