# Changes in this release

- Fixed: ChatHeader mounts its member list only once the count is hovered, focused or pressed, keeping the same button, so switching conversations does less work.
- Changed: the squircle fallback reads the page's styles on a stylesheet link's load, skipping an image's, and watches the root element for stylesheets on a page without a head.
