// Starts a tool's MCP server over stdio and calls it as a host does.
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import readline from "node:readline";
import { clearTimeout, setTimeout } from "node:timers";

/** The only environment a tool under trial gets: where programs are and a new home folder, never this process's logins. */
export const trialEnvironment = (home) => ({ PATH: process.env["PATH"], HOME: home, TMPDIR: home, LANG: "C.UTF-8", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Nora", GIT_AUTHOR_EMAIL: "nora@example.com", GIT_COMMITTER_NAME: "Nora", GIT_COMMITTER_EMAIL: "nora@example.com" });

/** Runs a command as it is. For tests and for trying a suite by hand: only for code you trust, since it can read what you can. */
export const bare = ({ command, args }) => ({ command, args });

/** Node 24 with git, for a tool that names no image of its own. */
export const NODE = "docker.io/library/node@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f"; // 24-bookworm

/**
 * Runs a command in a container that sees only the folders it is given. The tool under trial may be anybody's branch, and
 * run by itself it could read the Copilot login out of this process. The network is off unless a command needs it.
 * `stop` ends the container itself: killing the docker client leaves one that's stuck running. A command can name another
 * `image`, for a part of the tool that runs on something else.
 */
export const contained = (usual) => ({ command, args, cwd, env = {}, folders, readOnly = [], network = false, image = usual }, name = `ax-feel-${crypto.randomUUID()}`) => ({
  command: "docker",
  stop() {
    try {
      execFileSync("docker", ["rm", "--force", name], { stdio: "ignore", timeout: 30_000 });
    } catch {
      // It has ended and gone already.
    }
  },
  args: ["run", `--name=${name}`, "--rm", "-i", "--init", "--cap-drop=ALL", "--security-opt=no-new-privileges", `--user=${process.getuid()}:${process.getgid()}`, ...(network ? [] : ["--network=none"]),
    ...folders.map((folder) => `--volume=${folder}:${folder}`), ...readOnly.map((folder) => `--volume=${folder}:${folder}:ro`), `--workdir=${cwd}`, ...Object.entries(env).filter(([name]) => name !== "PATH").map(([name, value]) => `--env=${name}=${value}`), image, command, ...args],
});

/** The text of an ordinary file, or null for anything else. The tool under trial owns the folder, and reading a pipe it left would wait for ever. */
export function readPlain(file) {
  let open;
  try {
    open = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW);
    const { size } = fs.fstatSync(open);
    return fs.fstatSync(open).isFile() && size < 1_000_000 ? fs.readFileSync(open, "utf8") : null;
  } catch {
    return null;
  } finally {
    if (open !== undefined) fs.closeSync(open);
  }
}

/** The end of what a command said, for a result somebody reads. */
const tail = (text) => String(text ?? "").trim().slice(-400);

/** Docker's own exit code for a container it couldn't start, and a launcher that isn't there: neither is the tool's fault. */
const NOT_STARTED = 125;

/** Runs one of the tool's own commands to its end, such as its install. A failure says what the command said, and whether the tool is at fault. */
export function runOnce({ command, args, stop }, { cwd, env, timeoutMs = 10 * 60 * 1000 }) {
  try {
    execFileSync(command, args, { cwd, env, timeout: timeoutMs, stdio: ["ignore", "ignore", "pipe"] });
  } catch (error) {
    stop?.();
    const said = tail(error.stderr);
    // npm's codes, then the words cargo and curl use. A warning is about something that was tried again, not what ended it.
    const ended = String(error.stderr).split("\n").filter((line) => !/^\s*warning\b/i.test(line)).join("\n");
    const network = /\bE(AI_AGAIN|CONN\w+|TIMEDOUT|NOTFOUND|5\d\d)\b|could not resolve host|spurious network error|timeout was reached|operation timed out|connection (refused|reset|timed out)|could ?n.t connect to server|response code: (429|5\d\d)|got 5\d\d/i.test(ended);
    throw Object.assign(new Error(`The tool's install failed (${error.status ?? error.code}). ${said}`), { toolDown: typeof error.status === "number" && error.status !== NOT_STARTED && !network });
  }
}

/** `{ tools, call(name, args) -> { isError, text }, close() }` for the server `command` starts. */
export async function startMcp({ command, args, cwd, env, stop, timeoutMs = 60_000 }) {
  const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  let said = "";
  child.stderr.on("data", (chunk) => (said = tail(said + chunk)));
  const waiting = new Map();
  let next = 0;
  let gone = null;
  const end = (why, toolDown) => {
    gone ??= Object.assign(new Error(why), { toolDown });
    for (const { reject } of waiting.values()) reject(gone);
    waiting.clear();
  };
  child.on("error", (error) => end(`The MCP server did not start: ${error.message}`, false));
  child.on("exit", (code) => end(`The MCP server ended with ${code}${said && `\n${said}`}`, code !== NOT_STARTED));
  child.stdin.on("error", () => {});
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message === null || typeof message !== "object") return; // A stray line can be JSON too.
    waiting.get(message.id)?.resolve(message);
    waiting.delete(message.id);
  });
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(gone);
      const id = ++next;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(Object.assign(new Error(`${method} had no answer in ${timeoutMs / 1000} s`), { noAnswer: true }));
      }, timeoutMs);
      const settle = (done) => (value) => {
        clearTimeout(timer);
        done(value);
      };
      waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const close = async () => {
    if (child.exitCode !== null || child.signalCode !== null || gone) return stop?.();
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    const hard = setTimeout(() => child.kill("SIGKILL"), 5000);
    await ended;
    clearTimeout(hard);
    stop?.();
  };
  try {
    await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "ax-feel", version: "1" } });
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    const listed = await request("tools/list", {});
    if (!listed.result?.tools?.length) throw new Error("The MCP server lists no tools");
    return {
      tools: listed.result.tools,
      async call(name, args) {
        const { result, error } = await request("tools/call", { name, arguments: args });
        if (error) return { isError: true, text: error.message };
        return { isError: result.isError === true, text: (result.content ?? []).map((part) => part.text ?? `[${part.type}]`).join("\n") };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** The same server with argument `from` listed as `to`, so it refuses what its own description asks for. */
export function brokenOnPurpose(server, { from, to }) {
  const rename = (schema) => {
    if (!schema?.properties?.[from]) return schema;
    const { [from]: moved, ...rest } = schema.properties;
    return { ...schema, properties: { ...rest, [to]: moved }, ...(schema.required ? { required: schema.required.map((name) => (name === from ? to : name)) } : {}) };
  };
  return { ...server, tools: server.tools.map((tool) => ({ ...tool, inputSchema: rename(tool.inputSchema) })) };
}
