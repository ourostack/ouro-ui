#!/usr/bin/env bash
# Sets the git identity a pin's commit is written with. The merge queue's squash credits a commit's author, and the
# no-ai-credit-trailer ruleset refuses a bot's credit, so with PIN_TOKEN (DOCS_PIN_TOKEN) the commit is authored by the
# account that token belongs to, and the checkout pushes it with that same token. Without it the commit is the app's
# (APP_SLUG), else github-actions[bot], and the pull request is not enqueued (the pin workflows open an issue instead).
set -uo pipefail
name="github-actions[bot]"
email="41898282+github-actions[bot]@users.noreply.github.com"
if [ -n "${PIN_TOKEN:-}" ] && account=$(GH_TOKEN="$PIN_TOKEN" gh api /user --jq '[.login, .id] | @tsv') && [ -n "$account" ]; then
  login=${account%%$'\t'*}
  id=${account##*$'\t'}
  name=$login
  email="${id}+${login}@users.noreply.github.com"
elif [ -n "${APP_SLUG:-}" ] && uid=$(GH_TOKEN="${APP_TOKEN:-}" gh api "/users/${APP_SLUG}%5Bbot%5D" --jq .id); then
  name="${APP_SLUG}[bot]"
  email="${uid}+${APP_SLUG}[bot]@users.noreply.github.com"
fi
git config user.name "$name"
git config user.email "$email"
echo "Pin commit author: $name <$email>"
