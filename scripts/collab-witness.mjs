// Run on an independently controlled host with an independent clock and key.
// Node 22+. No dependencies. Never run with Raven's application credentials.
import { createPrivateKey,createPublicKey,sign,createHash } from "node:crypto";
import { mkdir,readFile,writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

const api=new URL(process.env.RAVEN_PUBLIC_API??"");
if(api.protocol!=="https:"||api.username||api.password)throw Error("HTTPS Raven API required");
const base=api.href.replace(/\/$/,"");
const key=createPrivateKey(await readFile(process.env.WITNESS_PRIVATE_KEY_FILE??""));
if(key.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");
const keyHex=createPublicKey(key).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
const dir=process.env.WITNESS_DATA_DIR??"./witness-records";
await mkdir(dir,{recursive:true,mode:0o700});
console.log("Independent witness public key:",keyHex);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hex=/^[a-f0-9]{64}$/;
const sha=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
async function readApi(path){const res=await fetch(base+path,{signal:AbortSignal.timeout(10000),redirect:"error",cache:"no-store"});if(!res.ok)throw Error("Public API unavailable");const j=await res.json();if(!j.success)throw Error("Public API error");return j.data;}
async function observe(item){
 if(!uuid.test(item.campaignId)||!hex.test(item.receiptHash))return;
 const path=join(dir,item.campaignId.toLowerCase()+".json");
 try{await readFile(path);return;}catch(e){if(e.code!=="ENOENT")throw e;}
 const r=await readApi("/collabs/proofs/"+item.campaignId);
 const s=r.snapshot;
 if(r.campaignId!==item.campaignId||r.stage!=="SNAPSHOT_FROZEN"||!s||s.receiptHash!==item.receiptHash||s.candidateCount>10000||s.algorithmVersion!=="raven-draw-preview-v1"||!hex.test(r.termsHash)||!Array.isArray(s.candidates)||s.candidates.length!==s.candidateCount)return;
 const candidates=[...s.candidates].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 if(candidates.some(c=>!uuid.test(c.id)||!hex.test(c.wallet))||new Set(candidates.map(c=>c.id)).size!==candidates.length||new Set(candidates.map(c=>c.wallet)).size!==candidates.length)return;
 const hash=sha(["raven-draw-snapshot-v1",candidates.map(c=>[c.id,c.wallet])]);
 const round=Math.ceil((Date.parse(r.closesAt)+1800000-1692803367000)/3000)+1;
 const beaconAt=1692803367000+(round-1)*3000;
 const now=new Date();
 if(s.beaconChainHash!=="52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971"||round!==s.beaconRound||beaconAt!==Date.parse(s.beaconAt)||hash!==s.snapshotHash||s.gtd!==r.gtd||s.fcfs!==r.fcfs||!Number.isFinite(Date.parse(s.frozenAt))||Date.parse(s.frozenAt)<Date.parse(r.closesAt)||now.getTime()<Date.parse(s.frozenAt)||now.getTime()>beaconAt-300000)return;
 const digest=sha([s.algorithmVersion,r.campaignId,r.termsHash,r.closesAt,s.frozenAt,s.gtd,s.fcfs,s.beaconChainHash,s.beaconRound,s.beaconAt,hash,candidates.length]);
 if(digest!==s.receiptHash)return;
 const record={campaignId:r.campaignId,receiptHash:digest,beaconRound:round,witnessedAt:now.toISOString()};
 record.signature=sign(null,Buffer.from(JSON.stringify(["raven-independent-witness-v1",record.campaignId,record.receiptHash,record.beaconRound,record.witnessedAt])),key).toString("hex");
 // Exclusive creation prevents this observer from signing a second receipt.
 await writeFile(path,JSON.stringify(record),{flag:"wx",mode:0o600});
}
let running=false,lastPollSucceededAt=null,lastPollOk=false;
async function poll(){if(running)return;running=true;let ok=true;try{const rows=await readApi("/collabs/witness/pending");if(!Array.isArray(rows))throw Error("Invalid witness queue");for(const row of rows.slice(0,100)){try{await observe(row);}catch(e){ok=false;console.warn("Observation failed",e.message);}}if(ok)lastPollSucceededAt=new Date().toISOString();}catch(e){ok=false;console.warn("Witness poll failed",e.message);}finally{lastPollOk=ok;running=false;}}
createServer(async(req,res)=>{
 try{
  const url=new URL(req.url??"/","http://localhost");
  if(req.method==="GET"&&url.pathname==="/health"){
   const healthy=lastPollOk&&lastPollSucceededAt!==null&&Date.now()-Date.parse(lastPollSucceededAt)<60000;
   res.writeHead(healthy?200:503,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify({healthy,publicKey:keyHex,lastPollSucceededAt}));return;
  }
  const id=url.searchParams.get("campaignId"),hash=url.searchParams.get("receiptHash");
  if(req.method!=="GET"||url.pathname!=="/receipt"||!id||!uuid.test(id)||!hash||!hex.test(hash)){res.writeHead(404);res.end();return;}
  const data=await readFile(join(dir,id.toLowerCase()+".json"),"utf8");
  if(JSON.parse(data).receiptHash!==hash){res.writeHead(404);res.end();return;}
  res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(data);
 }catch{res.writeHead(404);res.end();}
}).listen(Number(process.env.WITNESS_PORT??8080),"127.0.0.1");
void poll();setInterval(()=>void poll(),15000);
