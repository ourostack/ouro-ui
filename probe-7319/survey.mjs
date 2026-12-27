// What ends a line early on both Poopalz sites, one cause at a time.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const root = process.argv[2], out = process.argv[3];
const pw = createRequire(root + "/package.json")("playwright"); const engine = process.argv[4] ?? "chromium";
const pages = ["https://poopalz.com/","https://poopalz.com/brand","https://poopalz.com/support","https://poopalz.com/get","https://poopalz.com/android","https://poopalz.org/","https://poopalz.org/45","https://poopalz.org/about","https://poopalz.org/checkup","https://poopalz.org/privacy","https://poopalz.org/sources"];
const sizes = [[393,852],[820,1180],[1440,900],[1920,1080]];
const browser = await pw[engine].launch();
const rows = [];
const read = () => {
  const sel = "h1,h2,h3,h4,h5,h6,p,li,dd,dt,figcaption,blockquote,td,th";
  return [...document.querySelectorAll(sel)].filter(e=>!e.querySelector(sel)&&e.checkVisibility()&&e.textContent.trim()).map((e)=>{
    const lines=[]; const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);
    for(let n=w.nextNode();n;n=w.nextNode()) for(const m of n.data.matchAll(/[^\s]+/g)){
      const r=document.createRange(); r.setStart(n,m.index); r.setEnd(n,m.index+m[0].length); const b=r.getBoundingClientRect(); if(!b.width)continue;
      const l=lines.find(l=>Math.abs(l.top-b.top)<Math.max(l.h,b.height)/2); if(l)l.t.push(m[0]); else lines.push({top:b.top,h:b.height,t:[m[0]]}); }
    return {tag:e.localName, width:Math.round(e.getBoundingClientRect().width), lines:lines.map(l=>l.t.join(" ")), nbsp:(e.textContent.match(/\S+\u00a0\S+/g)||[]), br:e.querySelectorAll("br").length};
  });
};
for (const [w,h] of sizes) {
  const ctx = await browser.newContext({viewport:{width:w,height:h},bypassCSP:true,deviceScaleFactor:1,isMobile:w<500&&engine!=="firefox",hasTouch:w<1000,colorScheme:"light"});
  for (const url of pages) {
    const page = await ctx.newPage();
    await page.goto(url,{waitUntil:"load"}); await page.evaluate(()=>document.fonts.ready);
    const name = url.replace("https://","").replace(/\W+/g,"-").replace(/-$/,"")+"-"+w;
    await page.screenshot({path:`${out}/shots/${name}-${engine}-now.png`});
    const now = await page.evaluate(read);
    await page.addStyleTag({content:"*{text-wrap:wrap !important}"});
    const wrap = await page.evaluate(read);
    await page.evaluate(()=>{const t=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);for(let n=t.nextNode();n;n=t.nextNode())if(!n.parentElement.closest("script,style"))n.data=n.data.replace(/(?<!\d)\u00a0/g," ")});
    const nb = await page.evaluate(read);
    await page.screenshot({path:`${out}/shots/${name}-${engine}-flow.png`});
    const main = await page.evaluate(()=>{const m=document.querySelector("main");return m?{w:Math.round(m.getBoundingClientRect().width),max:getComputedStyle(m).maxWidth,col:getComputedStyle(m).getPropertyValue("--ouro-page-column")}:null});
    await page.addStyleTag({content:":root{--ouro-page-column:9999px !important}main,main *{max-width:none !important}"});
    const wide = await page.evaluate(read);
    if (/org/.test(url) && w>1000) await page.screenshot({path:`${out}/shots/${name}-${engine}-nocap.png`});
    now.forEach((n,i)=>{ const j=a=>a.lines.join(" / ").replace(/\u00a0/g," ");
      const c=[]; if(j(n)!==j(wrap[i]))c.push("text-wrap"); if(j(wrap[i])!==j(nb[i]))c.push("nbsp"); if(wide[i]&&wide[i].lines.length<nb[i].lines.length)c.push("cap"); if(n.br)c.push("br");
      rows.push({url,w,main,tag:n.tag,width:n.width,causes:c,now:n.lines,flow:nb[i].lines,wideLines:wide[i]?.lines.length,nbsp:n.nbsp}); });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(out+"/survey-"+engine+".json",JSON.stringify(rows,null,1));
