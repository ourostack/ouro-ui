# Changes in this release

- Changed: closing a Dialog, Sheet or Lightbox does less work before the press shows, because [the leaving popup turns inert before focus moves](registry/ouro/lib/ouro/exit-handoff.test.tsx "verify:testExists(registry/ouro/lib/ouro/exit-handoff.test.tsx::useExitHandoff > is already inert when focus moves, so the press works out the page's styles once, and focus goes straight from the popup to the opener)"). Focus still goes back to the same place as the exit starts.
