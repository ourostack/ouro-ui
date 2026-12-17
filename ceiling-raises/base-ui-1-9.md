ceiling-raise: dashboard-page JavaScript +1991 Base UI 1.9.0 itself, as CI measured this pull request's tree over its base.[^dashboard]

ceiling-raise: list-detail-page JavaScript +2168 Base UI 1.9.0 itself, in the same run.[^list]

ceiling-raise: settings-page JavaScript +2390 Base UI 1.9.0 itself, in the same run.[^settings]

ceiling-raise: home initial JavaScript, gzip bytes +1943 Base UI 1.9.0 itself: 302,431 bytes as CI measured this pull request's tree, 1,943 over its base.[^home]

ceiling-raise: nautilus initial JavaScript, gzip bytes +1943 The same Base UI growth on the nautilus page: 302,431 bytes in the same run.[^nautilus]

ceiling-raise: docs initial JavaScript, gzip bytes +233 The same Base UI growth on the docs page: 194,248 bytes in the latest run, 745 over its base against a 512 allowance.[^docs]

[^dashboard]: package.json verify:fileLine(package.json, /"@base-ui\/react": "\^?1\.9\.0"/)
[^list]: package.json verify:fileLine(package.json, /"@base-ui\/react": "\^?1\.9\.0"/)
[^settings]: package.json verify:fileLine(package.json, /"@base-ui\/react": "\^?1\.9\.0"/)
[^home]: package.json verify:fileLine(package.json, /"@base-ui\/react": "\^?1\.9\.0"/)
[^nautilus]: package.json verify:fileLine(package.json, /"@base-ui\/react": "\^?1\.9\.0"/)
[^docs]: package.json verify:fileLine(package.json, /"@base-ui\/react": "\^?1\.9\.0"/)
