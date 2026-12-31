# Changes in this release

- Fixed: [Ouro check's `uneven-rows` counts a picture drawn in HTML, beside the words and marked `aria-hidden` and `inert`, as part of its row unless it is placed with `absolute` or `fixed`](test/check-eye-in-page.test.ts "verify:testExists(test/check-eye-in-page.test.ts::findEyeIssues: uneven-rows > counts a picture drawn in HTML, hidden from screen readers and presses, as part of its row)"), so rows with a drawn preview beside one or two lines of words no longer read as unevenly spaced.
- Fixed: the claims lint again skips the task prompt a Copilot cloud agent quotes in its pull request. GitHub stopped writing the marker that ended it, so the check failed on the prompt's own sentences.
- New: the `page-needs.yml` workflow lists the pages an app still has to draw from its shared description, as issues in the app's repository.
