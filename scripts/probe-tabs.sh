case "$1" in
  tests)
    pnpm exec vitest run registry/ouro/components/ouro/tabs 2>&1 | tail -80
    node --test scripts/feel-sliding-indicator.test.mjs scripts/feel-critic.test.mjs 2>&1 | grep -v "^ *ok\|^ *#\|duration_ms\|^ *---\|^ *\.\.\." | tail -60 ;;
  film)
    node scripts/probe-tabs-film.mjs main https://ui.ouroboros.bot/docs/tabs/
    pnpm site:build 2>&1 | tail -4
    (cd site/dist && python3 -m http.server 4180 >/dev/null 2>&1) &
    sleep 3
    node scripts/probe-tabs-film.mjs fixed http://127.0.0.1:4180/docs/tabs/ ;;
  static)
    pnpm typecheck 2>&1 | tail -20
    pnpm exec eslint registry/ouro/components/ouro/tabs feel scripts/feel-sliding-indicator.test.mjs 2>&1 | tail -20
    pnpm claims:check 2>&1 | tail -30
    node --test scripts/source-rules.test.mjs scripts/registry.test.mjs scripts/motion-coverage.test.mjs 2>&1 | grep "^not ok\|^# \|error:" | tail -30 ;;
esac
