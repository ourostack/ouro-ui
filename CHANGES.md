# Changes in this release

- Fixed: `reportAction` reads the state of an Ouro Action's outcome: an `uncertain`, `refused` or `failed` one is reported as `failed`, where it was `worked`, and a `queued` or `needs-human` one is left out until you report its result. A dry run (`planned`) is left out too.
