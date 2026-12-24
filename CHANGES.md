# Changes in this release

- Changed: [`claims-check.mjs lint --pr` leaves Dependabot's own words alone](scripts/claims.test.mjs "verify:testExists(scripts/claims.test.mjs::the lint command lints only the title of a Dependabot pull request, whose body quotes its upstream's release notes)") when the check passes the pull request's author in `PR_AUTHOR`: the release notes the body quotes, and a title that names versions or counts updates. A title in any other form is still linted.
