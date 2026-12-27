start() { # name sha port
  git worktree add -q "../$1" "$2"
  (cd "../$1" && pnpm i --frozen-lockfile >/dev/null && pnpm site:build > "/tmp/build-$1.log" 2>&1) || { echo "BUILD FAILED $1"; tail -30 "/tmp/build-$1.log"; exit 1; }
  (cd "../$1" && pnpm site:preview --host 127.0.0.1 --port "$3" --strictPort > "/tmp/p-$1.log" 2>&1 &)
}
pnpm i --frozen-lockfile >/dev/null
pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
git fetch -q origin probe/select-variants slugger-mini/select-pressed-first
B='{'
p=4191
while read -r name sha; do start "$name" "$sha" $p; B="$B\"$name\":$p,"; p=$((p+1)); done < .tmp-probe/builds
export BUILDS="${B%,}}"
echo "BUILDS $BUILDS"
sleep 15
node .tmp-probe/painted.mjs
