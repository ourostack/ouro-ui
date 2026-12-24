#!/usr/bin/env bash
# Sets the git identity a pin's commit is written with: always the maintainer's noreply identity, whatever token pushes
# it, because the attribution check (scripts/attribution.mjs) refuses a bot's pin (#4383).
# Authorship needs no secret; only opening the pull request does (DOCS_PIN_TOKEN, see the pin workflows).
set -uo pipefail
name="arimendelow"
email="16390116+arimendelow@users.noreply.github.com"
git config user.name "$name"
git config user.email "$email"
echo "Pin commit author: $name <$email>"
