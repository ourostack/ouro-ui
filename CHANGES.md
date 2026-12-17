# Changes in this release

- Fixed: [A composer's box reads an empty box, a bare run and one plain paragraph without walking them](registry/ouro/components/ouro/composer/composer.read-box.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.read-box.test.tsx::Composer reading its box > reads an empty box, a bare run, and one plain paragraph without walking them, and reads the same text as a walk would)"), so reading it on a keystroke allocates less.
