# Squircle fallback evidence

Records the squircle fallback's pull request cites, copied as they were measured on 2026-11-29.

- `corners-linux-<n>x-head.md`: the first lines of `feel/corners.mts`'s report from the Linux probe run https://github.com/ourostack/ouro-ui/actions/runs/46328086529, Playwright's WebKit 27.2.
- `corners-mac-2x-main.md` and `corners-mac-2x-branch.md`: the same measure on a Mac at 2x, on main and on the branch; `corners-mac-2x-compare.txt` is the per-story comparison of their JSON reports.
- `runtime-main.json`, `runtime-branch.json`: seven runs each of idle, typing and mount on the Feel page built with `OURO_FEEL_FALLBACK=1` in WebKit.
- `feel-main.json`, `feel-branch.json`: Ouro Feel's report for the same build, seven runs of each case.
- `runtime-summary.txt`: medians and ranges of those records, written from them by a script.
