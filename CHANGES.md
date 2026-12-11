# Changes in this release

- Fixed: ImageField's preview image fills its frame from an absolute position, so a frame that has not loaded its picture yet stays at its set size.
- Changed: the sheet loader keeps its loaded and failed states in one store value, and the waiting trigger is drawn from `aria-busy`, so an app's first load takes fewer bytes.
