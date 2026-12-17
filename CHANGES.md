# Changes in this release

- Changed: a Resizable drag no longer re-renders the group per move; the sizes ride `--ouro-split-<panel>` custom properties on the group and the panels read them for their flex-grow, until the release commits.
