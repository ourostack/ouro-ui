# Changes in this release

- Fixed: [A row of Tabs brings the selected tab, or the current page's link, into view once the row has been laid out](registry/ouro/components/ouro/tabs/tabs.test.tsx "verify:testExists(registry/ouro/components/ouro/tabs/tabs.test.tsx::Tabs as links > scrolls a row of links to the current page's link, at either end and in a right-to-left row)"), so mounting Tabs no longer makes the browser lay the page out early.
