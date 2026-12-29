# Changes in this release

- Fixed: Spinner, loading Button and other busy rings pulse instead of standing still under reduced motion.
- Fix: [on a phone, FamilyBar's row starts with its whole heading in view](registry/ouro/components/ouro/family-bar/family-bar.touch.test.tsx "verify:testExists(registry/ouro/components/ouro/family-bar/family-bar.touch.test.tsx::FamilyBar and FamilyFooter on a phone > starts the FamilyBar's row with its whole heading in view, not snapped past it to the first link)"), where it had snapped past it to the first link.
- Fix: list-detail-page keeps the open entry in the address, as `?entry=<id>`, so [phone browser Back returns from a chosen entry to its list, and Forward reopens it](test/patterns.test.tsx "verify:testExists(test/patterns.test.tsx::ListDetailPage > on a phone browser Back returns to the list and Forward reopens the chosen entry)").
- Fix: [SettingsPage shows deletion feedback beside Delete account, separate from its save feedback](test/patterns.test.tsx "verify:testExists(test/patterns.test.tsx::SettingsPage > deletes the account only once the person confirms, then starts the form over)").
