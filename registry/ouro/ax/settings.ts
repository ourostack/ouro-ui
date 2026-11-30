export { defineSettings };
export type { SettingDeclaration, SettingsManifest, SettingsTable };

// The export list comes first because the shadcn CLI drops comments before a file's
// first statement, which would take the JSDoc below with it.

import { AxError } from "./problem.ts";

/**
 * One setting as the manifest declares it: a name, what it does, the values it takes and the one it starts at. The
 * manifest is plain JSON, so a Node CLI and an engine CLI in another language read the same file.
 */
interface SettingDeclaration {
  name: string;
  /** What the setting does, in a sentence. */
  about: string;
  /** The values it takes, such as `["on", "off"]`. */
  values: readonly string[];
  /** The value it has until someone changes it; one of `values`. */
  default: string;
}

/** The JSON a tool ships once: `{ "settings": [ { "name", "about", "values", "default" } ] }`. */
interface SettingsManifest {
  settings: readonly SettingDeclaration[];
}

interface SettingsTable {
  readonly settings: readonly SettingDeclaration[];
  /** The declaration for a name; throws the refusal for a name the manifest does not have. */
  get(name: string): SettingDeclaration;
  /** The value to store for a name: throws the refusal when the value is not one the setting takes. */
  check(name: string, value: string): string;
  /** One line per setting for `help` and `status`, from the declaration alone: `name: on or off (off, the default). About.` */
  lines(current?: Readonly<Record<string, string>>): string[];
}

const oneOf = (values: readonly string[]) => values.join(", ");

/**
 * One declaration of a tool's settings that its CLIs read, so help, status and a refusal come from the same place.
 * Pass the parsed manifest; a malformed one throws when the tool starts, not in an agent's run.
 *
 * @example
 * const settings = defineSettings(JSON.parse(readFileSync("settings.json", "utf8")));
 * settings.check("sending", "on");
 * @claim "come from the same place" registry/ouro/ax/settings.test.mts verify:testExists(registry/ouro/ax/settings.test.mts::lines and refusals read the same declaration)
 */
function defineSettings(manifest: SettingsManifest): SettingsTable {
  const byName = new Map<string, SettingDeclaration>();
  for (const s of manifest.settings) {
    if (byName.has(s.name)) throw new Error(`settings: "${s.name}" is declared twice. Fix: declare each setting once.`);
    if (s.values.length === 0) throw new Error(`settings: "${s.name}" takes no values. Fix: list the values it takes.`);
    if (!s.values.includes(s.default)) throw new Error(`settings: the default of "${s.name}" is "${s.default}". Fix: make it one of ${oneOf(s.values)}.`);
    byName.set(s.name, Object.freeze({ ...s, values: Object.freeze([...s.values]) }));
  }
  const get = (name: string): SettingDeclaration => {
    const found = byName.get(name);
    if (!found) throw new AxError({ code: "unknown-setting", exit: 2, thing: `settings ${name}`, problem: `there is no setting "${name}"`, fix: `one of ${oneOf([...byName.keys()])}` });
    return found;
  };
  return {
    settings: Object.freeze([...byName.values()]),
    get,
    check(name, value) {
      const s = get(name);
      if (!s.values.includes(value)) throw new AxError({ code: "bad-setting-value", exit: 2, thing: `settings ${name}`, problem: `"${value}" is not a value of ${name}`, fix: `one of ${oneOf(s.values)}` });
      return value;
    },
    lines: (current = {}) => [...byName.values()].map((s) => `${s.name}: ${s.values.join(" or ")} (${current[s.name] ?? s.default}${current[s.name] === undefined ? ", the default" : ""}). ${s.about}`),
  };
}
