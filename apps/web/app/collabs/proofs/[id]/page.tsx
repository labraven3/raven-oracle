"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { API_BASE_URL } from "@/lib/api-config";
import { useTheme } from "@/contexts/ThemeContext";

import type { Receipt, Verification } from "@/lib/draw-receipt";

const verificationText: Record<Verification,string> = {
  snapshot: "Snapshot hashes match. The receipt has no witness or beacon evidence yet.",
  "untrusted-key": "The signatures and draw match the supplied data. Enter an independently obtained witness key to verify the signer.",
  "draw-only": "Witness signature, Quicknet randomness and original ranking verified. Campaign status, settlement, awards and private exclusions remain unverified, even if none are listed.",
  unavailable: "Campaign unavailable. The receipt cannot confirm a current result or award.",
  invalid: "Verification failed. Check the witness key and receipt before relying on this draw.",
};
const labels:Record<string,string>={SCHEDULED:"Registration scheduled",REGISTRATION_OPEN:"Registration open",AWAITING_SNAPSHOT:"Awaiting snapshot",SNAPSHOT_FROZEN:"Snapshot frozen",FREEZE_WINDOW_MISSED:"Freeze window missed",UNAVAILABLE:"Campaign unavailable",SETTLED:"Internal settlement recorded",EXPIRED_NO_SNAPSHOT:"Expired · snapshot deadline missed"};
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
  const [key,setKey]=useState("");
  const [checking,setChecking]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      try{const res=await fetch(API_BASE_URL+"/collabs/proofs/"+encodeURIComponent(id),{signal:controller.signal,cache:"no-store",credentials:"omit"});const payload=await res.json();if(!res.ok||!payload.success)throw Error(payload.code==="COLLAB_NOT_AVAILABLE"?"Draw receipt preview is disabled in this environment.":"Receipt not available.");const response:Receipt=payload.data;
        if (response.campaignId!==id || (response.snapshot && (!Array.isArray(response.snapshot.candidates) ||
            response.snapshot.candidates.length>10000 || !response.snapshot.candidates.every(c=>typeof c?.id==="string"))) ||
            (response.settlement && (!Array.isArray(response.settlement.excludedEntryIds) || !Array.isArray(response.settlement.awards) ||
             !response.settlement.awards.every(a=>typeof a?.entryId==="string" && typeof a?.tier==="string")))) throw Error("Invalid receipt.");
        if(!controller.signal.aborted){setData(response);setError("");}}
      catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Unable to load receipt.");}
      finally{if(!controller.signal.aborted)setLoading(false);}
    }
    void load();
    return()=>controller.abort();
  },[id]);
  async function verify() {
    if (!data || checking) return;
    setChecking(true);
    setCheck("");
    try {
      const {verifyReceipt}=await import("@/lib/draw-receipt");
      setCheck(verificationText[verifyReceipt(data,id,key.trim())]);
    } catch { setCheck("Local verification unavailable in this browser."); }
    finally { setChecking(false); }
  }
  function download(){if(!data)return;const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="raven-draw-receipt-"+data.campaignId+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  const s=data?.snapshot;
  const advisory=s?.collectorCommitment;
  const match=s?.candidates.some(c=>c.id===entry.trim());
  return <main className={`min-h-screen ${light?"bg-[#f6f7fb] text-slate-900":"bg-[#09090d] text-zinc-100"}`}><div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
    <Link href="/collabs/campaigns" className={`text-sm ${muted}`}>← Protected campaigns</Link>
    <p className="mt-6 text-xs font-semibold uppercase tracking-widest text-violet-500">Raven Guard · Transparency preview</p>
    <h1 className="mt-3 text-4xl font-semibold tracking-tight">Public draw receipt</h1>
    <p className={`mt-4 text-sm leading-6 ${muted}`}>Inspect the candidate commitment and predetermined future randomness round. This is a development preview, not proof of a completed fair draw or a whitelist grant.</p>
    {loading&&<p className="mt-6">Loading receipt…</p>}{error&&<p role="alert" className="mt-6 text-sm text-amber-500">{error}</p>}
    {data&&<><div className={`mt-6 rounded-2xl border p-5 ${panel}`}><p className="font-semibold">{labels[data.stage]??data.stage}</p><div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">{[{name:"GTD reserved",value:data.gtd},{name:"FCFS reserved",value:data.fcfs},{name:"Candidates",value:s?s.candidateCount:"Not frozen"}].map(t=><div key={t.name} className="rounded-xl border border-current/10 p-3"><p className={`text-xs ${muted}`}>{t.name}</p><p className="mt-2 text-xl font-semibold">{t.value}</p></div>)}</div>
      <dl className="mt-5 space-y-3 text-sm"><dt className={muted}>Registration closes</dt><dd>{new Date(data.closesAt).toLocaleString()}</dd><dt className={muted}>Fixed drand Quicknet round</dt><dd>{data.plan.beaconRound.toLocaleString()} · {new Date(data.plan.beaconAt).toLocaleString()}</dd><dt className={muted}>Latest snapshot deadline</dt><dd>{new Date(data.plan.freezeBy).toLocaleString()}</dd><dt className={muted}>Terms commitment</dt><dd className="break-all font-mono text-xs">{data.termsHash}</dd></dl>
      <p className="mt-5 text-sm text-amber-500">{data.evidence?"The server supplied witness and beacon evidence. Verify it locally with an independent witness key.":"Awaiting independent witness and beacon signature evidence."} {data.settlement?"The server reports internal awards. The witness does not certify these awards or grant mint rights.":"The server reports no internal awards."}</p></div>
      {s&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Frozen candidate receipt</h2><dl className="mt-4 space-y-3 text-sm"><dt className={muted}>Frozen at</dt><dd>{new Date(s.frozenAt).toLocaleString()}</dd><dt className={muted}>Snapshot hash</dt><dd className="break-all font-mono text-xs">{s.snapshotHash}</dd><dt className={muted}>Receipt hash</dt><dd className="break-all font-mono text-xs">{s.receiptHash}</dd></dl>
        {advisory && <div className="mt-5 border-t border-current/15 pt-4">
          <h3 className="font-semibold">Collector review · advisory only</h3>
          <p className={`mt-2 text-sm ${muted}`}>Collector reviews did not filter this draw. The full frozen candidate list determines the ranking.</p>
          <dl className="mt-3 space-y-2 text-sm">
            <dt>Policy version</dt><dd>{String(advisory.policyVersion)}</dd>
            <dt>Policy hash</dt><dd className="break-all font-mono text-xs">{String(advisory.policyHash)}</dd>
            <dt>Evidence commitment</dt><dd className="break-all font-mono text-xs">{String(advisory.evidenceCommitment)}</dd>
            <dt>Evidence cutoff</dt><dd>{String(advisory.cutoff)}</dd>
            <dt>Review deadline</dt><dd>{String(advisory.reviewDeadline)}</dd>
          </dl>
        </div>}
        {data.evidence && <label className="mt-5 block text-sm font-semibold">Trusted witness public key
          <input disabled={checking} autoComplete="off" value={key} onChange={e=>{setKey(e.target.value);setCheck("");}}
            placeholder="64 hex characters from the independent witness" className="mt-2 w-full rounded-lg border border-current/20 bg-transparent px-3 py-2 text-sm"/>
          <span className={`mt-2 block text-xs font-normal ${muted}`}>Use a key obtained separately from this receipt. It stays in your browser.</span>
        </label>}
        <div className="mt-5 flex flex-wrap gap-3"><button disabled={checking} onClick={()=>void verify()} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white">{checking?"Checking…":data.evidence?"Verify draw locally":"Check hashes locally"}</button><button onClick={download} className="rounded-lg border border-current/20 px-4 py-2 text-sm">Download JSON</button></div>{check&&<p role="status" className="mt-3 text-sm">{check}</p>}
        <label className="mt-6 block text-sm font-semibold">Check your entry reference<input value={entry} onChange={e=>setEntry(e.target.value)} placeholder="Paste your entry UUID" className="mt-2 w-full rounded-lg border border-current/20 bg-transparent px-3 py-2 text-sm"/></label>{entry.trim()&&<p className="mt-2 text-sm">{match?"Entry reference included in the snapshot.":"Entry reference not included."}</p>}
        <p className={`mt-4 text-xs leading-5 ${muted}`}>Candidate records use pseudonymous entry IDs and salted wallet commitments. The lookup runs locally. A matching hash does not prove that every eligible participant was included.</p></section>}
      {data.recovery&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Automatic expiry record</h2><p className="mt-3 text-sm">No valid candidate snapshot was recorded before the fixed deadline. No draw or award occurred. {data.recovery.releasedGtd} GTD and {data.recovery.releasedFcfs} FCFS returned to the project budget.</p><p className={`mt-2 text-xs ${muted}`}>Original round: {data.recovery.beaconRound} · Recorded {new Date(data.recovery.recoveredAt).toLocaleString()}. No replacement round is selected.</p></section>}{data.evidence&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Draw evidence</h2><dl className="mt-4 space-y-3 text-sm"><dt className={muted}>Witness time</dt><dd>{new Date(data.evidence.witnessedAt).toLocaleString()}</dd><dt className={muted}>Witness public key</dt><dd className="break-all font-mono text-xs">{data.evidence.witnessKey}</dd><dt className={muted}>Beacon signature</dt><dd className="break-all font-mono text-xs">{data.evidence.beaconSignature}</dd><dt className={muted}>Randomness</dt><dd className="break-all font-mono text-xs">{data.evidence.randomness}</dd></dl></section>}{data.settlement&&<section className={`mt-5 rounded-2xl border p-5 ${panel}`}><h2 className="text-xl font-semibold">Internal settlement</h2><p className="mt-3 text-sm">{data.settlement.gtdCount} GTD · {data.settlement.fcfsCount} FCFS awarded</p><p className={`mt-2 text-sm ${muted}`}>{data.settlement.releasedGtd+data.settlement.releasedFcfs} unused spots returned · {data.settlement.excludedEntryIds.length} previous project winners excluded</p>{entry.trim()&&<p className="mt-3 text-sm">{data.settlement.awards.find(a=>a.entryId===entry.trim())?.tier? "Internal award: "+data.settlement.awards.find(a=>a.entryId===entry.trim())?.tier:"No internal award for this reference."}</p>}<p className={`mt-3 text-xs ${muted}`}>Identity-based exclusions cannot all be independently checked from pseudonymous receipts. No on-chain mint right is guaranteed.</p></section>}{!s&&<button onClick={download} className="mt-5 rounded-lg border border-current/20 px-4 py-2 text-sm">Download planned receipt JSON</button>}
    </>}
  </div></main>;
}
