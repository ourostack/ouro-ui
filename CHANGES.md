# Changes in this release

- New: Ouro check's `edge-gutter` finds words and controls against the side of the screen on a phone or a tablet, or inside its safe area, which is a page whose side margin is missing.
- New: `ouro-page`, in `ouro-plain` and the static `ouro-plain.css`, is the page column `PageShell` draws, for plain markup; it keeps its margin under a page's own `padding`.
- PageShell's gutter clears a phone's notch, and a theme sets it with `--ouro-page-gutter` and the column with `--ouro-page-column`.
- Ouro check now checks a site's own error page once its `http-error` is waived.
- Ouro check's report lists the waivers and known findings in `ouro-check.json`, with their reasons and how many findings they let pass.
