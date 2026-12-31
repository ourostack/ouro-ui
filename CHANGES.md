# Changes in this release

- Fixed: in `<Composer format="rich">`, a link whose words end in a backslash stays a link with the same words once the draft is edited, instead of turning into plain text ([test](registry/ouro/components/ouro/composer/composer.rich.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.rich.test.tsx::Composer rich mode > keeps a link whose words %s as it was written, and a link when the draft is opened again: %s)")).
