# Changes in this release

- Fixed: When a list redraws during a painted-corner scan, [Ouro check skips the removed row and still reports paint leaks on the remaining rows](test/check-corners-in-page.test.ts "verify:testExists(test/check-corners-in-page.test.ts::drops a row replaced %s and still reports the next row's paint leak)").
