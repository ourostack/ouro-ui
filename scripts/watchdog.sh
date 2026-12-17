#!/usr/bin/env bash
# Usage: scripts/watchdog.sh <seconds> <report-file> <command...>
# Runs the command. If it is still running after <seconds>, writes what is running to <report-file>
# (and the log): the process tree, each process's state and kernel wait, its open files, and the
# test names the run last printed. Then it kills the command's process group and exits 124.
set -u -o pipefail
limit="$1"; report="$2"; shift 2
export OURO_WATCHDOG_SECONDS="$limit"
mkdir -p "$(dirname "$report")"
log="$(mktemp)"
set -m
{ "$@" 2>&1 | tee "$log"; } &
job=$!
(
  sleep "$limit" & nap=$!
  trap 'kill $nap 2>/dev/null; exit 0' TERM
  wait $nap
  {
    echo "== watchdog: still running after ${limit}s, $(date -u +%FT%TZ) =="
    echo "== process tree =="
    ps -eo pid,ppid,stat,etimes,pcpu,rss,wchan:24,args --forest 2>/dev/null || ps -eo pid,ppid,stat,args
    echo "== node and browser processes =="
    # Linux reads /proc; other hosts (a contributor's Mac) have none, so they print one ps line each.
    # The list is capped so the report itself stays quick wherever it runs.
    for pid in $(pgrep -f 'node|chrom|webkit|firefox|playwright|vitest' 2>/dev/null | head -n 60); do
      [ "$pid" = "$$" ] && continue
      if [ ! -d "/proc/$pid" ]; then
        ps -o pid=,ppid=,stat=,etime=,command= -p "$pid" 2>/dev/null | cut -c1-200
        continue
      fi
      echo "-- $pid: $(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | cut -c1-200)"
      echo "state: $(grep -E '^State' "/proc/$pid/status" 2>/dev/null)"
      echo "wchan: $(cat "/proc/$pid/wchan" 2>/dev/null)"
      echo "syscall: $(cat "/proc/$pid/syscall" 2>/dev/null)"
      echo "fds:"; ls -l "/proc/$pid/fd" 2>/dev/null | awk '{print $9, $10, $11}' | head -40
    done
    echo "== cpu of each browser and node process over 3s (user+system ticks gained; a page producing no frames and no cpu is idle, a spinning one is not) =="
    sample() { for pid in $(pgrep -f 'node|chrom|webkit|firefox|playwright|vitest' 2>/dev/null); do awk -v p="$pid" '{print p, $14+$15}' "/proc/$pid/stat" 2>/dev/null; done; }
    first="$(sample)"; sleep 3; second="$(sample)"
    echo "$second" | while read -r pid ticks; do
      [ -n "$pid" ] || continue
      before="$(echo "$first" | awk -v p="$pid" '$1==p{print $2}')"
      echo "pid $pid ticks +$((ticks - ${before:-$ticks})): $(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | cut -c1-120)"
    done
    echo "== last test started (the stalled one is the last name below) =="
    awk '{ gsub(/\033\[[0-9;]*[A-Za-z]/, ""); print }' "$log" | grep -aE '((✓|✗|×|stderr \|).*test|\.(test|spec)\.(tsx?|mts|mjs))' | tail -n 3
    echo "== last 60 lines of the run's output (the running test names) =="
    tail -n 60 "$log"
  } > "$report" 2>&1
  cat "$report"
  echo "::error::watchdog: the run was still going after ${limit}s; its state is in $report"
  kill -TERM -- "-$job" 2>/dev/null; sleep 5; kill -KILL -- "-$job" 2>/dev/null
) &
timer=$!
wait "$job"; code=$?
kill "$timer" 2>/dev/null; wait "$timer" 2>/dev/null
[ -f "$report" ] && exit 124
exit "$code"
