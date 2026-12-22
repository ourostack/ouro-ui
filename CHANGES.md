# Changes in this release

- New: `curl -fsSL https://ui.ouroboros.bot/start.sh | bash -s -- my-site` starts a site of plain HTML pages on Ouro UI, with its page, margins, type sizes, dark mode and Ouro check in place.
- New: `ouro-site`, `ouro-site-head`, `ouro-site-foot`, `ouro-lede` and `ouro-button`, in `ouro-plain` and the static `ouro-plain.css`, lay out a site of plain pages, so its own stylesheet only sets tokens.
- New: `curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- public` runs Ouro check on a folder or an address from anywhere, with nothing installed.
- The Ouro check action runs without a copy of the check in the repository: [it fetches the release the repository's install record names, or else the newest](scripts/site-start.test.mjs "verify:testExists(scripts/site-start.test.mjs::check.sh fetches the release the site's record names, once, and runs it on what it is given)").
