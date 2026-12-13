ceiling-raise: home initial JavaScript, gzip bytes +52 Crossfade skips the height transition when nav panels arrive on an open menu and SiteMenu.reveal waits for the pane height to settle (#6110): 300,366 bytes as CI job 151128281853 measured this pull request's tree, 52 over its base's 300,314 and 52 over the base ceiling of 300,314.[^menu]

ceiling-raise: nautilus initial JavaScript, gzip bytes +52 The same Crossfade and SiteMenu.reveal fix on the nautilus page: 300,366 bytes in the same run, 52 over the base ceiling of 300,314.[^menu]

[^menu]: https://github.com/ourostack/ouro-ui/actions/runs/49128912546/job/151128281853; site/src/voyage/site-nav.tsx; site/src/voyage/site-menu.tsx verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49128912546/job/151128281853) verify:fileLine(site/src/voyage/site-nav.tsx, /transition: from \? "none" : undefined/) verify:fileLine(site/src/voyage/site-menu.tsx, /Math\.abs\(crossfade\.offsetHeight - pane\.offsetHeight\) > 1/)
