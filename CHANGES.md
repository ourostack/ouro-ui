# Changes in this release

- Changed: [OuroProvider no longer mounts Base UI's own tooltip provider](registry/ouro/components/ouro/tooltip/tooltip.test.tsx "verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip delay group > opens a neighbour instantly only while one shows, and with the usual delay once they have all closed)"), because Ouro's tooltip group already does that job, so apps load less script.
