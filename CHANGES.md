# Changes in this release

- Fixed: [the rich Composer resyncs its editor when a controlled parent re-renders with the same value after an edit](registry/ouro/components/ouro/composer/composer.rich.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.rich.test.tsx::Composer rich mode > resyncs the editor when a controlled parent re-renders with the same value after an edit)"), so batched updates that return to the prior value (such as clearing right after an edit) never leave stale text in Lexical.
