# Changes in this release

- Fixed: [a `Tooltip` stays open when the pointer leaves its trigger and comes straight back while another tooltip shows or has just closed](registry/ouro/components/ouro/tooltip/tooltip.test.tsx "verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip delay group > stays open when the pointer returns, before the close a leave asked for, to one that had not shown)"); it used to open and close again under the pointer.
