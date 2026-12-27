# Changes in this release

- Changed: the Ouro check rule [`opens-unasked`](scripts/check/check-pages.test.mts "verify:testExists(scripts/check/check-pages.test.mts::Ouro check > finds a modal that opens by itself after the rules have read the page, and passes the same modal a person opens by click, tap or key press)") also finds a dialog, sheet, modal or card that opens by itself after the page has settled, as when data arrives, and passes one that opens after a real click, tap or key press.
