set -e
start() { # name sha port
  git worktree add -q "../$1" "$2"
  (cd "../$1" && pnpm i --frozen-lockfile >/dev/null && echo "BASE $1 $(node -p 'require("@base-ui/react/package.json").version')" && pnpm site:build > "/tmp/build-$1.log" 2>&1) || { echo "BUILD FAILED $1"; tail -30 "/tmp/build-$1.log"; exit 1; }
  (cd "../$1" && pnpm site:preview --host 127.0.0.1 --port "$3" --strictPort > "/tmp/p-$1.log" 2>&1 &)
}
pnpm i --frozen-lockfile >/dev/null
pnpm exec playwright install --with-deps chromium >/dev/null 2>&1
start base19 23032a877 4191
start main 2051461ed 4192
start ownstate 142022e78a96ae23e3a0d54da7e4fe63a7657ed9 4193
start instant 922248d0d72e79b6e53f658c7bb0eaa8522251ca 4194
for p in 4191 4192 4193 4194; do curl -sf --retry 40 --retry-connrefused --retry-delay 1 -o /dev/null http://127.0.0.1:$p/nautilus/ && echo "UP $p"; done
BUILDS='{"base19":4191,"main":4192,"ownstate":4193,"instant":4194}' node .tmp-probe/press.mjs
