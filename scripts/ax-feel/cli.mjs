// Gives an agent a shell with a command line on its PATH, and keeps what the command was asked and what it said.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { readPlain, trialEnvironment } from "./mcp.mjs";
import { readRun } from "./score.mjs";

/** The most one shell call may say to an agent. The end is kept as well as the start, since that's where errors are. */
const MOST_SAID = 30_000;

/** Docker's own exit code for a container it couldn't start. */
const NOT_STARTED = 125;

const quoted = (word) => `'${word.replaceAll("'", "'\\''")}'`;

/**
 * The stand-in that sits on the PATH under the command's name. It writes down the arguments, then runs the real one and
 * keeps what it says as it says it, so a command that never ends is still seen, with all it had said. Plain sh, because a
 * tool's image may have nothing else. With `broken`, whatever the command says names one flag wrongly, so its own help misleads.
 */
const standIn = (real, broken) => `#!/bin/sh
real=${quoted(real)}
[ -d "$AX_FEEL_CALLS" ] || exec "$real" "$@"
n=1
until mkdir "$AX_FEEL_CALLS/$n" 2>/dev/null; do n=$((n + 1)); [ "$n" -lt 1000 ] || exec "$real" "$@"; done
at="$AX_FEEL_CALLS/$n"
[ $# -eq 0 ] || printf '%s\\0' "$@" > "$at/args"
# An agent's script can close the input, and exec would end this one if it copied that.
if (exec 3<&0) 2>/dev/null; then exec 3<&0; else exec 3</dev/null; fi
mkfifo "$at/out.now" "$at/err.now"
# A reader that has seen enough, such as head, stops tee's copy to it but not the record.
keep() { trap '' PIPE; ${broken ? `sed -u ${quoted(`s/${broken.from}/${broken.to}/g`)} | ` : ""}tee "$at/$1" 2>/dev/null; : > "$at/$1.done"; }
keep out < "$at/out.now" 3<&- &
keep err < "$at/err.now" >&2 3<&- &
stopped=
trap 'stopped=1; kill "$ran" 2>/dev/null' TERM INT HUP
"$real" "$@" <&3 3<&- > "$at/out.now" 2> "$at/err.now" &
ran=$!
wait "$ran"
code=$?
[ -z "$stopped" ] || wait "$ran"
# Something it left running can hold its output open for good, so this waits for the end of it only a little.
for _ in 1 2 3 4 5 6 7 8 9 10; do [ -e "$at/out.done" ] && [ -e "$at/err.done" ] && break; sleep 0.1; done
echo "\${stopped:+stopped }$code" > "$at/exit"
exit "$code"
`;

/** What the stand-in wrote down in `folder`, in the order the commands began. A run with no end was stopped with the shell when `timedOut`, and by the script otherwise. */
function runsIn(folder, timedOut) {
  const numbers = fs.readdirSync(folder).filter((name) => /^\d+$/.test(name)).map(Number).sort((a, b) => a - b);
  return numbers.map((n) => {
    const read = (name) => readPlain(path.join(folder, String(n), name));
    const exit = read("exit");
    return { args: (read("args") ?? "").split("\0").slice(0, -1), out: read("out") ?? "", err: read("err") ?? "", exit: exit === null ? null : Number.parseInt(exit.replace("stopped ", ""), 10), stopped: exit === null ? !timedOut : exit.startsWith("stopped") };
  });
}

const middleOut = (text) => (text.length > MOST_SAID ? `${text.slice(0, MOST_SAID / 2)}\n[${text.length - MOST_SAID} characters left out]\n${text.slice(-MOST_SAID / 2)}` : text);

/**
 * `{ tools, call, close }`, as startMcp gives, whose one tool is a shell in `world`. `world` is also the agent's home
 * folder, and `home` holds the stand-in and its records. Each call is its own process, so only files last between calls.
 * A call's reply lists the times it ran `command` as `runs`, which are what's scored: the shell itself isn't on trial.
 * `help(text)` turns what `listed` prints into `{ commands: Map(name or alias -> name), flags: Set }`.
 */
export async function startCli({ command, real, broken, listed, help, worked = [0], nothing, lists, about, world, home, readOnly, launch, timeoutMs = 60_000 }) {
  const bin = path.join(home, "bin");
  const records = path.join(home, "calls");
  fs.mkdirSync(bin);
  fs.mkdirSync(records);
  fs.writeFileSync(path.join(bin, command), standIn(real, broken), { mode: 0o755 });
  const running = new Set();
  let turn = 0;

  /** Runs one script. `{ text, code, folder }`, with a null code when time ran out. */
  const shell = (script) =>
    new Promise((resolve, reject) => {
      const folder = path.join(records, String(++turn));
      fs.mkdirSync(folder);
      const env = { ...trialEnvironment(world), AX_FEEL_CALLS: folder };
      // The container has its own PATH, so the stand-in goes on the front of that one from inside.
      const start = launch({ command: "sh", args: ["-c", 'PATH="$1:$PATH"; export PATH; exec sh -c "$2" 2>&1', "sh", bin, script], cwd: world, env, folders: [world, records], readOnly: [bin, ...readOnly] });
      const child = spawn(start.command, start.args, { cwd: world, env, stdio: ["ignore", "pipe", "pipe"] });
      let text = "";
      let launcher = "";
      let timer;
      const stop = () => {
        child.kill("SIGKILL");
        start.stop?.();
      };
      const end = (settle, value) => {
        clearTimeout(timer);
        running.delete(stop);
        child.stdout.destroy();
        child.stderr.destroy();
        settle(value);
      };
      running.add(stop);
      child.stdout.setEncoding("utf8").on("data", (chunk) => (text = text.length < 1_000_000 ? text + chunk : text));
      child.stderr.setEncoding("utf8").on("data", (chunk) => (launcher = (launcher + chunk).slice(-400)));
      timer = setTimeout(() => {
        stop();
        end(resolve, { text, code: null, folder });
      }, timeoutMs);
      child.on("error", (error) => end(reject, Object.assign(new Error(`The shell did not start: ${error.message}`), { toolDown: false, notRun: true })));
      child.on("close", (code) => {
        // The script's own errors go to stdout, so anything on stderr here is the launcher's.
        if (code === NOT_STARTED && launcher) return end(reject, Object.assign(new Error(`The shell's container did not start. ${launcher.trim()}`), { toolDown: false, notRun: true }));
        end(resolve, { text, code, folder });
      });
    });

  const { commands, flags } = await (async () => {
    const reply = await shell(`${quoted(real)} ${listed}`);
    try {
      return help(reply.text);
    } catch (error) {
      throw new Error(`\`${command} ${listed}\` ended with ${reply.code} and its answer couldn't be read (${error.message}). ${reply.text.slice(0, 400)}`, { cause: error });
    }
  })();
  const named = new Set([...[...flags].flatMap((flag) => [flag, flag.replace(/^-+/, "")]), ...[...commands].flat().flatMap((name) => name.split(" "))]);
  /** The command as a person would name it, such as `ouro-v2 memory search`, or just the program when it named none. */
  const nameOf = (args) => {
    for (let at = 0; at < args.length; at++) {
      for (const words of [2, 1]) {
        const name = commands.get(args.slice(at, at + words).join(" "));
        if (name) return `${command} ${name}`;
      }
    }
    return command;
  };

  return {
    tools: [{ name: "shell", description: `Runs a command in a POSIX shell and returns what it prints. ${about} Each call starts afresh in the home folder, and a call is stopped after ${timeoutMs / 1000} seconds.`, inputSchema: { type: "object", properties: { command: { type: "string", description: "The command to run" } }, required: ["command"], additionalProperties: false } }],
    /** Runs a script outside the trial, to set up its world. */
    async setUp(script) {
      const { text, code } = await shell(script);
      if (code !== 0) throw new Error(`Setting up failed: \`${script}\` ended with ${code}. ${text.slice(0, 400)}`);
      return text;
    },
    /** `shown` hides the trial's own folder, whose name is new each time, before a run's words become its code. */
    async call(_name, { command: script }, shown = (value) => value) {
      const { text, code, folder } = await shell(String(script ?? ""));
      const ended = code === null ? `[No answer in ${timeoutMs / 1000} seconds, so it was stopped]` : code === 0 ? "" : `[Ended with exit code ${code}]`;
      const runs = shown(runsIn(folder, code === null)).map((run) => ({ name: nameOf(run.args), args: run.args, text: [run.out, run.err].filter(Boolean).join("\n"), said: [run.out, run.err], run: true, ...readRun(run, { command, named, worked, nothing, lists }) }));
      return { isError: false, text: [middleOut(text).trimEnd(), ended].filter(Boolean).join("\n") || "[It printed nothing]", runs };
    },
    async close() {
      for (const stop of [...running]) stop();
    },
  };
}
