# Changes in this release

- Fixed: MediaTile now hides the app's media behind the photo with `opacity: 0` instead of `visibility: hidden`, so a hidden video keeps reporting frames to `requestVideoFrameCallback` and an app can switch to the camera once the first frame arrives.
