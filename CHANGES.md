# Changes in this release

- Fixed: [MessageList puts a stray scroll back to the held place through the third frame, then lets later scrolls be](registry/ouro/components/ouro/message/message-list.test.tsx "verify:fileLine(registry/ouro/components/ouro/message/message-list.test.tsx, /holds a stray after %i frames only while the three-frame window is open/)").
- Fixed: [the squircle-corners plugin no longer lists a selector twice when a quoted attribute value holds a bracket or paren](scripts/squircle-corners.test.mjs "verify:testExists(scripts/squircle-corners.test.mjs::squircleCornersDedupe: a bracket or paren inside a quoted attribute value does not hide the comma after it)"), so a bundled stylesheet is smaller.
