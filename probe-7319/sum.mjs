import { readFileSync } from "node:fs";
const r=JSON.parse(readFileSync(process.argv[2]));
const by={};
for(const x of r){const k=`${x.w} ${x.url.replace("https://","")}`;by[k]??={blocks:0,multi:0,"text-wrap":0,twH:0,nbsp:0,cap:0,br:0,main:x.main?.w,max:Math.max(0)};const b=by[k];b.blocks++;b.widest=Math.max(b.widest??0,x.width);if(x.now.length>1)b.multi++;for(const c of x.causes)b[c]++;if(x.causes.includes("text-wrap")&&/^h/.test(x.tag))b.twH++;}
console.log("w page | blocks multi | textwrap(headings) nbsp cap br | main widest");
for(const[k,b]of Object.entries(by))console.log(k,"|",b.blocks,b.multi,"|",`${b["text-wrap"]}(${b.twH})`,b.nbsp,b.cap,b.br,"|",b.main,b.widest);
const seen=new Set();
console.log("\nHEADINGS");
for(const x of r)if(/^h/.test(x.tag)&&x.causes.some(c=>c!=="cap"))console.log(x.w,x.url.slice(8),x.tag,x.causes.join("+"),"|",x.now.join(" / "),"=>",x.flow.join(" / "));
console.log("\nNBSP");for(const x of r)for(const n of x.nbsp){const k=x.url+n;if(!seen.has(k)){seen.add(k);console.log(x.url.slice(8),JSON.stringify(n))}}
console.log("\nPROSE 393 sample");for(const x of r.filter(x=>!/^h/.test(x.tag)&&x.causes.includes("text-wrap")&&x.w===393).slice(0,14))console.log(x.url.slice(8),"|",x.now.slice(-3).join(" / "),"=>",x.flow.slice(-3).join(" / "));
