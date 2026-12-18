import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { motionSweepArgs, sweepArgs, stabilityWorkers } from "../../scripts/feel-gate.mjs";
import { baselinePath, foldersOf, guard, sources } from "../../scripts/motion-actions.mjs";

const [arm,engine,group]=process.argv.slice(2);
const selected="a2ui-surface,agent-change,agent-presence,app-window,auth-layout,autocomplete,calendar,date-picker,checkbox,checkbox-group,checklist,choice-card,color-field,combobox,composed-surface,composer,context-meter,conversation-find,emoji-picker,field,fieldset,file-field,fluid-surface,edit-sheet,form,image-cropper,image-field,inspector,level-meter,link,live-captions,ouro-mcp-app,media-tile,attachment,message,message-list,message-list-row,thread-summary,model-picker,number-field,otp-field,plan-approval,popover,porthole,queue-dock,radio-group,reaction-bar,ring-card,route-progress,native-select,select,slider,switch,sync-status,text-area,text-field,thread-layout,thread-rail,time-grid,toaster,toolbar".split(",");
const selectedPlan=group.startsWith("selected");
const stories=selectedPlan?selected:group==="small"?["freshness","relative-time"]:[];
const shard=group==="small"?"1/1":`${Number(group.split("-")[1])}/${selectedPlan?7:12}`;
const job={engine,shard,stories};
assert(["serial","overlap"].includes(arm));
const root=resolve("evidence",arm);
const work=resolve(".tmp","bench-"+arm);
const stable=join(root,"stability"), moving=join(root,"motion");
assert(!existsSync(root)&&!existsSync(work));
mkdirSync(root,{recursive:true});
const motion=motionSweepArgs({...job,out:moving});
const stability=[...sweepArgs({...job,out:stable}),"--workers",String(arm==="overlap"?1:stabilityWorkers),"--reuse-build"];
assert.equal(motion.length,1);
const phases={};
const cpu=()=>existsSync("/sys/fs/cgroup/cpu.stat")?readFileSync("/sys/fs/cgroup/cpu.stat","utf8"):null;
const result={job,group,arm,cpu:cpus()[0].model,cores:cpus().length,phases,startCpu:cpu(),pass:false};
const save=()=>writeFileSync(join(root,"metrics.json"),JSON.stringify(result,null,2));
const seconds=()=>Math.round(performance.now())/1000;
const start=seconds();
function run(name,args) {
  const p=phases[name]={start:seconds()-start,args};
  const log=openSync(join(root,name+".log"),"wx");
  const child=spawn(process.execPath,args,{stdio:["ignore",log,log],env:{...process.env,OURO_FEEL_WORK:work,GITHUB_STEP_SUMMARY:join(root,name+"-summary.md")}});
  closeSync(log);
  return new Promise(done=>{
    child.once("error",e=>p.error=String(e));
    child.once("close",(status,signal)=>{
      Object.assign(p,{status,signal,end:seconds()-start});
      p.elapsed=p.end-p.start;
      save();
      console.log(`${arm} ${engine} ${group} ${name}: ${p.elapsed.toFixed(2)} s, status ${status}, signal ${signal}`);
      done(status===0&&!p.error);
    });
  });
}
const built=await run("build",["--input-type=module","-e","import { buildAll } from './feel/engines.mts'; await buildAll();"]);
assert(built);
for(const file of ["probe/ouro-feel-probe.js","page/stability.html","page/motion.html"])assert(existsSync(join(work,file)));
const digest=()=>["probe/ouro-feel-probe.js","page/stability.html","page/motion.html"].map(file=>createHash("sha256").update(readFileSync(join(work,file))).digest("hex"));
result.fixture=digest();
const stabilityRun=run("stability",stability);
if(arm==="serial")await stabilityRun;
const movingRun=run("motion",[...motion[0],"--reuse-build","--workers","2"]);
const ok=await Promise.all([stabilityRun,movingRun]);
assert.deepEqual(result.fixture,digest());
const report=(dir,name)=>{
  assert(readFileSync(join(dir,name+"-report.md"),"utf8").length);
  return JSON.parse(readFileSync(join(dir,name+"-report.json"),"utf8"));
};
const s=report(stable,"stability");
const m=report(motion[0].at(-1),"motion");
const {drops,stale}=guard(JSON.parse(readFileSync(baselinePath,"utf8")),[m],sources(),foldersOf());
const key=a=>[a.story,a.motion,a.interaction,a.target??""].join("|");
const times={};
for(const a of m.attempts)times[a.story]=(times[a.story]??0)+(a.ms??0);
const errors=m.attempts.filter(a=>a.error).map(a=>[key(a),a.error]);
Object.assign(result,{
  duration:seconds()-start,endCpu:cpu(),drops,stale,
  stability:{selected:s.selected,observations:s.runs.length,completed:s.completed,gated:s.gated.length,errors:s.errors,unsettled:s.unsettled.length,unmeasured:s.unmeasuredRequired.length,pass:s.pass},
  motion:{selected:m.selected.length,attempts:m.attempts.length,actions:m.attempts.reduce((n,a)=>n+Object.values(a.actions).reduce((a,b)=>a+b,0),0),gated:m.gated,blind:m.blind,errors,unproven:m.unproven,pass:m.pass,longest:Object.entries(times).sort((a,b)=>b[1]-a[1]).slice(0,5)},
  pass:ok.every(Boolean)&&s.completed&&s.pass&&m.pass&&drops.length===0,
});
save();
const summary=`${arm}: ${result.duration.toFixed(2)}s; ${JSON.stringify({stability:result.stability,motion:result.motion,drops:drops.length,pass:result.pass})}`;
console.log(summary);
writeFileSync(process.env.GITHUB_STEP_SUMMARY,summary+"\n\n",{flag:"a"});
process.exitCode=result.pass?0:1;
