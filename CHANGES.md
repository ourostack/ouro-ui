# Changes in this release

- Added: [Composer's sendWhileSending prop](registry/ouro/components/ouro/composer/composer.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer states > while sending with sendWhileSending, sends on Return, keeps the spinner, and still sends nothing when the box is empty or sending is off)") lets Return send while the last message is on its way, so an app that queues messages does not lose a Return pressed mid-send.
