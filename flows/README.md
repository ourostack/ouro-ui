# Flows

What a person does on the site and in a handful of stories, written as data a runner can measure: the pages and stories to open, the widths, light and dark, and reduced motion. [`.github/workflows/flow-review.yml`](../.github/workflows/flow-review.yml) runs them with [flow-review](https://github.com/ourostack/flow-review), report-only: findings go to the run's summary and artifact, and the run passes whatever they are.

- **`site.flow.json`:** the home page and Dialog's page, then a Tab traversal.
- **`stories.flow.json`:** the Button, CheckboxGroup, Menu, Toast and Dialog stories, as Storybook's iframe renders them. A story sits alone in its frame, so the flow counts serious axe findings and leaves out page-level ones such as a main landmark.

The workflow builds the site and Storybook, serves them at `http://127.0.0.1:4321/` with Storybook at `/storybook/`, and reviews those: main daily, a pull request or a push to main that changes the flows or the workflow, or a release when it is dispatched with its tag (`gh workflow run flow-review.yml -f ref=v1.3.1`). Don't point a flow at the live site: one run opens dozens of pages at a machine's pace, which the daily count of the live site's requests reports as a flood.
