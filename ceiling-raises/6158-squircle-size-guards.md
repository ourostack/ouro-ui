ceiling-raise: dashboard-page JavaScript +30 Filter non-stylesheet head mutations, trim and deduplicate `--sq-hosts`, and guard missing `document.head` in `watchSquircleHosts`; CI job 151280200453 measured 91,183 bytes over the 91,153 ceiling.[^guards]
ceiling-raise: list-detail-page JavaScript +30 Filter non-stylesheet head mutations, trim and deduplicate `--sq-hosts`, and guard missing `document.head` in `watchSquircleHosts`; CI job 151280200453 measured 90,296 bytes over the 90,266 ceiling.[^guards]
ceiling-raise: settings-page JavaScript +30 Filter non-stylesheet head mutations, trim and deduplicate `--sq-hosts`, and guard missing `document.head` in `watchSquircleHosts`; CI job 151280200453 measured 109,703 bytes over the 109,673 ceiling.[^guards]

[^guards]: https://github.com/ourostack/ouro-ui/actions/runs/49176708456/job/151280200453; registry/ouro/lib/ouro/squircle-size.ts verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /style,link\[rel=stylesheet\]/)
