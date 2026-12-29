import { test } from "node:test";
import assert from "node:assert/strict";
import { checkInput, defineCli, defineCommand, exampleArgv, findCommand, inputSchema, invocation, parse, toArgv, usageOf, type Parsed } from "#ouro-ax/ax-command.ts";
import { renderCommand } from "#ouro-ax/help.ts";
import { AxError } from "#ouro-ax/problem.ts";
import { DEFAULT_OUTCOME_EXITS } from "#ouro-ax/outcome.ts";
import { exampleCli as cli } from "#ouro-ax/example-cli.ts";

const run = (argv: string[]) => {
  const p = parse(cli, argv);
  assert.equal(p.kind, "run");
  return p as Parsed;
};
const refusal = (argv: string[]) => {
  try {
    parse(cli, argv);
  } catch (e) {
    assert.ok(e instanceof AxError);
    return e.shape;
  }
  throw new Error(`${argv.join(" ")} parsed`);
};

test("argv parses to the command and typed input: rest text, numbers, enums, --json", () => {
  const p = run(["post", "abc123", "Running", "late", "--why=Jo asked", "--tone", "markdown", "--json"]);
  assert.equal(p.command.name, "post");
  assert.deepEqual(p.input, { room: "abc123", text: "Running late", why: "Jo asked", tone: "markdown", json: true });
  assert.equal(p.json, true);
  assert.deepEqual(run(["rooms", "--limit", "5"]).input, { limit: 5 });
  assert.deepEqual(run(["note", "abc123", "--", "--not-a-flag"]).input, { room: "abc123", text: "--not-a-flag" });
});

test("help is asked three ways", () => {
  assert.deepEqual(parse(cli, ["help"]), { kind: "help", topic: undefined, json: false });
  assert.deepEqual(parse(cli, ["help", "post", "--json"]), { kind: "help", topic: "post", json: true });
  assert.deepEqual(parse(cli, ["post", "-h"]), { kind: "help", topic: "post", json: false, command: cli.commands.find((c) => c.name === "post") });
  assert.deepEqual(parse(cli, ["--help"]), { kind: "help", topic: undefined, json: false });
});

test("every refusal names the exact command to run instead", () => {
  assert.equal(refusal(["rooms", "--limt", "5"]).fix, "notes rooms --limit 5");
  assert.match(refusal(["rooms", "--zzzzzz"]).problem, /there is no --zzzzzz; its flags are --limit/);
  assert.equal(refusal(["rooms", "--limit", "500"]).fix, "notes rooms --limit 100");
  assert.equal(refusal(["rooms", "--limit"]).fix, "notes rooms --limit <N>");
  assert.equal(refusal(["post", "abc123", "hi", "--why", "x", "--tone", "markdwn"]).fix, "notes post abc123 hi --why x --tone markdown");
  assert.equal(refusal(["note"]).fix, "notes rooms, then notes note <room>");
  assert.equal(refusal(["note", "abc123"]).fix, "notes note abc123 <text>");
  assert.equal(refusal(["rooms", "extra"]).code, "extra-arg");
  assert.equal(refusal(["rooms", "extra"]).fix, "notes rooms");
  assert.deepEqual([refusal(["rooms", "--limit", "1", "--limit", "2"]).code, refusal(["rooms", "--limit", "1", "--limit", "2"]).fix], ["duplicate-flag", "notes rooms --limit 1"]);
  assert.equal(refusal(["rooms", "--json=yes"]).code, "bad-value");
  assert.deepEqual(refusal(["edit", "x"]), { code: "ambiguous", exit: 2, thing: "edit", problem: '"edit" could mean 2 things, so it does nothing: a note only you see; or a message other people see', fix: "notes note x <text> or notes post x <text> --why <why>" });
  assert.equal(refusal(["romos"]).fix, "notes rooms");
  assert.equal(refusal(["zzzzzzzz"]).fix, "notes --help");
  assert.equal(refusal([]).code, "no-command");
});

test("a number out of range gets the nearest allowed number as its fix: the most when too big, else the least", () => {
  assert.deepEqual(refusal(["rooms", "--limit", "2000"]), { code: "bad-value", exit: 2, thing: "rooms", problem: '--limit takes a number from 1 to 100, not "2000"', fix: "notes rooms --limit 100" });
  assert.equal(refusal(["rooms", "--limit", "101"]).fix, "notes rooms --limit 100");
  assert.equal(refusal(["rooms", "--limit", "0"]).fix, "notes rooms --limit 1");
  assert.equal(refusal(["rooms", "--limit", "many"]).fix, "notes rooms --limit 1");
  assert.equal(refusal(["rooms", "--limit=   "]).fix, "notes rooms --limit 1");
  const open = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "wait", summary: "W.", effect: "private", flags: { seconds: { type: "number", description: "S.", min: 5 }, times: { type: "number", description: "T." } } })] });
  const fixOf = (argv: string[]) => {
    try {
      parse(open, argv);
    } catch (e) {
      assert.ok(e instanceof AxError);
      return e.shape.fix;
    }
    throw new Error(`${argv.join(" ")} parsed`);
  };
  assert.equal(fixOf(["wait", "--seconds", "2"]), "t wait --seconds 5");
  assert.equal(fixOf(["wait", "--times", "often"]), "t wait --times 1");
});

test("exclusiveMinimum: a number must be more than it, on the command line, in an MCP call and as a default", () => {
  const scale = (over: object) => defineCli({ name: "t", about: [], commands: [defineCommand({ name: "scale", summary: "S.", effect: "private", flags: { factor: { type: "number", description: "F.", exclusiveMinimum: 0, ...over } }, run: () => null })] });
  const shapeOf = (act: () => unknown) => {
    try {
      act();
    } catch (e) {
      assert.ok(e instanceof AxError);
      return [e.shape.problem, e.shape.fix];
    }
    return null;
  };
  const cli = scale({});
  const factor = (raw: string, c = cli) => shapeOf(() => parse(c, ["scale", "--factor", raw]));
  const called = (value: number, c = cli) => shapeOf(() => checkInput(c, c.commands[0]!, { factor: value }));
  assert.equal(factor("0.5"), null);
  assert.equal(called(0.5), null);
  assert.deepEqual(factor("0"), ['--factor takes a number more than 0, not "0"', "t scale --factor 1"]);
  assert.deepEqual(called(0), ['"factor" is out of range (more than 0 to -)', '{"factor":1}']);
  assert.deepEqual(inputSchema(cli, cli.commands[0]!).properties.factor, { type: "number", description: "F.", exclusiveMinimum: 0 });
  // The suggested number fits under a max too: 1 when 1 is allowed, else halfway.
  assert.deepEqual(factor("0", scale({ max: 1 })), ['--factor takes a number more than 0 and at most 1, not "0"', "t scale --factor 1"]);
  assert.deepEqual(called(0, scale({ max: 0.5 })), ['"factor" is out of range (more than 0 to 0.5)', '{"factor":0.25}']);
  assert.equal(factor("9", scale({ max: 4 }))![1], "t scale --factor 4");
  assert.throws(() => scale({ default: 0 }), /--factor's default 0 is outside its range\. Fix: default: 1\./);
  assert.throws(() => scale({ default: "2", exclusiveMinimum: 2.5 }), /Fix: default: 3\./);
  assert.throws(() => scale({ default: -1 }), /--factor's default -1 is outside its range\. Fix: default: 1\./);
  assert.doesNotThrow(() => scale({ default: 0.5 }));
  assert.equal(factor("-1")![1], "t scale --factor 1");
  assert.deepEqual(called(-1), ['"factor" is out of range (more than 0 to -)', '{"factor":1}']);
  // A number sent as text gets a fix that fits too.
  assert.deepEqual(called("0" as never), ['"factor" is a number, not string', '{"factor":1}']);
  assert.equal(called("2" as never)![1], '{"factor":2}');
  assert.equal(called("9" as never, scale({ max: 4 }))![1], '{"factor":4}');
  // Where adding one rounds back to the limit, the suggestion still fits.
  for (const [exclusiveMinimum, max] of [[1, 1 + Number.EPSILON], [2 ** 53, undefined], [-1e300, undefined]] as const) {
    const edge = scale({ exclusiveMinimum, ...(max === undefined ? {} : { max }) });
    const { factor: fixed } = JSON.parse(called(exclusiveMinimum, edge)![1]!) as { factor: number };
    assert.equal(called(fixed, edge), null, `${fixed} is refused`);
  }
  // Limits no value can meet, and two lower limits, are refused where the command is declared.
  assert.throws(() => scale({ max: 0 }), /--factor's max 0 leaves no value more than exclusiveMinimum 0\./);
  assert.throws(() => scale({ min: 0 }), /--factor has both min and exclusiveMinimum, two lower limits\./);
  assert.throws(() => scale({ exclusiveMinimum: NaN }), /--factor's exclusiveMinimum is NaN\. Fix: a number/);
  assert.throws(() => scale({ type: "string" }), /--factor takes no number, so it takes no exclusiveMinimum\./);
});

test("multi-word commands: the longest name wins, a bare group word lists its commands", () => {
  const c = defineCli({
    name: "t",
    about: ["t"],
    commands: [
      defineCommand({ name: "draft set", summary: "Set.", effect: "private", args: [{ name: "conversation", description: "c", required: true }] }),
      defineCommand({ name: "draft show", summary: "Show.", effect: "private", readOnly: true }),
    ],
  });
  assert.equal(findCommand(c, ["draft", "set", "x"])?.used, 2);
  assert.throws(() => parse(c, ["draft"]), /"draft" needs one of draft set, draft show\. Fix: t help draft\./);
  assert.throws(() => parse(c, ["draft", "sett", "x"]), /there is no "draft sett".* Fix: t draft set x\./);
});

test("a loose command passes unknown flags and extra words through", () => {
  const c = defineCli({ name: "t", about: ["t"], commands: [defineCommand({ name: "legacy", summary: "Old.", effect: "private", loose: true })] });
  const p = parse(c, ["legacy", "a", "--x", "1", "--y", "--json=yes"]) as Parsed;
  assert.deepEqual(p.unchecked, { x: "1", y: true, json: "yes", _: "a" });
});

test("definitions are checked when the tool is built: names, rest last, examples that parse", () => {
  const cmd = (over: object) => defineCommand({ name: "a", summary: "A.", effect: "private", ...over });
  assert.throws(() => defineCli({ name: "t", about: [], commands: [cmd({}), cmd({})] }), /two commands are named "a"/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [cmd({ args: [{ name: "x", description: "", rest: true }, { name: "y", description: "" }] })] }), /must be the last argument/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [cmd({ examples: ["t a --nope"] })] }), /the example "t a --nope" does not parse/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [cmd({})], ambiguous: { a: [] } }), /both a command and an ambiguous word/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [cmd({})], outcomeExits: { ...DEFAULT_OUTCOME_EXITS, uncertain: "possibly done" } }), /no code named "possibly done"/);
  assert.deepEqual(exampleArgv("t", `"x" | t a - --why y`), ["a", "-", "--why", "y"]);
  assert.deepEqual(exampleArgv("t", "t watch | grep x"), ["watch"]);
  assert.equal(exampleArgv("t", "other a"), null);
  assert.deepEqual(exampleArgv("t", `t a "two words" 'single quoted'`), ["a", "two words", "single quoted"]);
});

test("a command's own why flag replaces the generated one in help, the unknown-flag error and the input schema", () => {
  const description = 'Who asked you, by name, and what they said, like "Riley asked me to post the banner".';
  const t = defineCli({
    name: "t",
    about: [],
    commands: [
      defineCommand({ name: "post", summary: "P.", effect: "others", flags: { why: { type: "string", required: true, placeholder: '"<who asked>"', description }, tone: { type: "string", description: "Tone." } }, examples: ['t post --why "Riley asked"'] }),
      defineCommand({ name: "tidy", summary: "T.", effect: "private", why: "none" }),
    ],
  });
  const post = findCommand(t, ["post"])!.command;
  const problem = (argv: string[]) => {
    try {
      parse(t, argv);
    } catch (e) {
      assert.ok(e instanceof AxError);
      return e.shape.problem;
    }
    throw new Error("parsed");
  };
  assert.equal(problem(["post", "--zzzzzz"]), "there is no --zzzzzz; its flags are --why, --tone");
  assert.equal(problem(["tidy", "--zzzzzz"]), "there is no --zzzzzz; it takes no flags of its own");
  assert.deepEqual(inputSchema(t, post).properties.why, { type: "string", description });
  assert.deepEqual(inputSchema(t, post).required, ["why"]);
  const help = renderCommand(t, post, 80);
  assert.equal(help.split("\n").filter((line) => line.trimStart().startsWith("--why")).length, 1);
  assert.match(help, /by name/);
  assert.doesNotMatch(help, /it is logged with the action/);
});

test("usage, the input schema and toArgv come from the same definition", () => {
  const post = findCommand(cli, ["post"])!.command;
  assert.equal(usageOf(cli, post), 'post <room> <text...>|- [--why "<reason and requester, if any>"] [--dry-run] [--tone plain|markdown]');
  assert.deepEqual(inputSchema(cli, post), {
    type: "object",
    properties: {
      room: { type: "string", description: "The room's short id." },
      text: { type: "string", description: "The message." },
      why: { type: "string", description: "Why you are acting and who requested it, if anyone. Logged with the action." },
      "dry-run": { type: "boolean", description: "Show what it would do and who would see it, and do nothing." },
      tone: { type: "string", enum: ["plain", "markdown"], description: "How the text is formatted." },
    },
    required: ["room", "text"],
    additionalProperties: false,
  });
  assert.deepEqual(toArgv(cli, post, { room: "abc123", text: "-starts with a dash\nand two lines", why: "Jo asked", tone: "plain" }), { argv: ["post", "abc123", "-", "--why", "Jo asked", "--tone", "plain"], stdin: "-starts with a dash\nand two lines" });
});

test("checkInput refuses a bad MCP call with the arguments to send instead", () => {
  const post = findCommand(cli, ["post"])!.command;
  const shape = (raw: unknown) => {
    try {
      checkInput(cli, post, raw);
    } catch (e) {
      assert.ok(e instanceof AxError);
      return e.shape;
    }
    throw new Error("accepted");
  };
  assert.deepEqual(shape({ room: "abc123" }), { code: "missing-arg", exit: 2, thing: "post", problem: 'needs "text": The message.', fix: '{"room":"abc123","text":"<text>"}' });
  assert.equal(shape({ rom: "abc123", text: "hi", why: "x" }).fix, '{"text":"hi","why":"x","room":"abc123"}');
  assert.equal(shape({ room: "abc123", text: "hi", why: "x", tone: "markdwn" }).fix, '{"room":"abc123","text":"hi","why":"x","tone":"markdown"}');
  assert.equal(shape({ room: 5, text: "hi", why: "x" }).fix, '{"room":"5","text":"hi","why":"x"}');
  const rooms = findCommand(cli, ["rooms"])!.command;
  assert.throws(() => checkInput(cli, rooms, { limit: 0 }), /out of range/);
  assert.deepEqual(checkInput(cli, post, { room: "abc123", text: "hi", why: "x", tone: null }), { room: "abc123", text: "hi", why: "x" });
});

test("an argument and a flag of one name are refused when the tool is built", () => {
  assert.throws(() => defineCli({ name: "t", about: [], commands: [defineCommand({ name: "send", summary: "S.", effect: "private", args: [{ name: "text", description: "T." }], flags: { text: { type: "string", description: "T." } } })] }), /send: <text> and --text share one input key\. Fix: rename one\./);
});

test("a flag's value may start with -- unless it is one of the command's flags", () => {
  const t = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "say", summary: "S.", effect: "private", flags: { text: { type: "string", description: "T." }, loud: { type: "boolean", description: "L." } } })] });
  assert.deepEqual((parse(t, ["say", "--text", "--- Running late"]) as Parsed).input, { text: "--- Running late" });
  assert.throws(() => parse(t, ["say", "--text", "--loud"]), /--text needs a value/);
  assert.throws(() => parse(t, ["say", "--text", "--loud=true"]), /--text needs a value/);
});

test("unless takes several flags, for an argument and for a flag; help and the schema say so", () => {
  const t = defineCli({
    name: "t",
    about: [],
    commands: [
      defineCommand({
        name: "send",
        summary: "S.",
        effect: "others",
        args: [{ name: "words", description: "W.", required: true, rest: true, unless: ["text", "draft"] }],
        flags: { text: { type: "string", description: "T." }, draft: { type: "boolean", description: "D." }, why: { type: "string", description: "Why.", required: true, unless: "why-file" }, "why-file": { type: "string", description: "F." } },
      }),
    ],
  });
  assert.deepEqual((parse(t, ["send", "--draft", "--why-file", "w.txt"]) as Parsed).input, { draft: true, "why-file": "w.txt" });
  assert.throws(() => parse(t, ["send", "--why", "x"]), /needs <words> \(or --text, --draft\)/);
  assert.throws(() => parse(t, ["send", "hi"]), /needs --why: Why\. Fix: t send hi --why <why>\./);
  const send = findCommand(t, ["send"])!.command;
  const schema = inputSchema(t, send);
  assert.deepEqual(schema.required, []);
  assert.equal(schema.properties?.["why"]?.description, "Why. Not needed with why-file.");
  assert.equal(schema.properties?.["words"]?.description, "W. Not needed with text or draft.");
  assert.match(renderCommand(t, send), /Why\. Required unless --why-file\./);
  assert.throws(() => checkInput(t, send, { why: "x" }), /needs "words" \(or "text", "draft"\)/);
  assert.throws(() => checkInput(t, send, { text: "x" }), /needs "why" \(or "why-file"\)/);
  assert.deepEqual(checkInput(t, send, { text: "x", "why-file": "w" }), { text: "x", "why-file": "w" });
  const h = defineCli({ name: "h", about: [], commands: [defineCommand({ name: "a", summary: "A.", effect: "private", flags: { b: { type: "string", description: "B.", required: true, unless: ["c", "d"] }, c: { type: "boolean", description: "C." } } })] });
  assert.match(renderCommand(h, h.commands[0]!), /B\. Required unless --c or --d\./);
  assert.throws(() => checkInput(h, h.commands[0]!, {}), /needs "b" \(or "c", "d"\)/);
});

test("global flags may come before the command's words", () => {
  const t = defineCli({ name: "t", about: [], globalFlags: { agent: { type: "string", description: "A." }, quiet: { type: "boolean", description: "Q." } }, commands: [defineCommand({ name: "look", summary: "L.", effect: "private", readOnly: true })] });
  assert.deepEqual((parse(t, ["--json", "--agent", "a1", "--quiet", "look"]) as Parsed).input, { json: true, agent: "a1", quiet: true });
  assert.deepEqual((parse(t, ["--agent=a1", "look"]) as Parsed).input, { agent: "a1" });
  assert.deepEqual(parse(t, ["--json", "--help"]), { kind: "help", topic: undefined, json: true });
});

test("an unknown flag's fix drops its value once the command's words are all given; a sensitive value is never printed back", () => {
  const t = defineCli({
    name: "t",
    about: [],
    commands: [defineCommand({ name: "edit", summary: "E.", effect: "private", args: [{ name: "ref", description: "R." }, { name: "text", description: "T." }], flags: { intent: { type: "string", description: "I.", sensitive: true }, level: { type: "number", description: "L.", sensitive: true } } })],
  });
  const shape = (argv: string[]) => {
    try {
      parse(t, argv);
    } catch (e) {
      return (e as AxError).shape;
    }
    throw new Error("parsed");
  };
  assert.equal(shape(["edit", "x", "y", "--again", "a3fd4e"]).fix, "t edit x y");
  assert.equal(shape(["edit", "x", "--again", "a3fd4e"]).fix, "t edit x a3fd4e");
  assert.equal(shape(["edit", "x", "y", "--intent", "secret1", "--intent", "secret2"]).fix, "t edit x y --intent <intent>");
  assert.equal(shape(["edit", "x", "y", "--intent=secret1", "--intent=secret2"]).fix, 't edit x y "--intent=<intent>"');
  assert.equal(shape(["edit", "x", "y", "--level", "high"]).problem, "--level takes a number, not the value given");
});

test("list and required flags, examples that name another tool, a shorter command after a longer one, and toArgv's forms", () => {
  const t = defineCli({
    name: "t",
    about: [],
    commands: [
      defineCommand({ name: "draft set", summary: "Set.", effect: "private", args: [{ name: "conversation", description: "C.", required: true }], flags: { ids: { type: "list", description: "Ids." }, mode: { type: "string", description: "Mode.", required: true }, quiet: { type: "boolean", description: "Q." } }, examples: ["see also: other draft set"] }),
      defineCommand({ name: "draft", summary: "Show the draft.", effect: "private" }),
    ],
  });
  const set = findCommand(t, ["draft", "set", "x"])!;
  assert.equal(set.used, 2);
  assert.equal(findCommand(t, ["draft"])!.command.name, "draft");
  assert.equal(usageOf(t, set.command), "draft set <conversation> --mode <mode> [--ids <ids,ids>] [--quiet]");
  assert.deepEqual((parse(t, ["draft", "set", "c1", "--ids", "a,b c", "--mode", "m"]) as Parsed).input, { conversation: "c1", ids: ["a", "b", "c"], mode: "m" });
  assert.throws(() => parse(t, ["draft", "set", "c1"]), (e: AxError) => e.shape.code === "missing-flag" && e.shape.problem === "needs --mode: Mode" && e.shape.fix === "t draft set c1 --mode <mode>");
  const schema = inputSchema(t, set.command);
  assert.deepEqual(schema.properties["ids"], { type: "array", description: "Ids.", items: { type: "string" } });
  assert.deepEqual(schema.required, ["conversation", "mode"]);
  assert.throws(() => checkInput(t, set.command, { conversation: "c", mode: "m", ids: "a" }), /"ids" is an array of strings, not string/);
  assert.throws(() => checkInput(t, set.command, { conversation: "c", mode: "m", ids: [1] }), /"ids" is an array of strings, not array/);
  assert.throws(() => checkInput(t, set.command, { conversation: "c" }), (e: AxError) => e.shape.code === "missing-arg" && e.shape.fix === '{"conversation":"c","mode":"<mode>"}');
  assert.throws(() => checkInput(t, set.command, ["x"]), /needs "conversation"/);
  assert.throws(() => checkInput(t, set.command, null), /needs "conversation"/);
  assert.deepEqual(toArgv(t, set.command, { conversation: "c", ids: ["a", "b"], quiet: true, mode: "m" }), { argv: ["draft", "set", "c", "--ids", "a,b", "--mode", "m", "--quiet"], stdin: null });
  assert.deepEqual(toArgv(t, set.command, { quiet: false }), { argv: ["draft", "set"], stdin: null });
  const bare = findCommand(t, ["draft"])!.command;
  assert.deepEqual(toArgv(t, bare, {}), { argv: ["draft"], stdin: null });
  assert.throws(() => checkInput(t, bare, { x: 1 }), /there is no argument "x"; it takes none/);
});

test("-h as a flag's value is the value, a rest list keeps its words apart, and an ambiguous phrase refuses", () => {
  const t = defineCli({
    name: "t",
    about: [],
    ambiguous: { "draft send": [{ means: "send the draft others will see", use: "send <conversation> --draft --why <why>" }] },
    commands: [
      defineCommand({ name: "calendar", summary: "C.", effect: "private", flags: { category: { type: "string", description: "Cat." }, all: { type: "boolean", description: "All." } } }),
      defineCommand({ name: "tag", summary: "T.", effect: "private", args: [{ name: "ref", description: "R.", required: true }, { name: "names", description: "N.", rest: "list" }] }),
      defineCommand({ name: "draft", summary: "D.", effect: "private", args: [{ name: "what", description: "W." }] }),
      defineCommand({ name: "draft set", summary: "S.", effect: "private" }),
    ],
  });
  assert.deepEqual((parse(t, ["calendar", "--category", "-h"]) as Parsed).input, { category: "-h" });
  assert.deepEqual(parse(t, ["calendar", "--all", "-h"]), { kind: "help", topic: "calendar", json: false, command: t.commands[0] });
  assert.deepEqual(parse(t, ["--json", "-h"]), { kind: "help", topic: undefined, json: true });
  assert.deepEqual((parse(t, ["tag", "x", "Q&A", "launch plan", "-wip"]) as Parsed).input, { ref: "x", names: ["Q&A", "launch plan", "-wip"] });
  const tag = findCommand(t, ["tag"])!.command;
  assert.deepEqual(inputSchema(t, tag).properties["names"], { type: "array", items: { type: "string" }, description: "N." });
  assert.deepEqual(toArgv(t, tag, { ref: "x", names: ["a b", "c"] }), { argv: ["tag", "x", "a b", "c"], stdin: null });
  assert.deepEqual(checkInput(t, tag, { ref: "x", names: ["a"] }), { ref: "x", names: ["a"] });
  assert.throws(() => parse(t, ["draft", "send", "c1"]), (e: AxError) => e.shape.code === "ambiguous" && e.shape.thing === "draft send" && e.shape.fix === "t send <conversation> --draft --why <why>");
  assert.deepEqual((parse(t, ["draft", "other"]) as Parsed).input, { what: "other" });
  const two = defineCli({ name: "u", about: [], ambiguous: { edit: [{ means: "a note", use: "note" }], "edit sent": [{ means: "a sent message", use: "edit-sent" }] }, commands: [defineCommand({ name: "note", summary: "N.", effect: "private" })] });
  assert.throws(() => parse(two, ["edit", "sent", "x"]), (e: AxError) => e.shape.thing === "edit sent");
  assert.throws(() => parse(two, ["edit", "x"]), (e: AxError) => e.shape.thing === "edit");
  assert.throws(() => defineCli({ name: "t", about: [], ambiguous: { "draft set": [] }, commands: [defineCommand({ name: "draft set", summary: "S.", effect: "private" })] }), /"draft set" is both a command and an ambiguous word/);
});

test("an ambiguous word's fix carries the words and flags the agent gave, in each meaning's command", () => {
  assert.equal(refusal(["edit"]).fix, "notes note <room> <text> or notes post <room> <text> --why <why>");
  assert.equal(refusal(["edit", "abc123", "Thursday?", "--tone", "plain", "--why", "Jo asked"]).fix, 'notes note abc123 "Thursday?" or notes post abc123 "Thursday?" --tone plain --why "Jo asked"');
  assert.equal(refusal(["edit", "abc123", "x", "--why=Jo", "--dry-run", "--json"]).fix, "notes note abc123 x or notes post abc123 x --why Jo --dry-run");
  const tool = defineCli({
    name: "t",
    about: [],
    ambiguous: {
      edit: [
        { means: "a draft", use: "draft set {args} {flags}" },
        { means: "a sent message", use: 'edit-sent {args} {flags} --why "..."' },
        { means: "as written", use: "help edit" },
        { means: "no such command", use: "gone {args}" },
      ],
    },
    commands: [
      defineCommand({ name: "draft set", summary: "D.", effect: "private", args: [{ name: "conversation", description: "C.", required: true }, { name: "note", description: "N." }], flags: { text: { type: "string", description: "T." }, token: { type: "string", description: "K.", sensitive: true }, wide: { type: "boolean", description: "W." } }, run: () => null }),
      defineCommand({ name: "edit-sent", summary: "E.", effect: "others", args: [{ name: "message", description: "M.", required: true }, { name: "more", description: "R.", rest: true }], flags: { text: { type: "string", description: "T." } }, run: () => null }),
    ],
  });
  const fix = (argv: string[]) => {
    try {
      parse(tool, argv);
    } catch (e) {
      return (e as AxError).shape.fix;
    }
    return null;
  };
  assert.equal(fix(["edit", "c#1", "--text", "Thursday?", "--token", "s3cret", "--wide", "--zz"]), 't draft set c#1 --text "Thursday?" --token <token> --wide or t edit-sent c#1 --text "Thursday?" --why "..." or t help edit or t gone c#1');
  assert.equal(fix(["edit", "c#1", "--why", "Jo asked", "--text"]), 't draft set c#1 --text or t edit-sent c#1 --why "Jo asked" --text or t help edit or t gone c#1');
  assert.equal(fix(["edit"]), 't draft set <conversation> or t edit-sent <message> --why "..." or t help edit or t gone');
  assert.equal(fix(["edit", "a", "b", "c", "d"]), 't draft set a b c d or t edit-sent a b c d --why "..." or t help edit or t gone a b c d');
});

test("an unknown flag that is one of an argument's words gets that word as its fix", () => {
  const tool = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "calendar", summary: "C.", effect: "private", readOnly: true, args: [{ name: "range", description: "R.", values: ["today", "tomorrow", "week"] }], flags: { matters: { type: "boolean", description: "M." } }, run: () => [] })] });
  const shape = (argv: string[]) => {
    try {
      parse(tool, argv);
    } catch (e) {
      return (e as AxError).shape;
    }
    return null;
  };
  assert.deepEqual(shape(["calendar", "--week", "--matters"]), { code: "unknown-flag", exit: 2, thing: "calendar", problem: 'there is no --week; "week" is a word for <range>, without the dashes', fix: "t calendar week --matters" });
  assert.equal(shape(["calendar", "--mattres"])?.fix, "t calendar --matters");
  assert.equal(shape(["calendar", "--week=1"])?.fix, "t calendar");
  assert.equal(parse(tool, ["calendar", "week"]).kind, "run");
});

test("a word outside a required argument's values is refused with the usage exit, naming the word and the values, and the fix names the closest value", () => {
  const gate = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "gate", summary: "G.", effect: "private", readOnly: true, args: [{ name: "action", description: "A.", required: true, values: ["check", "wait", "init", "pre", "post", "show"] }], run: () => [] })] });
  const shape = (argv: string[]) => {
    try {
      parse(gate, argv);
    } catch (e) {
      return (e as AxError).shape;
    }
    return null;
  };
  assert.deepEqual(shape(["gate", "nope"]), { code: "bad-value", exit: 2, thing: "gate", problem: 'it takes check, wait, init, pre, post or show, not "nope"', fix: "t gate check" });
  assert.equal(shape(["gate", "chek"])?.fix, "t gate check");
  assert.equal(shape(["gate", "chek", "--json"])?.fix, "t gate check --json");
  assert.equal(parse(gate, ["gate", "wait"]).kind, "run");
});

test("a command other people see refuses a word outside an argument's values, with --why or without", () => {
  const tool = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "presence set", summary: "P.", effect: "others", args: [{ name: "state", description: "S.", required: true, values: ["available", "busy"] }], run: () => [] })] });
  const shape = (argv: string[]) => {
    try {
      parse(tool, argv);
    } catch (e) {
      return (e as AxError).shape;
    }
    return null;
  };
  assert.equal(shape(["presence", "set", "nope"])?.code, "bad-value");
  assert.deepEqual(shape(["presence", "set", "bsy", "--why", "Jo asked"]), { code: "bad-value", exit: 2, thing: "presence set", problem: 'it takes available or busy, not "bsy"', fix: 't presence set busy --why "Jo asked"' });
  assert.equal(parse(tool, ["presence", "set", "busy"]).kind, "run");
});

test("an optional argument's word outside its values is refused too; a valid word or none still parses as before", () => {
  const tool = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "gate", summary: "G.", effect: "private", readOnly: true, args: [{ name: "action", description: "A.", values: ["check", "wait"] }], run: () => [] })] });
  const refused = (argv: string[]) => {
    try {
      parse(tool, argv);
    } catch (e) {
      return (e as AxError).shape;
    }
    return null;
  };
  assert.deepEqual(refused(["gate", "nope"]), { code: "bad-value", exit: 2, thing: "gate", problem: 'it takes check or wait, not "nope"', fix: "t gate check" });
  assert.equal(refused(["gate", "waot"])?.fix, "t gate wait");
  assert.deepEqual(run2(tool, ["gate", "wait"]).input, { action: "wait" });
  assert.deepEqual(run2(tool, ["gate"]).input, {});
});

test("a list argument checks each of its words, and a free-text rest argument keeps its values as unchecked hints", () => {
  const pick = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "pick", summary: "P.", effect: "private", readOnly: true, args: [{ name: "days", description: "D.", rest: "list", values: ["mon", "tue"] }], run: () => [] })] });
  assert.deepEqual(run2(pick, ["pick", "mon", "tue"]).input, { days: ["mon", "tue"] });
  const shape = (argv: string[]) => {
    try {
      parse(pick, argv);
    } catch (e) {
      return (e as AxError).shape;
    }
    return null;
  };
  assert.equal(shape(["pick", "mon", "tues"])?.fix, "t pick mon tue");
  const say = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "say", summary: "S.", effect: "private", args: [{ name: "text", description: "T.", rest: true, values: ["hi"] }], run: () => null })] });
  assert.doesNotThrow(() => parse(say, ["say", "hello", "there"]));
  assert.equal((inputSchema(say, say.commands[0]!).properties as Record<string, { enum?: unknown }>).text?.enum, undefined);
});

test("an argument's values are its input schema's enum, and an MCP call outside them is refused as a flag's value is", () => {
  const tool = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "gate", summary: "G.", effect: "private", readOnly: true, args: [{ name: "action", description: "A.", required: true, values: ["check", "wait"] }, { name: "days", description: "D.", rest: "list", values: ["mon", "tue"] }], run: () => [] })] });
  const cmd = tool.commands[0]!;
  assert.deepEqual(inputSchema(tool, cmd).properties, {
    action: { type: "string", enum: ["check", "wait"], description: "A." },
    days: { type: "array", items: { type: "string", enum: ["mon", "tue"] }, description: "D." },
  });
  assert.deepEqual(checkInput(tool, cmd, { action: "wait", days: ["mon"] }), { action: "wait", days: ["mon"] });
  const refused = (raw: unknown) => {
    try {
      checkInput(tool, cmd, raw);
    } catch (e) {
      return (e as AxError).shape;
    }
    return null;
  };
  assert.deepEqual(refused({ action: "nope" }), { code: "bad-value", exit: 2, thing: "gate", problem: '"action" is one of check, wait, not "nope"', fix: '{"action":"check"}' });
  assert.deepEqual(refused({ action: "wait", days: ["tues"] }), { code: "bad-value", exit: 2, thing: "gate", problem: '"days" is one of mon, tue, not "tues"', fix: '{"action":"wait","days":["tue"]}' });
  // A list keeps its valid words, and a word with no close value takes the first.
  assert.deepEqual(refused({ action: "wait", days: ["mon", "zzzz"] }), { code: "bad-value", exit: 2, thing: "gate", problem: '"days" is one of mon, tue, not "zzzz"', fix: '{"action":"wait","days":["mon","mon"]}' });
});

test("a tool with a voice takes --quiet, which stays out of the input schema and argv", () => {
  const tool = defineCli({ name: "t", about: [], voice: { banner: ["Hello there."] }, commands: [defineCommand({ name: "list", summary: "L.", effect: "private", readOnly: true, run: () => [] })] });
  assert.deepEqual(run2(tool, ["--quiet", "list"]).input, { quiet: true });
  assert.deepEqual(inputSchema(tool, tool.commands[0]!).properties, {});
  assert.deepEqual(toArgv(tool, tool.commands[0]!, { quiet: true }).argv, ["list"]);
  const own = defineCli({ name: "t", about: [], voice: {}, globalFlags: { quiet: { type: "boolean", description: "Less." } }, commands: tool.commands });
  assert.equal(own.globalFlags["quiet"]!.description, "Less.");
  const none = defineCli({ name: "t", about: [], commands: tool.commands });
  assert.deepEqual(none.globalFlags, {});
  assert.deepEqual(none.voice, {});
  assert.throws(() => defineCli({ name: "t", about: [], voice: { empty: ["Nothing here \u{1F6B2}"] }, commands: [] }), /t: the voice's empty line "Nothing here .*" is not plain ASCII \(no emoji, curly quotes or tabs\)\. Fix: one line of plain ASCII, at most 72 characters\./);
});

function run2(tool: ReturnType<typeof defineCli>, argv: string[]): Parsed {
  const p = parse(tool, argv);
  assert.equal(p.kind, "run");
  return p as Parsed;
}

test("a person-only word refuses before anything runs, a longer command wins, and its declaration is checked", () => {
  const theirs = { reason: "You can't share the person's screen; only they can.", how: "with the share button" };
  const call = defineCli({ name: "call", about: [], commands: [defineCommand({ name: "share link", summary: "Share the link.", effect: "others" })], personOnly: { share: theirs, "camera on": theirs } });
  assert.throws(() => parse(call, ["share", "--json"]), (e: AxError) => e.shape.code === "person-only" && e.shape.thing === "share" && e.shape.exit === 2 && e.shape.fix === null);
  assert.throws(() => parse(call, ["camera", "on"]), (e: AxError) => e.shape.code === "person-only" && e.shape.thing === "camera on");
  assert.equal(parse(call, ["share", "link"]).kind, "run");
  assert.throws(() => defineCli({ name: "t", about: [], commands: [defineCommand({ name: "share", summary: "S.", effect: "private" })], personOnly: { share: theirs } }), /"share" is person-only and also a command or an ambiguous word/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [], ambiguous: { share: [] }, personOnly: { share: theirs } }), /"share" is person-only and also a command or an ambiguous word/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [], personOnly: { share: { reason: " ", how: "x" } } }), /^Error: t: person-only "share" needs reason, one line\. Fix: personOnly: \{ "share": \{ reason: "You can't <do it> for the person; only they can\.", how: "<where the person does it>" \} \}\.$/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [], personOnly: { share: { reason: "x", how: "a\nb" } } }), /needs how, one line/);
  assert.throws(() => defineCli({ name: "t", about: [], commands: [], personOnly: { share: { reason: "x" } as never } }), /needs how, one line/);
});

const images = defineCli({
  name: "ouro-images",
  about: ["Writes the sizes of a folder of pictures."],
  command: defineCommand({
    name: "images",
    summary: "Write each picture at the sizes the site uses.",
    effect: "private",
    examples: ["ouro-images site/showcase --out site/public/showcase"],
    args: [{ name: "folder", description: "The folder of pictures.", required: true }],
    flags: { out: { type: "string", description: "Where the sizes go." }, quiet: { type: "boolean", description: "No lines." } },
    run: (i) => ({ folder: i["folder"], out: i["out"] ?? "." }),
  }),
});
const imagesCommand = images.commands[0]!;
const refusalOf = (tool: ReturnType<typeof defineCli>, argv: string[]) => {
  try {
    parse(tool, argv);
  } catch (e) {
    assert.ok(e instanceof AxError);
    return e.shape;
  }
  throw new Error(`${argv.join(" ")} parsed`);
};

test("a tool with one command reads every token as the command's arguments and flags, with no command word", () => {
  const p = parse(images, ["site/showcase", "--out", "public", "--quiet"]) as Parsed;
  assert.equal(p.kind, "run");
  assert.equal(p.command, imagesCommand);
  assert.deepEqual(p.input, { folder: "site/showcase", out: "public", quiet: true });
  assert.equal((parse(images, ["--out", "x", "help"]) as Parsed).input["folder"], "help");
  assert.equal(usageOf(images, imagesCommand), "<folder> [--out <out>] [--quiet]");
  assert.deepEqual(toArgv(images, imagesCommand, { folder: "a", out: "b" }), { argv: ["a", "--out", "b"], stdin: null });
  assert.deepEqual(inputSchema(images, imagesCommand).required, ["folder"]);
});

test("a one-command tool's refusals and their fixes name no command word", () => {
  assert.equal(refusalOf(images, ["--out", "x"]).fix, "ouro-images <folder> --out x");
  assert.equal(refusalOf(images, ["site", "--ou", "x"]).fix, "ouro-images site --out x");
  assert.equal(refusalOf(images, ["a", "b"]).fix, "ouro-images a");
  assert.equal(refusalOf(images, ["a", "--out"]).fix, "ouro-images a --out <out>");
  assert.equal(refusalOf(images, []).fix, "ouro-images <folder>");
});

test("help is asked for a one-command tool with --help or -h, and the word help is reserved only as the first token", () => {
  assert.deepEqual(parse(images, ["--help"]), { kind: "help", topic: "images", json: false, command: imagesCommand });
  assert.deepEqual(parse(images, ["site", "-h"]), { kind: "help", topic: "images", json: false, command: imagesCommand });
  assert.deepEqual(parse(images, ["help"]), { kind: "help", topic: undefined, json: false });
  assert.deepEqual(parse(images, ["help", "--json"]), { kind: "help", topic: undefined, json: true });
});

test("defineCli needs command or commands, and takes both: the default beside the named commands", () => {
  const one = imagesCommand;
  assert.throws(() => defineCli({ name: "t", about: [] } as never), /^Error: t: defineCli needs command \(one thing to do\) or commands \(several\)\. Fix: command: defineCommand/);
  const merge = defineCommand({ name: "merge", summary: "M.", effect: "private", examples: ["t merge a"], args: [{ name: "dir", description: "D.", rest: "list" }], run: () => null });
  const both = defineCli({ name: "t", about: [], command: one, commands: [merge] });
  assert.equal(both.single, false);
  assert.equal(both.defaultCommand, one);
  assert.deepEqual(
    both.commands.map((c) => c.name),
    ["images", "merge"],
  );
  assert.equal(defineCli({ name: "t", about: [], commands: [merge] }).defaultCommand, null);
  assert.equal(defineCli({ name: "t", about: [], command: one }).defaultCommand, one);
  const meanings = [{ means: "a note", use: "note {args}" }];
  assert.doesNotThrow(() => defineCli({ name: "t", about: [], command: one, commands: [merge], ambiguous: { edit: meanings }, personOnly: { unmute: { reason: "x", how: "y" } }, groups: {} }));
  assert.throws(() => defineCli({ name: "t", about: [], command: one, ambiguous: { edit: meanings } } as never), /^Error: t: ambiguous name command words, and a tool with command has none\. Fix: remove it, or define commands instead\.$/);
  assert.throws(() => defineCli({ name: "t", about: [], command: one, personOnly: { unmute: { reason: "x", how: "y" } }, groups: {} } as never), /^Error: t: personOnly, groups name command words.*Fix: remove them/);
  assert.throws(() => defineCli({ name: "t", about: [], command: defineCommand({ ...one, aliases: ["pics"] }) }), /^Error: t: aliases name command words/);
  assert.throws(() => defineCli({ name: "t", about: [], command: defineCommand({ ...one, aliases: ["pics"] }), commands: [merge] }), /^Error: t: aliases name command words, and the default command takes none\. Fix: remove them from command\.$/);
  assert.throws(() => defineCli({ name: "t", about: [], command: defineCommand({ name: "images", summary: "I.", effect: "private", examples: ["t images site"], args: [{ name: "folder", description: "F." }] }) }), /the example "t images site" does not parse/);
});

test("a tool with a default command runs it for any leading word that is not a command word, and a command word goes after --", () => {
  const merge = defineCommand({ name: "merge", summary: "Merge.", effect: "private", args: [{ name: "out", description: "O.", rest: "list" }], flags: { force: { type: "boolean", description: "F." } }, run: () => null });
  const check = defineCommand({
    name: "check",
    summary: "Check.",
    effect: "private",
    args: [{ name: "target", description: "T.", rest: "list", required: true }],
    flags: { pages: { type: "string", description: "P." }, ready: { type: "string", description: "R.", repeat: true } },
    run: (input) => input,
  });
  const tool = defineCli({ name: "ouro-check", about: [], command: check, commands: [merge] });
  const runOf = (argv: string[]) => {
    const p = parse(tool, argv) as Parsed;
    assert.equal(p.kind, "run");
    return p;
  };
  assert.deepEqual(runOf(["site", "--pages", "docs"]).input, { target: ["site"], pages: "docs" });
  assert.equal(runOf(["site", "--pages", "docs"]).command, check);
  assert.deepEqual(runOf(["--pages", "docs", "a", "b"]).input, { target: ["a", "b"], pages: "docs" });
  assert.deepEqual(runOf(["site", "merge"]).input, { target: ["site", "merge"] });
  assert.deepEqual(runOf(["merge", "out1", "--force"]).input, { out: ["out1"], force: true });
  assert.equal(runOf(["merge", "out1", "--force"]).command, merge);
  assert.deepEqual(runOf(["--", "merge"]).input, { target: ["merge"] });
  assert.deepEqual(runOf(["--", "help"]).input, { target: ["help"] });
  assert.deepEqual(runOf(["--json", "--", "merge"]).input, { target: ["merge"], json: true });
  assert.deepEqual(runOf(["site", "--ready", "a", "--ready=b"]).input, { target: ["site"], ready: ["a", "b"] });
  assert.equal(refusalOf(tool, []).code, "missing-arg");
  assert.equal(refusalOf(tool, []).fix, "ouro-check <target>");
  assert.deepEqual(parse(tool, ["merge", "--help"]), { kind: "help", topic: "merge", json: false, command: merge });
  assert.deepEqual(parse(tool, ["site", "--help"]), { kind: "help", topic: undefined, json: false });
  assert.deepEqual(parse(tool, ["--help"]), { kind: "help", topic: undefined, json: false });
  assert.equal(findCommand(tool, ["ouro-check"]), null);
  assert.equal(findCommand(tool, ["site"]), null);
  assert.equal(usageOf(tool, check), "<target...> [--pages <pages>] [--ready <ready>...]");
  assert.equal(invocation(tool, check), "ouro-check");
  assert.equal(invocation(tool, merge), "ouro-check merge");
  assert.deepEqual(toArgv(tool, check, { target: ["a"], ready: ["x", "y"] }), { argv: ["a", "--ready", "x", "--ready", "y"], stdin: null });
  const guarded = defineCli({
    name: "t",
    about: [],
    command: check,
    commands: [merge],
    ambiguous: { edit: [{ means: "a note", use: "note {args}" }, { means: "a post", use: "post {args}" }] },
    personOnly: { unmute: { reason: "You can't unmute for the person.", how: "in the call's controls" } },
  });
  assert.equal(refusalOf(guarded, ["edit", "x"]).code, "ambiguous");
  assert.equal(refusalOf(guarded, ["unmute"]).code, "person-only");
  assert.deepEqual((parse(guarded, ["--", "edit"]) as Parsed).input, { target: ["edit"] });
});

test("a repeat flag collects each value in order, in either form, and is absent when not given", () => {
  const watch = defineCli({
    name: "t",
    about: [],
    commands: [
      defineCommand({
        name: "watch",
        summary: "Watch.",
        effect: "private",
        flags: { ready: { type: "string", description: "Ready.", repeat: true }, tag: { type: "string", description: "Tag.", repeat: true, required: true } },
        run: (input) => input,
      }),
    ],
  });
  const cmd = watch.commands[0]!;
  assert.deepEqual((parse(watch, ["watch", "--tag", "x", "--ready", "a", "--ready=b"]) as Parsed).input, { tag: ["x"], ready: ["a", "b"] });
  assert.deepEqual((parse(watch, ["watch", "--tag", "x"]) as Parsed).input, { tag: ["x"] });
  assert.equal(refusalOf(watch, ["watch", "--tag", "x", "--tag"]).code, "missing-value");
  assert.equal(refusalOf(watch, ["watch", "--tag", "x", "--ready"]).code, "missing-value");
  assert.equal(usageOf(watch, cmd), "watch --tag <tag>... [--ready <ready>...]");
  assert.deepEqual(inputSchema(watch, cmd).properties["ready"], { type: "array", description: "Ready.", items: { type: "string" } });
  assert.deepEqual(inputSchema(watch, cmd).required, ["tag"]);
  assert.throws(() => checkInput(watch, cmd, { tag: "x" }), /"tag" is an array of strings, not string/);
  assert.deepEqual(checkInput(watch, cmd, { tag: ["x"], ready: ["a", "b"] }), { tag: ["x"], ready: ["a", "b"] });
  assert.deepEqual(toArgv(watch, cmd, { tag: ["x"], ready: ["a", "b"] }), { argv: ["watch", "--ready", "a", "--ready", "b", "--tag", "x"], stdin: null });
  assert.deepEqual(toArgv(watch, cmd, { tag: ["x"], ready: [] }), { argv: ["watch", "--tag", "x"], stdin: null });
});

test("defineCli refuses repeat on a flag that is not a string, or repeat: false, naming the fix", () => {
  const flagged = (flags: Record<string, unknown>) => defineCli({ name: "t", about: [], commands: [defineCommand({ name: "w", summary: "W.", effect: "private", flags: flags as never, run: () => null })] });
  assert.throws(() => flagged({ n: { type: "boolean", description: "N.", repeat: true } }), /^Error: t w: --n takes repeat only as true on a string flag\. Fix: type: "string" with repeat: true, or leave repeat out\.$/);
  assert.throws(() => flagged({ n: { type: "string", description: "N.", repeat: false } }), /^Error: t w: --n takes repeat only as true on a string flag\./);
  assert.doesNotThrow(() => flagged({ n: { type: "string", description: "N." } }));
});

test("a default fills the word or flag left out, and a value given still wins", () => {
  const tool = defineCli({
    name: "t",
    about: [],
    command: defineCommand({
      name: "sizes",
      summary: "S.",
      effect: "private",
      readOnly: true,
      args: [
        { name: "folder", description: "F.", required: true },
        { name: "set", description: "S.", values: ["web", "print"], default: "web" },
      ],
      flags: {
        quality: { type: "number", description: "Q.", min: 1, max: 100, default: 80 },
        wide: { type: "boolean", description: "W.", default: true },
        tag: { type: "string", description: "T.", default: "open tasks" },
        mode: { type: "enum", description: "M.", values: ["plain", "markdown"], default: "plain" },
      },
      run: () => null,
    }),
  });
  const defaults = { folder: "site", set: "web", quality: 80, wide: true, tag: "open tasks", mode: "plain" };
  assert.deepEqual(run2(tool, ["site"]).input, defaults);
  assert.deepEqual(run2(tool, ["site", "print", "--quality", "5", "--wide=false", "--tag", "x", "--mode", "markdown"]).input, { folder: "site", set: "print", quality: 5, wide: false, tag: "x", mode: "markdown" });
  const say = defineCli({ name: "t", about: [], command: defineCommand({ name: "say", summary: "S.", effect: "private", args: [{ name: "text", description: "T.", rest: true, default: "hi" }], run: () => null }) });
  assert.deepEqual(run2(say, []).input, { text: "hi" });
  assert.deepEqual(run2(say, ["hello", "there"]).input, { text: "hello there" });
  // An MCP call gets the same input: the defaults fill what the call leaves out, and a value it gives wins.
  assert.deepEqual(checkInput(tool, tool.commands[0]!, { folder: "site" }), defaults);
  assert.equal(checkInput(tool, tool.commands[0]!, { folder: "site", set: "print" }).set, "print");
});

test("defineCli refuses a default that does not fit its word or flag, naming the fix", () => {
  const refusal = (args: unknown[] | undefined, flags?: Record<string, unknown>) => {
    try {
      defineCli({ name: "t", about: [], commands: [defineCommand({ name: "w", summary: "W.", effect: "private", args: args as never, flags: flags as never, run: () => null })] });
    } catch (e) {
      return (e as Error).message;
    }
    return null;
  };
  const word = (over: object) => [{ name: "x", description: "X.", ...over }];
  const flag = (over: object) => ({ n: { type: "string", description: "N.", ...over } });
  assert.equal(refusal(word({ required: true, default: "a" })), 't w: <x> is required, so it takes no default. Fix: remove "default", or leave out "required".');
  assert.equal(refusal(word({ stdin: true, default: "a" })), 't w: <x> reads stdin, so it takes no default. Fix: remove "default", or leave out "stdin".');
  assert.equal(refusal(word({ rest: "list", default: "a" })), 't w: <x> is a list of words, and its default is one string. Fix: remove "default".');
  assert.equal(refusal(word({ default: 5 })), 't w: <x> default is 5, not a string. Fix: default: "5".');
  assert.equal(refusal(word({ values: ["open", "closed"], default: "opn" })), 't w: <x> default "opn" is not one of open, closed. Fix: default: "open".');
  assert.equal(refusal(word({ values: ["open", "closed"], default: "zzzzz" })), 't w: <x> default "zzzzz" is not one of open, closed. Fix: default: "open".');
  assert.equal(refusal(undefined, flag({ required: true, default: "a" })), 't w: --n is required, so it takes no default. Fix: remove "default", or leave out "required".');
  assert.equal(refusal(undefined, { n: { type: "list", description: "N.", default: "a" } }), "t w: --n takes a list of values, so it takes no default. Fix: remove \"default\".");
  assert.equal(refusal(undefined, flag({ repeat: true, default: "a" })), "t w: --n takes a list of values, so it takes no default. Fix: remove \"default\".");
  assert.equal(refusal(undefined, { n: { type: "boolean", description: "N.", default: "yes" } }), 't w: --n is a flag, so its default is true or false, not "yes". Fix: default: true or default: false.');
  assert.equal(refusal(undefined, { n: { type: "number", description: "N.", default: "5" } }), 't w: --n takes a number, so its default is a number, not "5". Fix: default: 1.');
  assert.equal(refusal(undefined, { n: { type: "number", description: "N.", min: 1, max: 100, default: 150 } }), "t w: --n's default 150 is outside its range. Fix: default: 100.");
  assert.equal(refusal(undefined, { n: { type: "number", description: "N.", min: 1, max: 100, default: 0 } }), "t w: --n's default 0 is outside its range. Fix: default: 1.");
  assert.equal(refusal(undefined, { n: { type: "enum", description: "N.", values: ["plain", "markdown"], default: "markdwn" } }), 't w: --n\'s default "markdwn" is not one of plain, markdown. Fix: default: "markdown".');
  assert.equal(refusal(undefined, { n: { type: "enum", description: "N.", values: ["plain", "markdown"], default: 3 } }), 't w: --n\'s default 3 is not one of plain, markdown. Fix: default: "plain".');
  assert.match(String(refusal(undefined, { n: { type: "enum", description: "N.", default: "a" } })), /^t w: --n's default "a" is not one of \. Fix: default: /);
  assert.equal(refusal(undefined, flag({ default: 3 })), 't w: --n takes a string, so its default is a string, not 3. Fix: default: "3".');
});

test("a refused word's Fix is a command an agent can run as it stands, and the problem names the choices in plain words", () => {
  const tool = defineCli({
    name: "shepherd",
    about: [],
    commands: [
      defineCommand({ name: "sidebar", summary: "S.", effect: "private", readOnly: true, args: [{ name: "action", description: "A.", required: true, values: ["plan", "apply"] }], run: () => [] }),
      defineCommand({ name: "quota", summary: "Q.", effect: "private", readOnly: true, args: [{ name: "action", description: "A.", required: true, values: ["read", "plan", "status"] }], flags: { every: { type: "enum", values: ["hour", "day"], description: "E." } }, run: () => [] }),
    ],
  });
  const refused = (argv: string[]) => {
    try {
      parse(tool, argv);
    } catch (e) {
      return (e as AxError).shape;
    }
    return null;
  };
  assert.deepEqual(refused(["sidebar", "sweep"]), { code: "bad-value", exit: 2, thing: "sidebar", problem: 'it takes plan or apply, not "sweep"', fix: "shepherd sidebar plan" });
  assert.deepEqual(refused(["quota", "sweep"]), { code: "bad-value", exit: 2, thing: "quota", problem: 'it takes read, plan or status, not "sweep"', fix: "shepherd quota read" });
  const flag = refused(["quota", "read", "--every", "zzzzzz"]);
  // A flag is named by itself, so its problem keeps saying `--every is one of`: adopters' tests match it (shepherd's --delivery).
  assert.equal(flag?.problem, '--every is one of hour, day, not "zzzzzz"');
  assert.equal(flag?.fix, "shepherd quota read --every hour");
  for (const shape of [refused(["sidebar", "sweep"]), refused(["quota", "sweep"]), flag]) {
    assert.doesNotMatch(`${shape?.problem} ${shape?.fix}`, /[<>|]/, "no placeholder or choice list an agent cannot run");
    assert.equal(parse(tool, (shape?.fix ?? "").split(" ").slice(1)).kind, "run", "the Fix parses");
  }
  const one = defineCli({ name: "t", about: [], commands: [defineCommand({ name: "go", summary: "G.", effect: "private", readOnly: true, args: [{ name: "where", description: "W.", values: ["home"] }], run: () => [] })] });
  assert.throws(() => parse(one, ["go", "zzzzzz"]), /it takes home, not "zzzzzz"\. Fix: t go home\./);
});

test("the fix for a mistyped command keeps the flags given, hides a sensitive value, and is --help when the command lacks one", () => {
  const c = defineCli({ name: "t", about: ["t"], commands: [
    defineCommand({ name: "draft send", summary: "Send.", effect: "others", why: "none", args: [{ name: "who", description: "Who.", rest: true }], flags: { key: { type: "string", description: "The key.", sensitive: true } } }),
    defineCommand({ name: "draft set", summary: "Set.", effect: "private" }),
    defineCommand({ name: "ls", summary: "List.", effect: "private", aliases: ["show"] }),
  ] });
  const fix = (...argv: string[]) => {
    try {
      parse(c, argv);
    } catch (e) {
      return (e as AxError).shape.fix;
    }
    return assert.fail("not refused");
  };
  assert.equal(fix("draft", "sned", "--dry-run"), "t draft send --dry-run");
  assert.equal(fix("drfat", "send", "Jo", "--dry-run"), "t draft send Jo --dry-run");
  assert.equal(fix("--json", "shwo"), "t show --json");
  assert.doesNotMatch(fix("draft", "sned", "--key", "hunter2")!, /hunter2/);
  assert.doesNotMatch(fix("draft", "sned", "--key=hunter2")!, /hunter2/);
  assert.equal(fix("draft", "sned", "--key", "--dry-run"), "t draft send --key --dry-run");
  assert.match(fix("draft", "send", "--key", "--dry-run")!, /^t draft send --key \S+ --dry-run$/);
  assert.equal(fix("draft", "sned", "--dryrun"), "t draft send --help");
  assert.equal(fix("draft", "sett", "--dry-run"), "t draft set --help");
  assert.equal(fix("draft", "sned", "--dry-run", "--", "--odd"), "t draft send --dry-run -- --odd");
});
