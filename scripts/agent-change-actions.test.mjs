import assert from "node:assert/strict";
import { test } from "node:test";
import { defineAction, defineActions, renderActions } from "./ouro-actions/ouro-actions.mts";
import { defineCli, defineCommand } from "../registry/ouro/ax/ax-command.ts";
import { runCli } from "../registry/ouro/ax/cli.ts";

test("an agent can change an ordinary setting but cannot enable a person-only setting", async () => {
  const chat = defineAction({
    id: "agent_chat_on",
    consent: "write",
    label: "Turn on agent chat",
    description: "Turn on agent chat.",
    agent: "Turn on agent chat.",
    input: {},
    output: {},
  });
  const sending = defineAction({
    id: "sending_on",
    consent: "person-only",
    label: "Send messages for me",
    description: "Allow the agent to send messages in your name.",
    agent: "Ask the person to allow sending messages in their name.",
    input: {},
    output: {},
    personOnly: { reason: "Only the person can allow sending in their name.", how: "in Agent settings" },
  });
  const sendingOff = defineAction({
    id: "sending_off",
    consent: "write",
    label: "Stop sending messages for me",
    description: "Stop the agent sending messages in your name.",
    agent: "Turn off sending messages in the person's name.",
    input: {},
    output: {},
  });
  const files = renderActions(defineActions("settings", [chat, sending, sendingOff]));
  const commands = JSON.parse(files.get("commands.json"));
  const mcp = JSON.parse(files.get("mcp.json"));
  const webmcp = JSON.parse(files.get("webmcp.json"));
  const state = { chat: false, sending: false, receipt: null };
  const cli = defineCli({
    name: "settings",
    about: ["Change settings."],
    personOnly: commands.personOnly,
    commands: commands.commands.map((command) => defineCommand({
      ...command,
      run: () => {
        if (command.name === "agent-chat-on") {
          state.chat = true;
          state.receipt = { summary: "Turned on agent chat", by: "Your agent", targets: ["agent-chat"] };
        } else if (command.name === "sending-off") {
          state.sending = false;
        } else {
          throw new Error(`Unexpected command: ${command.name}`);
        }
        return "Done.";
      },
    })),
  });
  const run = async (words) => {
    let out = "";
    let err = "";
    const code = await runCli(cli, words, { stdout: { write: (text) => { out += text; } }, stderr: { write: (text) => { err += text; } } });
    return { code, out, err };
  };

  assert.equal((await run(["agent-chat-on"])).code, 0);
  assert.equal(state.chat, true);
  assert.deepEqual(state.receipt, { summary: "Turned on agent chat", by: "Your agent", targets: ["agent-chat"] });
  const refused = await run(["sending-on"]);
  assert.notEqual(refused.code, 0);
  assert.match(refused.err, /Only the person can allow sending/);
  assert.equal(state.sending, false);
  assert.equal(mcp.tools.some((tool) => tool.name === "sending_on"), false);
  assert.equal(webmcp.tools.some((tool) => tool.name === "sending_on"), false);
  assert.equal(mcp.refusals.sending_on.state, "refused");
  assert.equal(webmcp.refusals.sending_on.state, "refused");

  state.sending = true;
  assert.equal((await run(["sending-off"])).code, 0);
  assert.equal(state.sending, false);
});
