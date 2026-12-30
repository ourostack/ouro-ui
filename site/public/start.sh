#!/usr/bin/env bash
# Starts a site of plain HTML pages on Ouro UI, with no build step:
#
#   curl -fsSL https://ui.ouroboros.bot/start.sh | bash -s -- my-site
#
# It copies the newest release's starting pages (site/start) and stylesheets into a new folder, and
# records the release, which Ouro Current reads to keep them up to date. OURO_TAG picks another
# release. Needs git and Node.
set -euo pipefail

if [ -z "${1:-}" ]; then
  echo "usage: start.sh <new folder>" >&2
  exit 1
fi
to=$1
[ ! -e "$to" ] || { echo "start.sh: $to already exists; name a new folder." >&2; exit 1; }
tag=${OURO_TAG:-$(curl -fsS -o /dev/null -w '%{redirect_url}' https://github.com/ourostack/ouro-ui/releases/latest | sed 's|.*/||')}

from=$(mktemp -d)
trap 'rm -rf "$from"' EXIT
git -c advice.detachedHead=false clone -q --depth 1 --filter=blob:none --sparse --branch "$tag" "${OURO_REPO:-https://github.com/ourostack/ouro-ui.git}" "$from"
git -C "$from" sparse-checkout set site/start site/public/css

mkdir -p "$(dirname "$to")"
cp -R "$from/site/start" "$to"
mkdir "$to/public/ouro"
cp "$from"/site/public/css/ouro-{base,theme,plain}.css "$from/site/public/css/ouro-fragment-focus.js" "$to/public/ouro/"
node - "$to" "$tag" "$(git -C "$from" rev-parse HEAD)" <<'JS'
const { createHash } = require("node:crypto");
const { readFileSync, readdirSync, writeFileSync } = require("node:fs");
const [to, tag, tagCommit] = process.argv.slice(2);
const workflow = `${to}/.github/workflows/ouro-check.yml`;
writeFileSync(workflow, readFileSync(workflow, "utf8").replace("{{tag}}", tag));
const hash = (path) => createHash("sha256").update(readFileSync(`${to}/${path}`)).digest("hex");
const files = Object.fromEntries(readdirSync(`${to}/public/ouro`).sort().map((name) => [`public/ouro/${name}`, hash(`public/ouro/${name}`)]));
writeFileSync(`${to}/.github/ouro-hx-installed.json`, `${JSON.stringify({ tag, tagCommit, files }, null, 2)}\n`);
JS
echo "Your site is in $to. Its look is in $to/public/brand.css, and $to/AGENTS.md says how to work on it."
