// A child that starts processes in each way one can outlive it, and writes their ids to pids.json beside its config:
// in its group, in a group of its own, and in a group of its own with the one that started it gone. With a config
// named hangs.json it then never finishes, and has also started one that has none of its environment.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

const config = process.argv[2]!;
const hangs = basename(config) === "hangs.json";
const wait = "setTimeout(() => {}, 120000)";
const start = (options: { detached?: boolean; env?: Record<string, string> }) => {
  const child = spawn(process.execPath, ["-e", wait], { stdio: "ignore", ...options });
  child.unref();
  return child.pid;
};
const orphan = spawnSync(
  process.execPath,
  ["-e", `const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(wait)}], { stdio: "ignore", detached: true }); c.unref(); console.log(c.pid)`],
  { encoding: "utf8" },
);
const pids: Record<string, number | undefined> = { group: start({}), ownGroup: start({ detached: true }), orphan: Number(orphan.stdout) };
if (hangs) pids.ownEnvironment = start({ detached: true, env: {} });
writeFileSync(join(dirname(config), "pids.json"), JSON.stringify({ child: process.pid, ...pids }));
if (hangs) setInterval(() => {}, 1000);
else {
  console.log(JSON.stringify({ doors: [], errors: [] }));
  process.exit(0);
}
