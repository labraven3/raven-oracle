"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useClock } from "@/lib/client-state";
import { date, Notice, request, Shell, useData } from "./shared";
import s from "./eligibility.module.css";

type Appeal = {createdAt:string; resolvedAt:string|null; reviewReason:string|null};
type Entry = {
  campaignId:string; entryId:string; projectName:string; communityName:string; closesAt:string;
  stage:string; available:boolean;
  collector:null | {policyHash:string; requireHumanityProof:boolean; canReview:boolean; enforcementActive:false; appeal:Appeal|null};
};
type Scheduled = Entry & {collector:NonNullable<Entry["collector"]>};
type Signal = {state:string; observedAt:string; expiresAt:string; source:string; version:string};
type Check = {
  campaignId:string; entryId:string; policyHash:string; enforcementActive:false;
  decision:{status:"pending_review"|"ineligible"|"eligible";reasons:string[]};
  evidence:Record<"walletOwnership"|"duplicateEntry"|"humanity"|"automationAbuse",Signal>;
  observedAt:string; expiresAt:string; reviewDeadline:string; appeal:Appeal|null;
};
const signals = [
  ["walletOwnership","Wallet ownership"],["duplicateEntry","Allocation history"],
  ["humanity","Humanity proof"],["automationAbuse","Automation checks"],
] as const;
const states:Record<string,string>={
  verified:"Verified", missing:"Proof needed", unavailable:"Unavailable",
  prior_project_award:"Previous project award", no_confirmed_abuse:"No duplicate confirmed",
  suspected:"Review pending", confirmed:"Confirmed",
};
const status={pending_review:"Pending review", ineligible:"Ineligible", eligible:"Eligible"};
const endpoint=(row:Scheduled)=>"/campaigns/"+row.campaignId;

function AppealHistory({appeal}:{appeal:Appeal}) {
  return <div className={s.note}>
    <strong>{appeal.resolvedAt?"Appeal reviewed":"Appeal submitted"}</strong>
    <p>{date(appeal.createdAt)}</p>
    {appeal.resolvedAt && <p>Reviewed {date(appeal.resolvedAt)} · {appeal.reviewReason}</p>}
  </div>;
}

function Assessment({row,now}:{row:Scheduled;now:number}) {
  const {value,error,refresh}=useData<Check>(endpoint(row)+"/collector-evidence");
  const [saved,setSaved]=useState<Check>();
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState("");
  const [reason,setReason]=useState("");
  const check=saved??value;
  if (!check) return <Notice error={error} retry={refresh}/>;
  if (check.campaignId!==row.campaignId || check.entryId!==row.entryId || check.policyHash!==row.collector.policyHash ||
      check.enforcementActive!==false || check.reviewDeadline!==row.closesAt)
    return <p role="alert">This response does not match your preview. Reload before continuing.</p>;

  const current=Date.parse(check.observedAt)<=now && now<Date.parse(check.expiresAt);
  const cooldown=saved ? Math.max(0, Math.ceil((Date.parse(saved.observedAt)+30000-now)/1000)) : 0;
  async function update(appeal:boolean) {
    if (busy || now>=Date.parse(row.closesAt)) return;
    setBusy(true);
    setFeedback("");
    try {
      const result=await request<Check>(endpoint(row)+(appeal?"/collector-appeal":"/collector-evidence/refresh"),
        undefined,appeal?{reason:reason.trim()}:{});
      setSaved(result);
      setReason("");
      setFeedback(appeal?"The reviewer received your request.":"The server saved a fresh assessment.");
    } catch (err) { setFeedback(err instanceof Error?err.message:"Unable to update your review."); }
    finally { setBusy(false); }
  }
  function appeal(event:FormEvent) {
    event.preventDefault();
    if (reason.trim().length>=10) void update(true);
  }
  return <>
    <div className={s.row}>
      <div><small>Advisory result</small><h3>{current?status[check.decision.status]:"Check expired"}</h3></div>
      <div><small>{current?"Valid until":"Expired at"}</small>{date(check.expiresAt)}</div>
    </div>
    <p>{current?"Checks expire within five minutes. The final snapshot uses only saved evidence that is fresh at closing.":"Save a new check for the current result. An expired check cannot qualify you."}</p>
    {current && check.decision.reasons.includes("PRIOR_PROJECT_AWARD") &&
      <p className={s.note}>An earlier award counts toward this project’s one-award limit. Trading has no effect on this check.</p>}
    <dl className="mt-4">
      {signals.map(([key,label])=>{
        const signal=check.evidence[key];
        const fresh=current && Date.parse(signal.observedAt)<=now && now<Date.parse(signal.expiresAt);
        return <div key={key} className={s.row}>
          <dt>{label}{key==="humanity"&&!row.collector.requireHumanityProof?" (optional)":""}</dt>
          <dd>{fresh?states[signal.state]??"Unknown":"Expired"}</dd>
        </div>;
      })}
    </dl>
    {check.evidence.walletOwnership.state==="missing" && <Link href={"/collabs/campaigns/"+row.campaignId}>Connect and sign with your wallet ↗</Link>}
    <details><summary>Evidence sources and times</summary>
      {signals.map(([key,label])=>{
        const info=check.evidence[key];
        return <div className={s.row} key={key}><div><strong>{label}</strong><small>{info.source} · {info.version}</small></div>
          <small>{date(info.observedAt)} – {date(info.expiresAt)}</small></div>;
      })}
    </details>
    <button className={s.action} type="button" disabled={busy || cooldown>0} onClick={()=>void update(false)}>
      {busy?"Saving…":cooldown?"Check again in "+cooldown+"s":"Refresh and save checks"}
    </button>
    <p role="status" className="my-3">{feedback}</p>
    {check.appeal?<AppealHistory appeal={check.appeal}/>:check.decision.status!=="eligible" &&
      <form onSubmit={appeal} className={s.section}>
        <h3>Request an independent review</h3>
        <p>You can appeal once before closing. A reviewer can recheck available evidence. Missing provider data may still leave your review pending.</p>
        <label className="mt-3">What should the reviewer check?
          <textarea rows={3} required minLength={10} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} />
        </label>
        <small>{reason.trim().length} / 1,000 · At least 10 characters. Never include private keys or recovery phrases.</small>
        <button className={s.action} disabled={busy || reason.trim().length<10}>Submit appeal</button>
      </form>}
  </>;
}

export default function Eligibility() {
  const history=useData<{registrations:Entry[];truncated:boolean}>("/my-registrations");
  const [selected,select]=useState("");
  const now=useClock();
  const entries=history.value?.registrations.filter((row):row is Scheduled=>Boolean(row.collector))??[];
  const row=entries.find(entry=>entry.entryId===selected)??entries[0];
  return <Shell>
    {!history.value?<Notice error={history.error} retry={history.refresh}/>:!row?
      <section className={s.section}><h2>No advisory registrations</h2>
        <p>Register for a campaign marked “Advisory preview” to see your checks here. Ordinary raffles and previous awards stay in your history.</p>
        <Link href="/collabs/campaigns">Browse campaigns →</Link></section>:
      <div className={s.grid}>
        <aside><h2>My campaigns</h2>
          {entries.map(item=><button key={item.entryId} type="button" className={s.row}
            aria-pressed={item.entryId===row.entryId} onClick={()=>select(item.entryId)}>
            <strong>{item.projectName}</strong><small>{item.communityName}</small>
            <small>{item.stage==="CANCELLED"?"Cancelled":now>=Date.parse(item.closesAt)?"Closed":"Closes "+date(item.closesAt)}</small>
          </button>)}
        </aside>
        <section className={s.section}>
          <span className={s.tag}>{row.communityName}</span><h2>{row.projectName}</h2>
          <p>Review deadline · {date(row.closesAt)}</p>
          <details><summary>My entry and policy</summary><small>Campaign ID</small><code>{row.campaignId}</code><small>Entry ID</small><code>{row.entryId}</code><small>Policy hash</small><code>{row.collector.policyHash}</code></details>
          {row.available && row.collector.canReview && row.collector.enforcementActive===false && now<Date.parse(row.closesAt)?
            <Assessment key={row.entryId} row={row} now={now}/>:<>
              <p className={s.note}>{row.stage==="CANCELLED"?"Campaign cancelled.":now>=Date.parse(row.closesAt)?"Review window closed.":"Reviews are unavailable for this campaign."}</p>
              {row.collector.appeal && <AppealHistory appeal={row.collector.appeal}/>}
            </>}
          <Link href={"/collabs/proofs/"+row.campaignId}>Inspect public draw receipt ↗</Link>
        </section>
      </div>}
    {history.value?.truncated && <small>Showing matches from your 100 most recent registrations.</small>}
  </Shell>;
}
