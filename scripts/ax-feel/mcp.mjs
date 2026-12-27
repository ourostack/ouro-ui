// Starts a tool's MCP server over stdio and calls it as a host does.
import { spawn } from "node:child_process";
import readline from "node:readline";

/** The only environment a tool under trial gets: where programs are and a new home folder, never this process's logins. */
export const trialEnvironment = (home) => ({ PATH: process.env["PATH"], HOME: home, TMPDIR: home, LANG: "C.UTF-8", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Nora", GIT_AUTHOR_EMAIL: "nora@example.com", GIT_COMMITTER_NAME: "Nora", GIT_COMMITTER_EMAIL: "nora@example.com" });

/** Runs a command as it is. For tests and for trying a suite by hand: only for code you trust, since it can read what you can. */
export const bare = ({ command, args }) => ({ command, args });

/**
 * Runs a command in a container that sees only the folders it is given. The tool under trial may be anybody's branch, and
 * run by itself it could read the Copilot login out of this process. The network is off unless a command needs it.
 */
export const contained = (image) => ({ command, args, cwd, env = {}, folders, network = false }) => ({
  command: "docker",
  args: ["run", "--rm", "-i", "--init", "--cap-drop=ALL", "--security-opt=no-new-privileges", `--user=${process.getuid()}:${process.getgid()}`, ...(network ? [] : ["--network=none"]),
    ...folders.map((folder) => `--volume=${folder}:${folder}`), `--workdir=${cwd}`, ...Object.entries(env).filter(([name]) => name !== "PATH").map(([name, value]) => `--env=${name}=${value}`), image, command, ...args],
});

/** `{ tools, call(name, args) -> { isError, text }, close() }` for the server `command` starts. */
export async function startMcp({ command, args, cwd, env, timeoutMs = 60_000 }) {
  const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "ignore"] });
  const waiting = new Map();
  let next = 0;
  let gone = null;
  const end = (why) => {
    gone ??= new Error(why);
    for (const { reject } of waiting.values()) reject(gone);
    waiting.clear();
  };
  child.on("error", (error) => end(`The MCP server did not start: ${error.message}`));
  child.on("exit", (code) => end(`The MCP server ended with ${code}`));
  child.stdin.on("error", () => {});
  readline.createInterface({ input: child.stdout }).on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    waiting.get(message.id)?.resolve(message);
    waiting.delete(message.id);
  });
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      if (gone) return reject(gone);
      const id = ++next;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(`${method} had no answer in ${timeoutMs / 1000} s`));
      }, timeoutMs);
      const settle = (done) => (value) => {
        clearTimeout(timer);
        done(value);
      };
      waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  const close = async () => {
    if (child.exitCode !== null || child.signalCode !== null || gone) return;
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    const hard = setTimeout(() => child.kill("SIGKILL"), 5000);
    await ended;
    clearTimeout(hard);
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
