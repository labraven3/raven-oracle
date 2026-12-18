"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { API_BASE_URL } from "@/lib/api-config";
import { useTheme } from "@/contexts/ThemeContext";

type Candidate={id:string;wallet:string};
type Snapshot={algorithmVersion:string;snapshotHash:string;receiptHash:string;candidateCount:number;candidates:Candidate[];gtd:number;fcfs:number;beaconChainHash:string;beaconRound:number;beaconAt:string;frozenAt:string};
type Receipt={campaignId:string;stage:string;termsHash:string;closesAt:string;gtd:number;fcfs:number;plan:{beaconRound:number;beaconAt:string;freezeBy:string;beaconChainHash:string};beaconPublicKey:string;beaconScheme:string;snapshot:Snapshot|null;externalAnchorVerified:boolean;beaconSignatureVerified:boolean;internalAwardsIssued?:boolean;awardsEnabled:false;recovery?:{reason:string;freezeBy:string;beaconRound:number;releasedGtd:number;releasedFcfs:number;recoveredAt:string}|null;evidence?:{beaconRound:number;beaconSignature:string;randomness:string;witnessKey:string;witnessSignature:string;witnessedAt:string;result:{gtd:string[];fcfs:string[]}}|null;settlement?:{gtdCount:number;fcfsCount:number;releasedGtd:number;releasedFcfs:number;excludedEntryIds:string[];awards:{entryId:string;tier:string}[]}|null};
async function sha(value:unknown){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)));return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,"0")).join("");}
async function verifyReceipt(r:Receipt){
  const s=r.snapshot;
  if(!s)return false;
  const candidates=[...s.candidates].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if(candidates.length!==s.candidateCount||new Set(candidates.map(c=>c.id)).size!==candidates.length||new Set(candidates.map(c=>c.wallet)).size!==candidates.length||candidates.some(c=>!c.id||!/^[a-f0-9]{64}$/.test(c.wallet)))return false;
  const snapshotHash=await sha(["raven-draw-snapshot-v1",candidates.map(c=>[c.id,c.wallet])]);
  const expectedRound=Math.ceil((Date.parse(r.closesAt)+1800000-1692803367000)/3000)+1;
  if(s.algorithmVersion!=="raven-draw-preview-v1"||s.beaconChainHash!=="52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971"||s.beaconRound!==expectedRound||s.beaconRound!==r.plan.beaconRound||Date.parse(s.beaconAt)!==1692803367000+(expectedRound-1)*3000||Date.parse(s.frozenAt)<Date.parse(r.closesAt)||Date.parse(s.frozenAt)>Date.parse(s.beaconAt)-300000||s.gtd!==r.gtd||s.fcfs!==r.fcfs||snapshotHash!==s.snapshotHash)return false;
  const receiptHash=await sha([s.algorithmVersion,r.campaignId,r.termsHash,r.closesAt,s.frozenAt,s.gtd,s.fcfs,s.beaconChainHash,s.beaconRound,s.beaconAt,snapshotHash,candidates.length]);
  return receiptHash===s.receiptHash;
}
const labels:Record<string,string>={REGISTRATION_OPEN:"Registration open",AWAITING_SNAPSHOT:"Awaiting snapshot",SNAPSHOT_FROZEN:"Snapshot frozen",FREEZE_WINDOW_MISSED:"Freeze window missed",UNAVAILABLE:"Campaign unavailable",SETTLED:"Internal settlement recorded",EXPIRED_NO_SNAPSHOT:"Expired · snapshot deadline missed"};
export default function PublicDrawReceipt(){
  const {id}=useParams<{id:string}>();
  return <ReceiptView key={id} id={id} />;
}
function ReceiptView({id}:{id:string}){
  const {theme}=useTheme();
  const light=theme==="light";
  const panel=light?"border-slate-200 bg-white":"border-white/10 bg-[#111118]";
  const muted=light?"text-slate-600":"text-zinc-400";
  const [data,setData]=useState<Receipt|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[check,setCheck]=useState(""),[entry,setEntry]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      try{const res=await fetch(API_BASE_URL+"/collabs/proofs/"+encodeURIComponent(id),{signal:controller.signal,cache:"no-store",credentials:"omit"});const payload=await res.json();if(!res.ok||!payload.success)throw Error(payload.code==="COLLAB_NOT_AVAILABLE"?"Draw receipt preview is disabled in this environment.":"Receipt not available.");if(!controller.signal.aborted){setData(payload.data);setError("");}}
      catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Unable to load receipt.");}
      finally{if(!controller.signal.aborted)setLoading(false);}
    }
    void load();
    return()=>controller.abort();
  },[id]);
  async function verify(){if(!data)return;try{setCheck(await verifyReceipt(data)?"Local hash check passed. This does not verify beacon signatures, external publication time, or eligibility.":"Receipt failed local consistency checks.");}catch{setCheck("Local verification unavailable in this browser.");}}
  function download(){if(!data)return;const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="raven-draw-receipt-"+data.campaignId+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  const s=data?.snapshot;
  const match=s?.candidates.some(c=>c.id===entry.trim());
  return <main className={`min-h-screen ${light?"bg-[#f6f7fb] text-slate-900":"bg-[#09090d] text-zinc-100"}`}><div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
    <Link href="/collabs/campaigns" className={`text-sm ${muted}`}>← Protected campaigns</Link>
    <p className="mt-6 text-xs font-semibold uppercase tracking-widest text-violet-500">Raven Guard · Transparency preview</p>
    <h1 className="mt-3 text-4xl font-semibold tracking-tight">Public draw receipt</h1>
    <p className={`mt-4 text-sm leading-6 ${muted}`}>Inspect the candidate commitment and predetermined future randomness round. This is a development preview, not proof of a completed fair draw or a whitelist grant.</p>
    {loading&&<p className="mt-6">Loading receipt…</p>}{error&&<p role="alert" className="mt-6 text-sm text-amber-500">{error}</p>}
    {data&&<><div className={`mt-6 rounded-2xl border p-5 ${panel}`}><p className="font-semibold">{labels[data.stage]??data.stage}</p><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{[{name:"GTD reserved",value:data.gtd},{name:"FCFS reserved",value:data.fcfs},{name:"Candidates",value:s?s.candidateCount:"Not frozen"}].map(t=><div key={t.name} className="rounded-xl border border-current/10 p-3"><p className={`text-xs ${muted}`}>{t.name}</p><p className="mt-2 text-xl font-semibold">{t.value}</p></div>)}</div>
      <dl className="mt-5 space-y-3 text-sm"><dt className={muted}>Registration closes</dt><dd>{new Date(data.closesAt).toLocaleString()}</dd><dt className={muted}>Fixed drand Quicknet round</dt><dd>{data.plan.beaconRound.toLocaleString()} · {new Date(data.plan.beaconAt).toLocaleString()}</dd><dt className={muted}>Latest snapshot deadline</dt><dd>{new Date(data.plan.freezeBy).toLocaleString()}</dd><dt className={muted}>Terms commitment</dt><dd className="break-all font-mono text-xs">{data.termsHash}</dd></dl>
      <p className="mt-5 text-sm text-amber-500">{data.evidence?"Server reports verified beacon and configured witness signatures. Independent verification requires the exported evidence and a trusted witness key.":"Awaiting independent witness and beacon signature evidence."} {data.settlement?"Internal awards recorded; on-chain mint rights are not enforced.":"No internal awards recorded."}</p></div>
      {s&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Frozen candidate receipt</h2><dl className="mt-4 space-y-3 text-sm"><dt className={muted}>Frozen at</dt><dd>{new Date(s.frozenAt).toLocaleString()}</dd><dt className={muted}>Snapshot hash</dt><dd className="break-all font-mono text-xs">{s.snapshotHash}</dd><dt className={muted}>Receipt hash</dt><dd className="break-all font-mono text-xs">{s.receiptHash}</dd></dl>
        <div className="mt-5 flex flex-wrap gap-3"><button onClick={()=>void verify()} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">Check hashes locally</button><button onClick={download} className="rounded-lg border border-current/20 px-4 py-2 text-sm">Download JSON</button></div>{check&&<p role="status" className="mt-3 text-sm">{check}</p>}
        <label className="mt-6 block text-sm font-semibold">Check your entry reference<input value={entry} onChange={e=>setEntry(e.target.value)} placeholder="Paste your entry UUID" className="mt-2 w-full rounded-lg border border-current/20 bg-transparent px-3 py-2 text-sm"/></label>{entry.trim()&&<p className="mt-2 text-sm">{match?"Entry reference included in the snapshot.":"Entry reference not included."}</p>}
        <p className={`mt-4 text-xs leading-5 ${muted}`}>Candidate records use pseudonymous entry IDs and salted wallet commitments. The lookup runs locally. A matching hash does not prove that every eligible participant was included.</p></section>}
      {data.recovery&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Automatic expiry record</h2><p className="mt-3 text-sm">No valid candidate snapshot was recorded before the fixed deadline. No draw or award occurred. {data.recovery.releasedGtd} GTD and {data.recovery.releasedFcfs} FCFS returned to the project budget.</p><p className={`mt-2 text-xs ${muted}`}>Original round: {data.recovery.beaconRound} · Recorded {new Date(data.recovery.recoveredAt).toLocaleString()}. No replacement round is selected.</p></section>}{data.evidence&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Draw evidence</h2><dl className="mt-4 space-y-3 text-sm"><dt className={muted}>Witness time</dt><dd>{new Date(data.evidence.witnessedAt).toLocaleString()}</dd><dt className={muted}>Witness public key</dt><dd className="break-all font-mono text-xs">{data.evidence.witnessKey}</dd><dt className={muted}>Beacon signature</dt><dd className="break-all font-mono text-xs">{data.evidence.beaconSignature}</dd><dt className={muted}>Randomness</dt><dd className="break-all font-mono text-xs">{data.evidence.randomness}</dd></dl></section>}{data.settlement&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Internal settlement</h2><p className="mt-3 text-sm">{data.settlement.gtdCount} GTD · {data.settlement.fcfsCount} FCFS awarded</p><p className={`mt-2 text-sm ${muted}`}>{data.settlement.releasedGtd+data.settlement.releasedFcfs} unused spots returned · {data.settlement.excludedEntryIds.length} previous project winners excluded</p>{entry.trim()&&<p className="mt-3 text-sm">{data.settlement.awards.find(a=>a.entryId===entry.trim())?.tier? "Internal award: "+data.settlement.awards.find(a=>a.entryId===entry.trim())?.tier:"No internal award for this reference."}</p>}<p className={`mt-3 text-xs ${muted}`}>Identity-based exclusions cannot all be independently checked from pseudonymous receipts. No on-chain mint right is guaranteed.</p></section>}{!s&&<button onClick={download} className="mt-5 rounded-lg border border-current/20 px-4 py-2 text-sm">Download planned receipt JSON</button>}
    </>}
  </div></main>;
}
