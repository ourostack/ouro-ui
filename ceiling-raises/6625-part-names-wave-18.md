ceiling-raise: dashboard-page JavaScript +18 Part names (`data-slot` attributes) added to Link, Navbar, SegmentedControl, Spinner, Timer, Toggle and Toolbar (#2323); CI measured 95,694 bytes over the ceiling of 95,676.[^ci]
ceiling-raise: list-detail-page JavaScript +15 The same `data-slot` part names on list-detail-page; CI measured 95,018 bytes over the ceiling of 95,003.[^ci]
ceiling-raise: settings-page JavaScript +18 The same `data-slot` part names on settings-page; CI measured 114,874 bytes over the ceiling of 114,856.[^ci]

[^ci]: https://github.com/ourostack/ouro-ui/actions/runs/49951869191/job/153982274908 verify:fileLine(scripts/part-names-baseline.json, /"segmented-control"/)
