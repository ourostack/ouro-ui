# Changes in this release

- Ouro check's `for-now` rule also reports [a plugin that doesn't exist yet, something not proven in daily use yet, sign-ups that aren't open yet and a bare "Experimental" label](test/check-for-now-in-page.test.ts "verify:testExists(test/check-for-now-in-page.test.ts::findForNowIssues > finds a readiness claim unless it reads its source: %s)"). It still leaves the exit code alone.
