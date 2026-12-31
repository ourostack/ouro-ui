// Stops a child that hangs, and never gets the list of processes its argument counts to, so a test can interrupt it there.
// It prints the ids of that child and of a process that only the lists call the run's.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { stopWalkers } from "../processes.mts";

const start = async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true });
  await once(child, "spawn");
  return child;
};
const [walkers, other] = [await start(), await start()];
let lists = 0;
setInterval(() => {}, 1000);
await stopWalkers(walkers, "/home-of-this-run", "darwin", () => {
  if (++lists < Number(process.argv[2])) return Promise.resolve([walkers.pid!, other.pid!].map((pid) => ({ pid, parent: 1, group: pid, text: "HOME=/home-of-this-run" })));
  console.log(JSON.stringify({ walkers: walkers.pid, other: other.pid }));
  return new Promise(() => {});
});
