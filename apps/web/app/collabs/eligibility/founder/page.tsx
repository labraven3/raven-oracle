"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useClock } from "@/lib/client-state";
import { date, Notice, request, Shell, useData } from "../shared";
import s from "../eligibility.module.css";

type Membership={projectId:string;role:string;workspace:{project:{name:string}}};
type Community={id:string;name:string;officialUrl:string};
type Terms={mode:"ADVISORY";opensAt:string;policyHash:string;config:{policy:{requireHumanityProof:boolean}}};
type Agreement={
  id:string; communityName:string; state:string; gtd:number; fcfs:number; collectorTerms:Terms|null;
  acceptance:{acceptedAt:string;termsHash:string}|null;
  campaign:null|{id:string;closesAt:string;_count:{entries:number};collectorEligibilityPolicy:null|{policyHash:string;lockedAt:string|null}};
};
type Workspace={
  role:string;collectorPreviewEnabled:boolean; mintTarget:unknown; sealedAllowlist:unknown;
  pools:{tier:string;total:number;reserved:number;distributed:number}[]; agreements:Agreement[];
};

function Schedule({path,available,done,now}:{now:number;path:string;available:number[];done:()=>void}) {
  const [query,setQuery]=useState("");
  const communities=useData<Community[]>("/communities?q="+encodeURIComponent(query.trim()));
  const [communityId,choose]=useState("");
  const [opening,setOpening]=useState("");
  const [humanity,requireProof]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const retry=useRef<{fingerprint:string;requestId:string}|null>(null);
  const start=Date.parse(opening);
  const partner=communities.value?.find(c=>c.id===communityId);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !partner) return;
    const form=new FormData(event.currentTarget);
    const gtd=Number(form.get("gtd")),fcfs=Number(form.get("fcfs"));
    if (gtd+fcfs<=0) return setError("Enter at least one spot.");
    if (!Number.isFinite(start) || start<=now) return setError("Choose a future date and time.");
    const collector={opensAt:new Date(start).toISOString(),config:{
      enabled:true,allocationMode:"PROTECTED_COMMUNITY",policyVersion:"collector-eligibility-v1",
      policy:{requireHumanityProof:humanity},
    }};
    const proposal={communityId,gtd,fcfs,collector};
    const fingerprint=JSON.stringify(proposal);
    if (retry.current?.fingerprint!==fingerprint) retry.current={fingerprint,requestId:crypto.randomUUID()};
    if (!window.confirm("Propose "+gtd+" GTD and "+fcfs+" FCFS to "+partner.name+" for "+date(collector.opensAt)+"? The community must accept before you can reserve.")) return;
    setBusy(true);
    setError("");
    try {
      await request(path+"/proposals",undefined,{...proposal,requestId:retry.current.requestId});
      done();
    } catch (err) {setError(err instanceof Error?err.message:"Unable to propose this schedule.");}
    finally {setBusy(false);}
  }
  return <form className={s.section} onSubmit={submit}>
    <h2>Plan a preview</h2>
    <fieldset disabled={busy}>
      <label>Find a community<input type="search" maxLength={120} value={query} onChange={e=>{setQuery(e.target.value);choose("");}}/></label>
      {communities.value?<label>Verified community
        <select required value={communityId} onChange={e=>choose(e.target.value)}>
          <option value="">{communities.value.length?"Choose a community":"No matches"}</option>
          {communities.value.map(c=><option key={c.id} value={c.id}>{c.name} · {c.officialUrl}</option>)}
        </select>
      </label>:<Notice error={communities.error} retry={communities.refresh}/>}
      {partner && <p className={s.note}>Selected community · {partner.name}<small>{partner.officialUrl}</small></p>}
      <div className={s.split}>
        {["GTD","FCFS"].map((tier,i)=><label key={tier}>{tier} spots
          <input required type="number" name={tier.toLowerCase()} min={0} max={available[i]} defaultValue={0}/>
        </label>)}
      </div>
      <label>Opening time · local
        <input required type="datetime-local" value={opening} onChange={e=>setOpening(e.target.value)}/>
      </label>
      {Number.isFinite(start) && <p className={s.note}>Starts {date(new Date(start).toISOString())}<br/>Closes {date(new Date(start+72*3600000).toISOString())}</p>}
      <label><input type="checkbox" checked={humanity} onChange={e=>requireProof(e.target.checked)}/>Request humanity proof in this policy</label>
      <small>Registration lasts 72 hours. Membership must predate opening by seven days. Missing proof remains pending. The policy locks when you reserve.</small>
      <button className={s.action} disabled={!partner || !opening}>{busy?"Sending…":"Propose preview"}</button>
    </fieldset>
    {error && <p role="alert" className={s.note}>{error}</p>}
  </form>;
}

function Project({id}:{id:string}) {
  const path="/workspaces/"+id;
  const {value:project,error,refresh}=useData<Workspace>(path);
  const [notice,setNotice]=useState("");
  const [reserving,setReserving]=useState(false);
  const now=useClock();
  if (!project) return <Notice error={error} retry={refresh}/>;
  if (project.role!=="FOUNDER") return <p role="alert">Founder access is required.</p>;
  const tiers=["GTD","FCFS"].map(tier=>project.pools.find(p=>p.tier===tier));
  const available=tiers.map(p=>p?Math.max(0,p.total-p.reserved-p.distributed):0);
  const enabled=project.collectorPreviewEnabled===true && !project.mintTarget && !project.sealedAllowlist;
  async function reserve(a:Agreement) {
    if (!enabled || !a.collectorTerms || !a.acceptance || reserving) return;
    if (!window.confirm("Lock the accepted policy and reserve "+a.gtd+" GTD and "+a.fcfs+" FCFS for "+a.communityName+"? This preview holds the budget until released.")) return;
    setReserving(true);
    try {
      await request(path+"/proposals/"+a.id+"/decision",undefined,{decision:"RESERVE"});
      setNotice("Preview reserved. The policy is locked.");
      refresh();
    } catch (err) { setNotice(err instanceof Error?err.message:"Could not reserve."); }
    finally { setReserving(false); }
  }
  const schedules=project.agreements.filter(a=>a.collectorTerms?.mode==="ADVISORY");
  return <>
    {notice && <p role="status" className={s.note}>{notice}</p>}
    <div className={s.grid}>
      <aside>
        <div className={s.split}>
          {tiers.map((pool,i)=><div className={s.metric} key={i}>
            <small>{i===0?"GTD":"FCFS"} available</small>
            <strong>{pool?available[i]:"—"}</strong>{pool && <> / {pool.total}
              <div className={s.meter} aria-hidden="true"><div style={{width:(pool.total?available[i]*100/pool.total:0)+"%"}}/></div>
              <small>{pool.reserved} reserved · {pool.distributed} issued</small>
            </>}
          </div>)}
        </div>
        {!enabled?<p className={s.note}>{project.sealedAllowlist?"This project has a sealed allowlist.":project.mintTarget?"Scheduled previews require a project without a mint target.":"Scheduled previews are off on this server."} Existing records are read-only here.</p>:
          tiers.every(Boolean)&&available.some(n=>n>0)?
          <Schedule now={now} path={path} available={available} done={()=>{setNotice("Proposal sent. The community can review it in their inbox.");refresh();}}/>:
          <p className={s.note}>Set up available spots in your <Link href="/collabs/workspace">workspace</Link> first.</p>}
        <small>GTD means guaranteed. FCFS means first come, first served. A preview reservation holds project budget until the founder releases it in the workspace.</small>
      </aside>
      <section className={s.section}>
        <div className="flex flex-wrap justify-between gap-3"><h2>Scheduled previews</h2>
          <button className={s.text} disabled={reserving} onClick={()=>{setNotice("");refresh();}}>Refresh records</button></div>
        {!schedules.length && <p>No scheduled previews in the latest 100 agreements. Legacy campaigns stay in the <Link href="/collabs/workspace">workspace</Link>.</p>}
        {schedules.map(a=>{
          const terms=a.collectorTerms!;
          const c=a.campaign;
          const policy=c?.collectorEligibilityPolicy;
          const locked=Boolean(policy?.lockedAt && policy.policyHash===terms.policyHash);
          const started=now>=Date.parse(terms.opensAt);
          const stage=a.state==="CANCELLED"?"Cancelled":c?
            (now>=Date.parse(c.closesAt)?"Review closed":started?"Review window":"Scheduled"):
            started?"Opening missed":a.acceptance?"Accepted":"Awaiting community";
          return <article key={a.id} className={s.section}>
            <span className={s.tag}>{stage}</span><h3>{a.communityName}</h3>
            <p>{a.gtd} GTD · {a.fcfs} FCFS {c && <> · {c._count.entries} registered</>}</p>
            <dl className="mt-4">
              <div className={s.row}><dt>Opens</dt><dd>{date(terms.opensAt)}</dd></div>
              <div className={s.row}><dt>Review deadline</dt><dd>{date(c?.closesAt??new Date(Date.parse(terms.opensAt)+72*3600000).toISOString())}</dd></div>
              <div className={s.row}><dt>Humanity proof</dt><dd>{terms.config.policy.requireHumanityProof?"Requested":"Optional"}</dd></div>
              <div className={s.row}><dt>Community acceptance</dt><dd>{a.acceptance?date(a.acceptance.acceptedAt):"Pending"}</dd></div>
              <div className={s.row}><dt>Policy</dt><dd>{locked?"Locked":c?"Lock unconfirmed":"Proposed"}</dd></div>
            </dl>
            <details><summary>Commitments</summary>
              {c && <><small>Campaign ID</small><code>{c.id}</code></>}
              <small>Policy hash</small><code>{terms.policyHash}</code>
              {a.acceptance && <><small>Accepted terms hash</small><code>{a.acceptance.termsHash}</code></>}
            </details>
            {c && <Link href={"/collabs/proofs/"+c.id}>Inspect receipt ↗</Link>}
            {enabled && a.state==="PROPOSED" && a.acceptance && !started &&
              <button className={s.action} disabled={reserving} onClick={()=>void reserve(a)}>Reserve preview and lock policy</button>}
          </article>;
        })}
        {project.agreements.length===100 && <small>Showing matches from the latest 100 agreements.</small>}
      </section>
    </div>
  </>;
}

export default function FounderEligibility() {
  const memberships=useData<Membership[]>("/workspaces");
  const [selected,select]=useState("");
  const projects=memberships.value?.filter(m=>m.role==="FOUNDER")??[];
  const active=projects.find(m=>m.projectId===selected)??projects[0];
  return <Shell founder>
    {!memberships.value?<Notice error={memberships.error} retry={memberships.refresh}/>:!active?
      <section className={s.section}><h2>No founder projects</h2><p>Only a verified founder can propose a scheduled preview. Check your roles in the <Link href="/collabs/workspace">workspace</Link>.</p></section>:
      <>
        <label className="max-w-sm">Founder project
          <select value={active.projectId} onChange={e=>select(e.target.value)}>
            {projects.map(p=><option key={p.projectId} value={p.projectId}>{p.workspace.project.name}</option>)}
          </select>
        </label>
        <Project key={active.projectId} id={active.projectId}/>
      </>}
  </Shell>;
}
