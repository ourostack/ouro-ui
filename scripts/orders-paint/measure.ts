// Appended to a copy of the stock Chapter III setup, Orders press and baseline, in this job only.
import { measure, morePresses, summarise, expectWithinBudget } from "./latency";
import { writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

test("Orders positioning, single diagnostic", async ({page,browser}) => {
  const save = (name, value) => writeFileSync(`evidence/${name}.json`,JSON.stringify(value,null,2));
  await page.addInitScript({path:".tmp/orders-paint/observe.js"});
  await page.setViewportSize({width:1440,height:900});
  await open(page);
  const baseline=BASELINE_MEDIAN.orders;
  const actions=presses(page,"orders");
  await browser.startTracing(page,{categories:["devtools.timeline","blink.user_timing","disabled-by-default-devtools.timeline.frame"]});
  let measured, rows, events;
  try {
    measured=await measure(page,"orders",actions,LATENCY.throttle,(samples,factor)=>morePresses(samples,baseline,factor));
  } finally {
    rows=await page.evaluate(()=>globalThis.__orders.read());
    save("opens",rows);
    const trace=JSON.parse((await browser.stopTracing()).toString());
    events=(trace.traceEvents ?? trace).filter(e=>e.name==="Paint" || e.name.startsWith("orders.") || e.name==="DrawFrame");
    save("paint-events",events.map(({name,ts,pid,tid,dur,args})=>({name,ts,pid,tid,dur,node:args?.data?.nodeName,clip:args?.data?.clip})));
  }
  const {samples, factor}=measured;
  const uncounted=measured.presses-samples.length;
  save("instrumented-only",{...measured,uncounted,baseline,throttle:LATENCY.throttle,...summarise(samples,baseline,factor)});
  console.log("Instrumented only, not latency evidence:",summarise(samples,baseline,factor).report);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();

  // Recreate Floating UI 56cbb1ab's border-box change using the same instrumented module, after all Orders presses.
  const control=await page.evaluate(async()=>{
    const {autoUpdate,computePosition,flip}=globalThis.__orders.tools;
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const anchor=document.createElement("div"), popup=document.createElement("div");
    popup.id="orders-size-control";
    anchor.style.cssText="position:fixed;top:200px;left:200px;width:100px;height:20px";
    popup.style.cssText="position:fixed;box-sizing:content-box;width:100px;height:80px;padding:0;border:none";
    document.body.append(anchor,popup);
    const applied=[];
    const update=()=>computePosition(anchor,popup,{strategy:"fixed",placement:"bottom",middleware:[flip()]}).then(({x,y,placement})=>{
      const padding=placement==="top"?20:0;
      Object.assign(popup.style,{left:`${x}px`,top:`${y}px`,paddingBottom:`${padding}px`});
      applied.push({placement,x,y,padding,bottomFromStyle:y+80+padding,at:performance.now()});
    });
    const stop=autoUpdate(anchor,popup,update,{layoutShift:false});
    for(let i=0;i<3;i++) await frame();
    const resize=performance.now();
    anchor.style.height=`${innerHeight-220}px`;
    for(let i=0;i<5;i++) await frame();
    const result={resize,applied,finalBottom:popup.getBoundingClientRect().bottom,anchorTop:anchor.getBoundingClientRect().top,record:globalThis.__orders.read().at(-1)};
    stop();popup.remove();anchor.remove();
    return result;
  });
  save("placement-control",control);
  console.log("Placement control",JSON.stringify(control.applied));

  const counted=rows.slice(uncounted);
  const results=counted.map(r=>{
    const ready=events.find(e=>e.name===`orders.${r.id}.positioned`);
    const paint=ready && events.find(e=>e.name==="Paint" && e.pid===ready.pid && e.tid===ready.tid && e.ts>=ready.ts);
    const paintAt=paint ? r.positioned+(paint.ts-ready.ts)/1000 : null;
    const text=r.text[0];
    const first=paintAt ?? text?.paintTime ?? null;
    const ref=r.updates[0];
    return {id:r.id,first,paintAt,text,positioned:r.positioned,nodes:new Set(r.mounts.map(m=>m.node)).size,watchers:r.mounts.length,
      updates:r.updates.map(u=>({cause:u.cause,fromPaint:first==null?null:u.start-first,endFromPaint:first==null?null:u.end-first,
        observedSide:u.dom?.side,placement:u.result?.placement,flush:u.flush,
        identicalInputs:isDeepStrictEqual(u.input,ref.input)&&u.requested===ref.requested&&u.strategy===ref.strategy,
        identicalResult:isDeepStrictEqual(u.result,ref.result),identicalSizes:isDeepStrictEqual(u.sizes,ref.sizes),
        resets:u.resets.length,sizeResets:u.resets.filter(s=>s.name==="size").length}))};
  });
  save("comparison",results);
  console.log("Per-open position work; times from first renderer paint, not display presentation:");
  for(const r of results)console.log(r.id, r.updates.map(u=>`${u.cause} ${u.fromPaint?.toFixed(2)}..${u.endFromPaint?.toFixed(2)} ${u.placement} input=${u.identicalInputs} result=${u.identicalResult} size=${u.identicalSizes} resets=${u.resets} flush=${u.flush}`).join("; "));
  expect(rows.length).toBe(measured.presses);
  expect(counted.length).toBe(samples.length);
  expect(counted.every(r=>r.trusted && r.updates.some(u=>u.cause==="immediate") && r.updates.every(u=>u.input && u.result))).toBe(true);
  expect(results.every(r=>r.first!=null)).toBe(true);
  expect(control.applied.filter(a=>a.at>control.resize).map(a=>a.bottomFromStyle)).toEqual(expect.arrayContaining([220,200]));
  expect(control.finalBottom).toBe(control.anchorTop);
  expectWithinBudget("orders (instrumented, diagnostic only)",samples,baseline,factor);
});
