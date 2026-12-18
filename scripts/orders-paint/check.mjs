import { tracePlugin } from "./instrument.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { join } from "node:path";
const plugin = tracePlugin();
const dir = join(process.cwd(),"node_modules/.pnpm");
for (const [part,version] of [["core","1.8.0"],["dom","1.8.0"],["react-dom","2.1.9"]]) {
  const folders = readdirSync(dir).filter(d=>d.startsWith(`@floating-ui+${part}@${version}`));
  assert(folders.length);
  const file=join(dir,folders[0],`node_modules/@floating-ui/${part}/dist/floating-ui.${part}.mjs`);
  const {code}=plugin.transform(readFileSync(file,"utf8"),file);
  execFileSync(process.execPath,["--input-type=module","--check"],{input:code});
}
plugin.buildEnd();
assert.equal(JSON.parse(readFileSync("node_modules/@base-ui/react/package.json","utf8")).version,"1.9.0");
