// A child whose home can't be removed, because a folder in it lets nothing be deleted. Its one error is that home.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const locked = join(process.env.HOME!, "locked");
mkdirSync(locked);
writeFileSync(join(locked, "file"), "");
chmodSync(locked, 0o555);
console.log(JSON.stringify({ doors: [], errors: [process.env.HOME] }));
