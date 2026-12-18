import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const dir = "registry/ouro/components/ouro/message/";
const file = dir + "message-list.tsx";
const test = dir + "message-list.first-place.test.tsx";
let source = execFileSync("git", ["show", "HEAD:" + file], { encoding:"utf8" });
source = source.replace('if (!canReuse) {', `globalThis.__geometry?.push(["keep", scrolling, canReuse, curTopForReport(), curHeight,takenHeight,curViewHeight,curViewWidth,curPad,snapPad,snapOrigin,scrollBoxes?.size,shifted]);
      function curTopForReport(){return readTop(scroller);}
      if (!canReuse) {`).replace('const records = all.filter((record) => !barOnly(record));',`globalThis.__geometry?.push(["changed",all.map(r=>[r.type,r.attributeName,r.target.nodeName,r.addedNodes.length,r.removedNodes.length]).slice(0,4)]);
      const records = all.filter((record) => !barOnly(record));`);
if(process.env.MODE==="seed") source=source.replace('} else if (scrollBoxes === undefined) {','} if (scrollBoxes === undefined) {');
writeFileSync(file,source);
let tests=execFileSync("git",["show","HEAD:"+test],{encoding:"utf8"});
tests=tests.replace("const reads = new Map<Event, string[]>();","globalThis.__geometry = []; const reads = new Map<Event, string[]>();")
  .replace("const opening = [...reads.values()][0]!;","const opening = [...reads.values()][0]!; const trace = globalThis.__geometry.splice(0);")
  .replace("expect(reader.length, sample).toBeGreaterThan(0);","expect(false, JSON.stringify({trace,opening,reader,windowing})).toBe(true);");
writeFileSync(test,tests);
