# Changes in this release

- New: `UpdateSurface` shows where an app's update is (the states of Ouro's release-update model), with progress, What's New, Check, Download, Relaunch and Try Again, inline or as a prominent banner.
- New: `readUpdateProjection` reads an app's own update projection (state and actions from its `surface`) as the UpdateSurface agent snapshot.
- New: `UpdateChit` is a compact header pill that says an update is ready or available and opens the UpdateSurface, where the person restarts.
