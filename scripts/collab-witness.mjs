// Run on an independently controlled host with an independent clock and key.
// Node 22+. No dependencies. Never run with Raven's application credentials.
import { createPrivateKey,createPublicKey,sign,verify,createHash } from "node:crypto";
import { mkdir,readFile,writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const sha=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const chain="52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
const publicKey="83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a";
const exact=(obj, keys)=>obj && typeof obj==="object" && !Array.isArray(obj) &&
  Object.keys(obj).sort().join(" ")===keys && !Object.keys(obj).some(k=>k.includes(" "));
const matches=(re,x)=>typeof x==="string" && re.test(x);
const count=x=>Number.isSafeInteger(x) && x>=0 && x<=1000000;
function time(x) {
  if (typeof x!=="string" || new Date(x).toISOString()!==x) throw Error("Invalid timestamp");
  return Date.parse(x);
}

// Independent implementation. This host never loads Raven application code.
// All advisory v1 fields are scalars or an array of pseudonymous entry IDs.
function extension(c, receipt, total) {
  if (!exact(c,"cutoff eligibleEntryIds enforcementActive evidenceCommitment ineligibleCount mode pendingCount policyHash policyVersion reviewDeadline version") ||
      c.version!=="raven-collector-advisory-v1" || c.mode!=="ADVISORY" || c.enforcementActive!==false ||
      c.policyVersion!=="collector-eligibility-v1" || !matches(hex,c.policyHash) || !matches(hex,c.evidenceCommitment) ||
      c.reviewDeadline!==receipt.closesAt || time(c.cutoff)!==time(receipt.closesAt)-1 ||
      time(receipt.opensAt)!==time(receipt.closesAt)-72*3600000 ||
      !count(c.pendingCount) || !count(c.ineligibleCount) || !Array.isArray(c.eligibleEntryIds) ||
      // This protocol version has no configured automation provider.
      c.eligibleEntryIds.length!==0 || c.pendingCount+c.ineligibleCount!==total) throw Error("Invalid advisory commitment");
  const supported=[true,false].some(requireHumanityProof=>sha({
    allocationMode:"PROTECTED_COMMUNITY",enabled:true,policy:{requireHumanityProof},policyVersion:c.policyVersion
  })===c.policyHash);
  if (!supported) throw Error("Unknown policy");
  return JSON.stringify(c,Object.keys(c).sort());
}

export function checkObservation(item,r,now) {
  try {
    const s=r.snapshot;
    if (!matches(uuid,item.campaignId) || !matches(hex,item.receiptHash) || r.campaignId!==item.campaignId ||
        r.stage!=="SNAPSHOT_FROZEN" || r.evidence!=null || r.settlement!=null || r.recovery!=null ||
        r.awardsEnabled!==false || r.externalAnchorVerified!==false || r.beaconSignatureVerified!==false || r.internalAwardsIssued===true ||
        !s || s.campaignId!==item.campaignId || s.receiptHash!==item.receiptHash ||
        s.algorithmVersion!=="raven-draw-preview-v1" || !matches(hex,r.termsHash) ||
        !Array.isArray(s.candidates) || s.candidateCount>10000 || s.candidateCount!==s.candidates.length ||
        !count(r.gtd) || !count(r.fcfs) || s.gtd!==r.gtd || s.fcfs!==r.fcfs ||
        r.beaconScheme!=="bls-unchained-g1-rfc9380" || r.beaconPublicKey!==publicKey) return false;
    const policy=s.collectorCommitment?.policyHash ?? null;
    if ((Object.hasOwn(item,"collectorPolicyHash") && item.collectorPolicyHash!==policy) ||
        (Object.hasOwn(r,"collectorPolicyHash") && r.collectorPolicyHash!==policy)) return false;
    const fields="algorithmVersion beaconAt beaconChainHash beaconRound campaignId candidateCount candidates "+
      (Object.hasOwn(s,"collectorCommitment")?"collectorCommitment ":"")+"fcfs frozenAt gtd receiptHash snapshotHash";
    if (!exact(s,fields) || "excludedEntryIds" in r || "exclusions" in r) return false;
    const wallets=new Set();
    let prev="";
    for (const row of s.candidates) {
      if (!exact(row,"id wallet") || !matches(uuid,row.id) || row.id<=prev || !matches(hex,row.wallet) || wallets.has(row.wallet)) return false;
      wallets.add(row.wallet);
      prev=row.id;
    }
    const hash=sha(["raven-draw-snapshot-v1",s.candidates.map(c=>[c.id,c.wallet])]);
    const close=time(r.closesAt), frozen=time(s.frozenAt);
    const round=Math.ceil((close+1800000-1692803367000)/3000)+1;
    const beaconAt=1692803367000+(round-1)*3000;
    if (round<1 || round>2147483647 || s.snapshotHash!==hash || s.beaconChainHash!==chain ||
        s.beaconRound!==round || time(s.beaconAt)!==beaconAt || frozen<close ||
        item.beaconRound!==round || item.beaconAt!==s.beaconAt || item.frozenAt!==s.frozenAt ||
        r.plan.beaconRound!==round || r.plan.beaconAt!==s.beaconAt || r.plan.beaconChainHash!==chain ||
        time(r.plan.freezeBy)!==beaconAt-300000 || !Number.isFinite(now.getTime()) ||
        now.getTime()<frozen || now.getTime()>beaconAt-300000) return false;
    const payload=[s.algorithmVersion,r.campaignId,r.termsHash,r.closesAt,s.frozenAt,s.gtd,s.fcfs,chain,round,s.beaconAt,hash,s.candidateCount];
    if (s.collectorCommitment!=null) payload.push("collector-advisory",extension(s.collectorCommitment,r,s.candidateCount));
    return sha(payload)===item.receiptHash;
  } catch { return false; }
}

export async function recordObservation(item,r,key,dir) {
  if (!checkObservation(item,r,new Date())) throw Error("Unverifiable pending receipt");
  // Recheck the independent clock after hashing, immediately before signing.
  const now=new Date();
  if (now.getTime()<time(item.frozenAt) || now.getTime()>time(item.beaconAt)-300000) throw Error("Outside witness window");
  const path=join(dir,item.campaignId+".json");
  const record={campaignId:item.campaignId,receiptHash:item.receiptHash,beaconRound:item.beaconRound,witnessedAt:now.toISOString()};
  record.signature=sign(null,Buffer.from(JSON.stringify(["raven-independent-witness-v1",record.campaignId,record.receiptHash,record.beaconRound,record.witnessedAt])),key).toString("hex");
  await writeFile(path,JSON.stringify(record),{flag:"wx",mode:0o600});
}

// A previous observation is a pin, not permission to skip a different queue
// entry or to report a corrupt local record as healthy. Never overwrite it.
export function checkRecordedObservation(item,record,key) {
  if (!exact(record,"beaconRound campaignId receiptHash signature witnessedAt") ||
      record.campaignId!==item.campaignId || record.receiptHash!==item.receiptHash ||
      record.beaconRound!==item.beaconRound || !matches(/^[0-9a-f]{128}$/,record.signature) ||
      time(record.witnessedAt)<time(item.frozenAt) || time(record.witnessedAt)>time(item.beaconAt)-300000 ||
      time(record.witnessedAt)>Date.now()) throw Error("Conflicting witness record");
  const message=["raven-independent-witness-v1",record.campaignId,record.receiptHash,record.beaconRound,record.witnessedAt];
  if(!verify(null,Buffer.from(JSON.stringify(message)),key,Buffer.from(record.signature,"hex")))
    throw Error("Invalid stored witness signature");
}

async function main() {
  const api=new URL(process.env.RAVEN_PUBLIC_API??"");
  if(api.protocol!=="https:"||api.username||api.password)throw Error("HTTPS Raven API required");
  const base=api.href.replace(/\/$/,"");
  const key=createPrivateKey(await readFile(process.env.WITNESS_PRIVATE_KEY_FILE??""));
  if(key.asymmetricKeyType!=="ed25519")throw Error("Ed25519 key required");
  const keyHex=createPublicKey(key).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
  const dir=process.env.WITNESS_DATA_DIR??"./witness-records";
  await mkdir(dir,{recursive:true,mode:0o700});
  console.log("Independent witness public key:",keyHex);
  async function readApi(path){const res=await fetch(base+path,{signal:AbortSignal.timeout(10000),redirect:"error",cache:"no-store"});if(!res.ok)throw Error("Public API unavailable");const j=await res.json();if(!j.success)throw Error("Public API error");return j.data;}
  async function observe(item){
   if(!matches(uuid,item.campaignId)||!matches(hex,item.receiptHash))throw Error("Invalid witness queue item");
   const path=join(dir,item.campaignId.toLowerCase()+".json");
   try{
     const saved=JSON.parse(await readFile(path,"utf8"));
     checkRecordedObservation(item,saved,createPublicKey(key));
     return;
   }catch(e){if(e.code!=="ENOENT")throw e;}
   const r=await readApi("/collabs/proofs/"+item.campaignId);
   await recordObservation(item,r,key,dir);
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
}

if (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) await main();
