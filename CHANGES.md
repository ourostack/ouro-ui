# Changes in this release

- Fixed: [in a Dialog that a table or a gallery has made wider than 65ch, the description, paragraphs, headings and list items fill the dialog's width](registry/ouro/components/ouro/dialog/dialog.test.tsx "verify:testExists(registry/ouro/components/ouro/dialog/dialog.test.tsx::centered dialog > fills the dialog's width with running text beside a wide table in size %s)") instead of stopping part of the way across, and a dialog with only text opens as wide as before (#7333).
