import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync} from "node:fs";
const dir = "registry/ouro/components/ouro/message/";
const src = dir+"message-list.tsx", test = dir+"message-list.first-place.test.tsx";
const orig = file=>execFileSync("git",["show","HEAD:"+file],{encoding:"utf8"});
writeFileSync(src,readFileSync(src,"utf8")
  .replace("taken = curTop;",`taken = curTop; globalThis.__j?.push(["taken",curTop,scrolling,end,performance.now()]);`)
  .replace("seenTop = readTop(scroller);\n      if (falling",`seenTop = readTop(scroller); globalThis.__j?.push(["scroll",seenTop,own,ownTop.current,taken,end,farthest(),performance.now()]);\n      if (falling`)
  .replace("const moveFloor = ", "const moveFloor = "));
writeFileSync(test,orig(test)
  .replace('async (change) => {','async (change) => { globalThis.__j = [];')
  .replace('expect(samples).toBeGreaterThan(0);','expect(false,JSON.stringify({change,samples,trace:globalThis.__j})).toBe(true);'));
const settle="feel/fixture/settled.tsx";
writeFileSync(settle,orig(settle)
  .replace("const index = node.parentElement ?",`if(node.hasAttribute("data-ouro-message-list-floor")) parts.unshift("FLOOR");
    const index = node.parentElement ?`)
  .replace("const found: Move[] = [];",`const found: Move[] = [];
    const diagnostic = () => {
      const mark = document.querySelector("[data-ouro-message-list-floor]");
      return [mark?.getAttribute("style"),mark?.parentElement?.scrollTop,document.querySelector("article")?.getBoundingClientRect().top];
    };
    const initial = diagnostic();`)
  .replace("found.push(...moves(before, after, frames + 1, Math.round(now - start), describe));",`found.push(...moves(before, after, frames + 1, Math.round(now - start), el=>describe(el)+JSON.stringify([initial,diagnostic()])));`));
