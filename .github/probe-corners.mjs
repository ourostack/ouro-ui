// Pictures the two corners in question at rest, light, whatever the worst corner is.
import { readFileSync, writeFileSync } from "node:fs";
const f = "feel/corners.mts";
const s = readFileSync(f, "utf8");
const at = "    if (!worst || finding.gaps > worst.finding.gaps)";
if (!s.includes(at)) throw new Error("the measure changed");
writeFileSync(f, s.replace(at, `    if (/ul:3>li:[123]>button:0$/.test(corner.element) && reference.state === "rest" && reference.scheme === "light") await writeCrop(join(out, "crops", slug(\`pick-\${corner.element.slice(-13)}-\${corner.corner}-\${scale}x-\${finding.gaps}\`) + ".png"), a, b, { ...crop, x: Math.max(0, crop.x - 40), y: Math.max(0, crop.y - 40), width: crop.width + 80, height: crop.height + 80 }, { ...cropB, x: Math.max(0, cropB.x - 40), y: Math.max(0, cropB.y - 40), width: cropB.width + 80, height: cropB.height + 80 });\n` + at));
