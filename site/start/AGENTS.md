# Working on this site

This site is plain pages on [Ouro UI](https://ui.ouroboros.bot/docs/static-css/). `public/ouro/` is Ouro UI's own files: Ouro Current updates them, so never edit them.

- Start a page by copying another. Put each part in `class="ouro-page"`; it gives the column and the side margins.
- `public/brand.css` sets Ouro's tokens, and holds no layout: no padding, width or font size. If a page needs something the classes don't give, add it to Ouro UI, so every site gets it.
- Before you open a pull request, check the pages you touched, and fix what it finds: `curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- public --pages "/about/"`. Leave off `--pages` to check them all.
