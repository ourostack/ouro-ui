# Changes in this release

- The Ouro AX census writes door ids, commands and file paths with forward slashes on Windows too, so a product's baseline matches whichever system runs the check ([test](scripts/ouro-census.test.mjs "verify:testExists(scripts/ouro-census.test.mjs::the census gives the same doors, files and errors where paths are Windows')")).
