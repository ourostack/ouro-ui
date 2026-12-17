#!/usr/bin/env bash
# Installs the system packages Playwright's browsers need, from <dir>, a folder of .deb files the
# Actions cache keeps per runner image version (.github/actions/playwright-browsers): with dpkg -i,
# which reads no package list and downloads nothing, so a slow Ubuntu mirror cannot hold a job up.
# On a miss, or when dpkg fails, `playwright install-deps` installs them from the network (which
# also mends what dpkg left half done), with apt keeping the .deb files it downloads in <dir> for
# the cache to save.
#
#   scripts/browser-deps.sh <dir> <browser>...
set -euo pipefail

dir=${1:?usage: browser-deps.sh <dir> <browser>...}
shift
here=$(cd "$(dirname "$0")" && pwd)

# Only Linux runners install system packages with apt.
if [ "$(uname -s)" != Linux ]; then
  exec "$here/retry.sh" pnpm exec playwright install-deps "$@"
fi

# A second apt (an app's playwright install --with-deps, unattended upgrades) waits for dpkg's
# lock, up to 10 minutes, rather than failing at once.
echo 'DPkg::Lock::Timeout "600";' | sudo tee /etc/apt/apt.conf.d/90ouro-dpkg-lock > /dev/null

# A mirror that stops answering held jobs in "playwright-browsers" for close to an hour (#174's
# queue run 39783627653): a download that stalls fails after a minute and apt tries it again, and
# an install that still hangs is stopped after 15 minutes and run again (scripts/retry.sh). Each
# try first mends what a stopped one left half unpacked, which dpkg would otherwise refuse to
# install over.
printf 'Acquire::http::Timeout "60";\nAcquire::https::Timeout "60";\nAcquire::Retries "3";\n' | sudo tee /etc/apt/apt.conf.d/90ouro-acquire > /dev/null

shopt -s nullglob
debs=("$dir"/*.deb)
rm -f "$dir.broken"
if [ "${#debs[@]}" -gt 0 ]; then
  # --auto-deconfigure lets dpkg temporarily deconfigure an installed package whose exact-version
  # dependency is upgraded by another .deb in the same cached set (for example icu-devtools before
  # libicu-dev and libasound2-data before libasound2t64 in alphabetical glob order).
  # shellcheck disable=SC2024 # the log is the runner's own file
  if sudo dpkg -i --auto-deconfigure "${debs[@]}" > "$dir.log" 2>&1; then
    echo "Installed the browsers' ${#debs[@]} system packages from the cache."
    exit 0
  fi
  echo "The cached system packages did not install (dpkg -i, $dir.log); installing them from the network."
  if [ -r "$dir.log" ]; then tail -n 30 "$dir.log" || true; fi
  touch "$dir.broken"
  # Mend what dpkg left half done, and drop the files, so the network install starts clean. apt may
  # not remove anything to do it: when the cached files needed a newer package than the image has
  # (libasound2t64 over libasound2-data, run 46079895502, #4092), a plain -f install removed 19
  # packages (Chrome, the JDKs) and began upgrading Firefox's snap, and the install failed. The
  # network install below brings the newer package in.
  sudo dpkg --configure -a || true
  # Cached packages can be newer than the runner's apt lists (#4539).
  "$here/retry.sh" sudo apt-get update
  "$here/retry.sh" sudo apt-get -f install -y --no-remove
  find "$dir" -maxdepth 1 -name '*.deb' -delete
fi

mkdir -p "$dir/partial"
printf 'Dir::Cache::Archives "%s/";\nAPT::Keep-Downloaded-Packages "true";\nBinary::apt::APT::Keep-Downloaded-Packages "true";\n' "$dir" | sudo tee /etc/apt/apt.conf.d/90ouro-browser-debs > /dev/null
# timeout stops pnpm but not the apt-get Playwright started under sudo, which went on holding apt's list lock, so every
# later try failed at once on it (main's run 44663533747). So a try after the first stops what the last one left
# running; the first leaves alone an apt the runner started itself, which the lock timeout above waits for. The mark
# that a try has run is named for retry.sh's process, which runs every try, and lives outside <dir>, which is cached.
# shellcheck disable=SC2016 # expanded by the inner shell, once per try
"$here/retry.sh" bash -c '
  tried="${TMPDIR:-/tmp}/ouro-browser-deps-tried-$PPID"
  if [ -e "$tried" ]; then
    sudo pkill -x apt-get > /dev/null 2>&1 || true
    sleep 2
    sudo pkill -KILL -x apt-get > /dev/null 2>&1 || true
  fi
  touch "$tried"
  sudo dpkg --configure -a > /dev/null 2>&1 || true
  exec timeout 900 pnpm exec playwright install-deps "$@"' _ "$@"
# apt leaves partial/ to its own user; the cache's tar reads the folder as the runner's.
sudo chmod -R a+rX "$dir"
