import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const SLOW = "infrastructure: runner too slow to judge";

/** Whether every failed test in a Playwright log is the harness's own "runner too slow" verdict, which says nothing about the code. */
export function onlyStarvedRunner(log) {
  const failed = (log.match(/^\s*✘/gm) ?? []).length;
  const slow = (log.match(new RegExp(`Error: ${SLOW}`, "g")) ?? []).length;
  return failed > 0 && slow >= failed;
}

/** Runs the command; when only starved-runner verdicts failed, runs it once more, and a real miss fails the second run as it would the first. */
export function run(command, args, spawn = spawnSync) {
  const once = () => {
    const result = spawn(command, args, { encoding: "utf8", maxBuffer: 1 << 28 });
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    return result;
  };
  const first = once();
  if (first.status === 0 || !onlyStarvedRunner(`${first.stdout}\n${first.stderr}`)) return first.status ?? 1;
  console.log("latency-retry: only the runner-too-slow verdict failed; measuring once more");
  return once().status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(run(process.argv[2], process.argv.slice(3)));
