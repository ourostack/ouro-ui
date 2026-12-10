# Changes in this release

- New: ResizablePanel takes minPx, a room in px it keeps when the saved layout or the group's width would take it lower, and a drag or key stops at.
- Fixed: [a ResizablePanel whose defaultSize is under its minSize (or the room minPx keeps) or over its maxSize is sized at the limit](registry/ouro/components/ouro/resizable/resizable.test.tsx "verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > fits a default size outside a panel's minSize or maxSize into them, and a drag starts from there)"), so its handle's value says what is drawn and a drag follows the finger from there instead of jumping on its first move.
