// Breaks UpdateSurface one way, so the probe can show its keyboard tests fail.
import { readFileSync, writeFileSync } from "node:fs";
const [, , how, file] = process.argv;
let s = readFileSync(file, "utf8");
const swap = (a, b) => {
  if (!s.includes(a)) throw new Error(`${how}: not found: ${a}`);
  s = s.replace(a, b);
};
if (how === "order-swapped") swap("].filter(Boolean);", "].filter(Boolean).reverse();");
if (how === "check-left-out") swap('disabledReason={checking ? "Checking for updates…" : undefined}', "disabled={checking}");
if (how === "enter-dead") swap('data-ouro-part="download"', 'onKeyDown={(event) => event.key === "Enter" && event.preventDefault()} data-ouro-part="download"');
writeFileSync(file, s);
