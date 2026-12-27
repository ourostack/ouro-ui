import { execFileSync } from "node:child_process";
const { createSources } = await import(process.argv[2]+"/scripts/current/current.mjs");
const { createGitHub } = await import(process.argv[2]+"/scripts/current/github.mjs");
const token = process.env.GH_TOKEN ?? execFileSync("gh",["auth","token"],{encoding:"utf8"}).trim();
const gh = createGitHub({ token }); const s = createSources(gh);
const say=(w,e)=>console.log("   said:",w,e?.message??"");
for (const [repo,n,sha] of [["spoonjoy/spoonjoy-apple",656,"0f62c87"],["ourostack/ouro-ui",7208,"5164a6c"],["ourostack/ouro-ui",7204,null]]) {
  try {
  const pr = await gh.get(`repos/${repo}/pulls/${n}`);
  const oid = sha ? (await gh.get(`repos/${repo}/commits/${sha}`)).sha : pr.head.sha;
  const base = (await gh.get(`repos/${repo}/commits/${pr.base.ref}`)).sha;
  console.log(repo, n, oid.slice(0,7), "failed:", await s.ciFailed(gh,repo,oid,n,{say}), "| main", base.slice(0,7), "moves early:", await s.ciFailed(gh,repo,oid,n,{base,say}));
  } catch (e) { console.log(repo, n, "error", e.message); }
}
