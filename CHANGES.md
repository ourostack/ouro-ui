# Changes in this release

- Fixed: Toaster reads where it sits on the next frame, not during the commit that brings a toast or changes its classes, so a view switch no longer forces a layout.
