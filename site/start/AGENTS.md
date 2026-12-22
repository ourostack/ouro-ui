# Working on this site

This site is plain pages on [Ouro UI](https://ui.ouroboros.bot/docs/static-css/). Leave `public/ouro/` as it is: those are Ouro UI's files, and Ouro Current updates them.

- Start a page by copying another. Put each part in `class="ouro-page"`; it gives the column and the side margins.
- Set the look in `public/brand.css` with Ouro's tokens, and leave padding, widths and font sizes out of it. If a page needs something the classes don't give, add it to Ouro UI, so every site gets it.
- Before you open a pull request, check the pages you touched, and fix what it finds: `curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- public --pages "/about/"`. Leave off `--pages` to check them all.
