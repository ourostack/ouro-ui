// Records what Node's main thread was doing whenever its event loop was held up, and writes a summary on exit.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Session } from "node:inspector";
import { isMainThread } from "node:worker_threads";

if (isMainThread && process.argv[1]?.includes("vitest")) {
  const session = new Session();
  session.connect();
  session.post("Profiler.enable");
  session.post("Profiler.setSamplingInterval", { interval: 2000 });
  session.post("Profiler.start");
  const now = () => Number(process.hrtime.bigint() / 1000n);
  const sched = () => {
    try {
      const [run, wait] = readFileSync("/proc/thread-self/schedstat", "utf8").split(" ").map(Number);
      return { run: run / 1e6, wait: wait / 1e6 };
    } catch {
      return { run: 0, wait: 0 };
    }
  };
  const holds = [];
  const began = now();
  let last = now();
  let lastSched = sched();
  setInterval(() => {
    const at = now();
    const s = sched();
    const held = (at - last) / 1000 - 20;
    if (held >= 200) holds.push({ from: last, to: at, ms: Math.round(held), cpu: Math.round(s.run - lastSched.run), queued: Math.round(s.wait - lastSched.wait) });
    last = at;
    lastSched = s;
  }, 20).unref();
  process.on("exit", () => {
    let profile;
    session.post("Profiler.stop", (_error, result) => (profile = result?.profile));
    if (!profile) return;
    const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
    for (const node of profile.nodes) for (const child of node.children ?? []) nodes.get(child).parent = node;
    const nameOf = ({ callFrame: { functionName, url, lineNumber } }) => {
      const path = url.replace(/^file:\/\//, "").replace(/.*\/node_modules\/(?!\.pnpm)/, "").replace(/\?.*/, "");
      return `${functionName || "(anonymous)"}${path ? ` ${path}:${lineNumber + 1}` : ""}`;
    };
    const stacks = new Map();
    const stackOf = (id) => {
      if (!stacks.has(id)) {
        const list = [];
        for (let node = nodes.get(id); node && node.callFrame.functionName !== "(root)"; node = node.parent) list.push(nameOf(node));
        stacks.set(id, list);
      }
      return stacks.get(id);
    };
    const add = (map, key, ms) => map.set(key, (map.get(key) ?? 0) + ms);
    const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, ms]) => ({ name, ms: Math.round(ms) }));
    const self = new Map();
    const inclusive = new Map();
    let h = 0;
    let t = profile.startTime;
    for (const hold of holds) hold.self = new Map(), (hold.inclusive = new Map()), (hold.sampled = 0);
    profile.samples.forEach((id, index) => {
      const delta = profile.timeDeltas[index];
      t += delta;
      while (h < holds.length && holds[h].to < t) h++;
      const hold = holds[h];
      if (!hold || t < hold.from) return;
      const ms = delta / 1000;
      const stack = stackOf(id);
      hold.sampled += ms;
      add(hold.self, stack[0], ms);
      add(self, stack[0], ms);
      for (const name of new Set(stack)) {
        add(hold.inclusive, name, ms);
        add(inclusive, name, ms);
      }
    });
    const out = {
      variant: process.env.PROBE_NAME,
      startOffset: profile.startTime - began,
      wallS: Math.round((now() - began) / 1e6),
      holds: holds.map((hold) => ({ at: Math.round((hold.from - began) / 1000), ms: hold.ms, cpu: hold.cpu, queued: hold.queued, sampled: Math.round(hold.sampled), self: top(hold.self, 6), inclusive: top(hold.inclusive, 24) })),
      self: top(self, 40),
      inclusive: top(inclusive, 80),
    };
    mkdirSync("probe-out", { recursive: true });
    writeFileSync("probe-out/holds.json", JSON.stringify(out, null, 1));
    const long = out.holds.filter((hold) => hold.ms >= 1000);
    const sum = (list, key) => list.reduce((total, hold) => total + hold[key], 0);
    const line = `| ${out.variant} | ${out.wallS} | ${out.holds.length} | ${long.length} | ${Math.max(0, ...out.holds.map((hold) => hold.ms))} | ${sum(long, "ms")} | ${sum(long, "cpu")} | ${sum(long, "queued")} |`;
    const text = [
      "| variant | run s | holds ≥200 ms | holds ≥1 s | longest ms | ≥1 s total ms | main thread CPU ms | waiting for a core ms |",
      "|---|---|---|---|---|---|---|---|",
      line,
      "",
      "Own time in holds:",
      ...out.self.slice(0, 15).map((row) => `- ${row.ms} ms \`${row.name}\``),
      "",
      "Longest holds:",
      ...[...out.holds].sort((a, b) => b.ms - a.ms).slice(0, 12).map((hold) => `- at ${Math.round(hold.at / 1000)} s: ${hold.ms} ms (cpu ${hold.cpu}, waiting ${hold.queued}): ${hold.self.slice(0, 3).map((row) => `${row.name} ${row.ms}`).join("; ")}`),
      "",
    ].join("\n");
    if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: "a" });
    console.log(text);
  });
}
