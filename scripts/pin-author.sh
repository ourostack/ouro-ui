#!/usr/bin/env bash
# Sets the git identity a pin's commit is written with: always the maintainer's noreply identity, whatever token pushes
# it. The merge queue's squash credits every commit author other than whoever enqueues the pull request, and the
# no-ai-credit-trailer ruleset refuses a bot's credit, so a bot-authored pin sinks the merge group (#4383).
# Authorship needs no secret; only opening the pull request does (DOCS_PIN_TOKEN, see the pin workflows).
set -uo pipefail
name="arimendelow"
email="16390116+arimendelow@users.noreply.github.com"
git config user.name "$name"
git config user.email "$email"
echo "Pin commit author: $name <$email>"
