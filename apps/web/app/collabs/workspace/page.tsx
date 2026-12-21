"use client";
import DiscordSitePosts from "@/components/DiscordSitePosts";
import { useClock } from "@/lib/client-state";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
import { getToken } from "@/lib/auth";
import { useTheme } from "@/contexts/ThemeContext";

type Role = "FOUNDER" | "CM" | "AUDITOR";
type Workspace = { projectId: string; role: Role; workspace: { project: { name: string } } };
type Pool = { tier: "GTD" | "FCFS"; total: number; reserved: number; distributed: number };
type Community = { id: string; name: string; officialUrl: string };
type Agreement = { id: string; collectorTerms?:{opensAt:string;policyHash:string}|null; mintChain?:string|null; mintAddress?:string|null; campaign?: { id: string; opensAt: string; closesAt: string; status: string; _count: { entries: number } } | null; communityId: string | null; communityName: string; acceptance: { acceptedAt: string; termsHash: string } | null; community: { revokedAt: string | null } | null; gtd: number; fcfs: number; state: "PROPOSED" | "RESERVED" | "CANCELLED" | "SETTLED"; events: { id: string; tier: string; action: string; count: number; createdAt: string }[] };
type Snapshot = { role: Role; sitePosts?: boolean; collectorPreviewEnabled?:boolean; sealedAllowlist?:{commitment:string;merkleRoot:string|null;entryCount:number;sealedAt:string}|null; offer?:{id:string;gtd:number;fcfs:number;maxAutoCampaigns:number}|null; stateCounts?:{state:string;_count:{_all:number}}[]; mintTarget?:{chain:string;address:string;reviewedAt:string}|null; pools: Pool[]; agreements: Agreement[]; members: { userId: string; role: Role; user?: { username: string | null; displayName: string | null } | null }[] };
const field = "w-full rounded-lg border border-current/20 bg-transparent px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-violet-500";
const button = "rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50";
const outline = "rounded-lg border border-current/20 px-3 py-2 text-sm font-semibold hover:border-violet-500 disabled:opacity-50";
const count = (form: FormData, key: string) => Number(form.get(key));

async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch(API_BASE_URL + "/collabs" + path, { ...options, headers, credentials: "include", cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !json.success) {
    if (response.status === 401) throw new Error("Sign in to open your collaboration workspace.");
    if (json.code === "COLLAB_NOT_AVAILABLE") throw new Error("Collaboration planning is not enabled on this environment.");
    throw new Error(json.code ?? json.message ?? "Request failed");
  }
  return json.data as T;
}

export default function CollabWorkspacePage() {
  const { theme } = useTheme();
  const light = theme === "light";
  const panel = light ? "ui-editorial-panel" : "ui-editorial-panel";
  const muted = light ? "text-slate-600" : "text-zinc-400";
  const [communities, setCommunities] = useState<Community[]>([]);
  const [communityQuery, setCommunityQuery] = useState("");
  const [communityError, setCommunityError] = useState("");
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const now = useClock();
  const [projectId, setProjectId] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const retry = useRef<{ fingerprint: string; requestId: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    api<Workspace[]>("/workspaces", { signal: controller.signal }).then(rows => {
      if (controller.signal.aborted) return;
      setWorkspaces(rows);
      const wanted = new URLSearchParams(window.location.search).get("projectId");
      setProjectId(rows.some(r => r.projectId === wanted) ? wanted! : (rows[0]?.projectId ?? "")); setDetailLoading(Boolean(rows.length));
    }).catch(e => { if (!controller.signal.aborted) setError(String(e.message)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    api<Snapshot>("/workspaces/" + projectId, { signal: controller.signal }).then(data => { if (!controller.signal.aborted) setSnapshot(data); }).catch(e => { if (!controller.signal.aborted) setError(String(e.message)); }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [projectId]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => { api<Community[]>("/communities?q=" + encodeURIComponent(communityQuery), { signal: controller.signal }).then(rows => { if (!controller.signal.aborted) setCommunities(rows); }).catch(e => { if (!controller.signal.aborted) setCommunityError(String(e.message)); }); }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [communityQuery]);
  const mutate = async (suffix: string, method: string, body?: object) => {
    setBusy(true); setError(""); setMessage("");
    try {
      await api("/workspaces/" + projectId + suffix, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setMessage("Change recorded.");
      try { setSnapshot(await api<Snapshot>("/workspaces/" + projectId)); }
      catch { setSnapshot(null); setError("Change recorded, but the workspace could not refresh. Reload the page."); }
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : "Request failed"); return false; }
    finally { setBusy(false); }
  };
  async function checkMintRoot(){
    setBusy(true);setError("");setMessage("");
    try{
      const r=await api<{rootMatches:boolean;blockNumber:string}>("/workspaces/"+projectId+"/mint-root");
      setMessage((r.rootMatches?"Sealed root matches contract getter":"WARNING: Contract getter does not match sealed root")+" at finalized block "+r.blockNumber+". This does not prove mint-path enforcement.");
    }catch(e){setError(e instanceof Error?e.message:"Root observation unavailable");}finally{setBusy(false);}
  }
  async function downloadAllowlist(){
    setBusy(true);setError("");
    try{const list=await api<object>("/workspaces/"+projectId+"/allowlist");const url=URL.createObjectURL(new Blob([JSON.stringify(list,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="raven-current-allowlist-"+projectId+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    catch(e){setError(e instanceof Error?e.message:"Allowlist unavailable");}finally{setBusy(false);}
  }
  const budget = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    if (window.confirm("Lock the initial GTD and FCFS budgets? Budget amendments are not available in this preview.")) void mutate("/budget", "POST", { gtd: count(f, "gtd"), fcfs: count(f, "fcfs") });
  };
  const proposal = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const data = { communityId: String(f.get("communityId")), gtd: count(f, "gtd"), fcfs: count(f, "fcfs") };
    const fingerprint = JSON.stringify([projectId, data]);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, requestId: crypto.randomUUID() };
    if (await mutate("/proposals", "POST", { ...data, requestId: retry.current.requestId })) { retry.current = null; form.reset(); }
  };
  const member = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    if (await mutate("/members", "POST", { userId: String(f.get("userId")).trim(), role: String(f.get("role")) })) form.reset();
  };
  const quantities = <div className="grid grid-cols-2 gap-3"><label className="text-sm">GTD spots<input className={field} type="number" name="gtd" min="0" max="1000000" step="1" defaultValue="0" required/></label><label className="text-sm">FCFS spots<input className={field} type="number" name="fcfs" min="0" max="1000000" step="1" defaultValue="0" required/></label></div>;
  const founder = snapshot?.role === "FOUNDER";
  return (
    <div className={`min-h-screen ${light ? "bg-[#f6f7fb] text-slate-900" : "bg-[#09090d] text-zinc-100"}`}>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Link href="/collabs" className={`text-sm ${muted}`}>← Raven Collabs</Link>
        <p className="mt-6 text-xs font-semibold uppercase tracking-widest ui-editorial-eyebrow">Collaborations · Preview</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-5xl">Collaboration workspace</h1>
        <p className={`mt-3 max-w-3xl text-sm leading-6 ${muted}`}>Plan allocations and manage project-specific permissions. New reservations automatically open a whitelist registration campaign after verified partner acceptance. Internal awards require documented draw results and separately enabled settlement; no on-chain mint rights are issued.</p>
        {error && <p role="alert" className="mt-5 ui-preview-notice border p-4 text-sm">{error} <Link className="underline" href="/login">Sign in</Link></p>}
        {message && <p role="status" className="mt-5 rounded-xl border border-emerald-500/30 p-4 text-sm">{message}</p>}
        {loading ? <p className="mt-8">Loading workspaces…</p> : workspaces.length === 0 ? <p className={`mt-8 rounded-none border p-6 ${panel}`}>No accessible workspaces. A Raven administrator must verify the project founder, or a verified founder must grant you a project role.</p> : <label className="mt-6 block max-w-lg text-sm">Project<select className={field} disabled={busy} value={projectId} onChange={e => { setSnapshot(null); setDetailLoading(true); setError(""); setMessage(""); setProjectId(e.target.value); }}>{workspaces.map(w => <option key={w.projectId} value={w.projectId} className="bg-zinc-900 text-white">{w.workspace.project.name} · {w.role}</option>)}</select></label>}
        {detailLoading && <p className="mt-6">Loading project…</p>}
        {founder && <Link className="mt-5 inline-block underline underline-offset-4" href="/collabs/eligibility/founder">Collector eligibility and schedules →</Link>}
        {snapshot && <>
          {snapshot.sitePosts && snapshot.role !== "AUDITOR" && <DiscordSitePosts projectId={projectId} key={projectId + snapshot.agreements.map(a => a.campaign?.id + ":" + a.state).join(",")} />}
          <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">{["PROPOSED","RESERVED","SETTLED","CANCELLED"].map(state=><div key={state} className={`rounded-none border p-4 ${panel}`}><p className={`text-xs ${muted}`}>{state.toLowerCase()} collaborations</p><p className="mt-2 text-2xl font-semibold">{snapshot.stateCounts?.find(x=>x.state===state)?._count._all??0}</p></div>)}</div>
          <section className={`mt-8 rounded-none border p-5 ${panel}`}><h2 className="text-xl font-semibold">Reviewed mint target</h2>{snapshot.mintTarget?<><p className="mt-2 text-sm">{snapshot.mintTarget.chain}</p><p className="mt-2 break-all font-mono text-xs">{snapshot.mintTarget.address}</p><p className={`mt-2 text-xs ${muted}`}>Locked for new proposals; manual review only, not verified mint authority.</p></>:<p className={`mt-2 text-sm ${muted}`}>No mint target locked. New campaigns are Solana identity previews only. Request an independent admin review before creating mint-bound proposals.</p>}</section>
          {founder&&<section className={`mt-8 rounded-none border p-5 ${panel}`}><h2 className="text-xl font-semibold">Direct marketplace</h2><p className={`mt-2 text-sm ${muted}`}>Publish a fixed offer per verified community. Applications require exact partner acceptance. Choose manual approval or a fixed, founder-authorized automatic campaign cap (staging only).</p>{snapshot.offer?<div className="mt-4 flex flex-wrap items-center gap-3"><p className="text-sm">{snapshot.offer.gtd} GTD · {snapshot.offer.fcfs} FCFS per community · {snapshot.offer.maxAutoCampaigns>0?"Capped automation: "+snapshot.offer.maxAutoCampaigns:"Manual approval"}</p><button className={outline} disabled={busy} onClick={()=>{if(window.confirm("Close new applications? Existing proposals remain."))void mutate("/offers/"+snapshot.offer!.id+"/close","POST",{});}}>Close offer</button></div>:<form className="mt-4 space-y-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const cap=count(f,"maxAutoCampaigns");if(cap>0&&!window.confirm("Authorize up to "+cap+" campaigns, including cancelled campaigns, within your existing budget?"))return;void mutate("/offers","POST",{gtd:count(f,"gtd"),fcfs:count(f,"fcfs"),maxAutoCampaigns:cap});}}>{quantities}<label className="block text-sm">Maximum automated campaigns (0 = manual)<input name="maxAutoCampaigns" type="number" min="0" max="100" step="1" defaultValue="0" required className={field}/></label><button className={button} disabled={busy||!snapshot.mintTarget||!!snapshot.sealedAllowlist}>Publish offer</button></form>}<div className="mt-4 flex flex-wrap gap-4"><Link href="/collabs/marketplace" className="text-sm text-violet-500 underline">Browse marketplace</Link><Link href="/collabs/intelligence" className="text-sm text-violet-500 underline">Find verified communities</Link></div></section>}
          {founder&&snapshot.mintTarget&&<section className={`mt-5 rounded-none border p-5 ${panel}`}><h2 className="text-xl font-semibold">Canonical allowlist</h2><p className={`mt-2 text-sm ${muted}`}>Download the current list or permanently seal it after all collaborations are resolved. Neither action submits on-chain mint rights. Treat wallet addresses as confidential.</p><button disabled={busy} onClick={()=>void downloadAllowlist()} className={`mt-4 ${outline}`}>Download {snapshot.sealedAllowlist?"sealed manifest":"current JSON"}</button>{snapshot.sealedAllowlist?<div className="mt-4 space-y-2 text-xs"><p className="font-semibold text-emerald-500">Sealed · {snapshot.sealedAllowlist.entryCount} internal awards</p><p className="break-all font-mono">{snapshot.sealedAllowlist.commitment}</p>{snapshot.sealedAllowlist.merkleRoot&&<><p className="break-all font-mono">EVM root: {snapshot.sealedAllowlist.merkleRoot}</p><button disabled={busy} onClick={()=>void checkMintRoot()} className={outline}>Check contract root (read-only)</button></>}</div>:<button disabled={busy} className={`ml-2 mt-4 ${button}`} onClick={()=>{if(window.confirm("Permanently seal all current awards? All offers must be closed and all collaborations resolved. No new campaigns can be created afterward."))void mutate("/allowlist/seal","POST",{});}}>Seal final allowlist</button>}</section>}
          <section className="mt-8" aria-labelledby="balances"><h2 id="balances" className="text-xl font-semibold">Allocation budgets</h2><div className="mt-4 grid gap-3 sm:grid-cols-2">{snapshot.pools.map(pool => <article key={pool.tier} className={`rounded-none border p-5 ${panel}`}><p className="text-sm font-semibold text-violet-500">{pool.tier}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{pool.total - pool.reserved - pool.distributed} <span className={`text-sm font-normal ${muted}`}>available</span></p><p className={`mt-3 text-sm ${muted}`}>Total {pool.total} · Reserved {pool.reserved} · Distributed {pool.distributed}</p><div className="mt-4 h-2 overflow-hidden rounded-full bg-zinc-500/20"><div className="h-full rounded-full bg-violet-500" style={{ width: (pool.total ? (pool.reserved + pool.distributed) / pool.total * 100 : 0) + "%" }}/></div></article>)}</div>
          {!snapshot.pools.length && (founder ? <form onSubmit={budget} className={`mt-3 space-y-4 rounded-none border p-5 ${panel}`}><p className="font-semibold">Initialize budgets (one time)</p>{quantities}<button className={button} disabled={busy}>Lock budgets</button></form> : <p className={muted}>Founder has not initialized the budget.</p>)}</section>
          <section className="mt-8" aria-labelledby="proposals"><h2 id="proposals" className="text-xl font-semibold">Collaboration proposals</h2>
            {snapshot.role !== "AUDITOR" && <form onSubmit={proposal} className={`mt-4 grid gap-4 rounded-none border p-5 ${panel}`}><p className="font-semibold">New proposal · verified community</p><label className="text-sm">Search verified communities<input value={communityQuery} onChange={e => { setCommunities([]); setCommunityError(""); setCommunityQuery(e.target.value); }} className={field}/></label><label className="text-sm">Community<select name="communityId" required className={field} defaultValue=""><option value="" className="bg-zinc-900 text-white">Select a verified community</option>{communities.map(c => <option key={c.id} value={c.id} className="bg-zinc-900 text-white">{c.name} · {c.officialUrl}</option>)}</select></label>{communityError && <p role="alert" className="text-sm">{communityError}</p>}{quantities}<button className={button} disabled={busy}>Submit proposal</button></form>}
            <div className="mt-4 space-y-3">{snapshot.agreements.length === 0 && <p className={muted}>No proposals yet.</p>}{snapshot.agreements.map(a => <article key={a.id} className={`rounded-none border p-5 ${panel}`}><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold">{a.communityName}</p><p className={`mt-1 text-sm ${muted}`}>{a.gtd} GTD · {a.fcfs} FCFS</p><p className={`mt-2 break-all text-xs ${muted}`}>{a.collectorTerms?"Advisory preview · Opens "+new Date(a.collectorTerms.opensAt).toLocaleString()+" · Policy "+a.collectorTerms.policyHash:a.mintChain? a.mintChain+" · "+a.mintAddress:"Unbound preview"}</p></div><span className="text-xs font-semibold">{a.state}</span><p className="w-full text-xs text-violet-500">{!a.communityId ? "Legacy unverified proposal · cancel and recreate" : a.community?.revokedAt ? "Community verification revoked" : a.acceptance ? "Partner accepted exact terms" : "Awaiting independent partner acceptance"}</p></div>{founder && a.state !== "CANCELLED" && a.state !== "SETTLED" && <div className="mt-4 flex flex-wrap gap-2">{a.state === "PROPOSED" && a.acceptance && a.community && !a.community.revokedAt && <button className={button} disabled={busy||Boolean(a.collectorTerms && (!snapshot.collectorPreviewEnabled||Date.parse(a.collectorTerms.opensAt)<=now))} onClick={() => {
                if (!a.collectorTerms || window.confirm("Lock this advisory policy and hold the preview budget until released?")) void mutate("/proposals/" + a.id + "/decision", "POST", { decision: "RESERVE" });
              }}>{a.collectorTerms?"Reserve preview":"Reserve budget"}</button>}<button className={outline} disabled={busy||Boolean(a.mintChain&&a.campaign&&new Date(a.campaign.closesAt).getTime()<=now)} onClick={() => { if(window.confirm("Cancel this proposal and release any reservation?")) void mutate("/proposals/" + a.id + "/decision", "POST", { decision: "CANCEL" }); }}>Cancel</button></div>}{a.campaign && <p className="mt-4 text-sm"><Link href={"/collabs/campaigns/" + a.campaign.id} className="text-violet-500 underline">Whitelist campaign</Link> · {a.campaign._count.entries} registrations · {a.campaign.status === "SETTLED" ? "Settled" : a.campaign.status === "CANCELLED" ? "Cancelled" : "Closes " + new Date(a.campaign.closesAt).toLocaleString()}</p>}{a.events.length > 0 && <details className={`mt-4 text-sm ${muted}`}><summary>Allocation history</summary>{a.events.map(event => <p key={event.id} className="mt-2">{event.action} · {event.count} {event.tier} · {new Date(event.createdAt).toLocaleString()}</p>)}</details>}</article>)}</div>
          </section>
          {founder && <section className="mt-8" aria-labelledby="members"><h2 id="members" className="text-xl font-semibold">Project access</h2><form onSubmit={member} className={`mt-4 grid gap-3 rounded-none border p-5 ${panel}`}><label className="text-sm">Existing Raven user ID<input required name="userId" className={field} placeholder="Account UUID"/></label><label className="text-sm">Role<select name="role" className={field}><option className="bg-zinc-900 text-white" value="CM">Collaboration manager</option><option className="bg-zinc-900 text-white" value="AUDITOR">Auditor</option></select></label><button disabled={busy} className={button}>Grant access</button></form><div className="mt-3 space-y-2">{snapshot.members.map(m => <div key={m.user?.displayName || m.user?.username || m.userId} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 ${panel}`}><span className="break-all text-xs">{m.user?.displayName || m.user?.username || m.userId} · {m.role}</span>{m.role !== "FOUNDER" && <button className={outline} disabled={busy} onClick={() => { if(window.confirm("Revoke this user's access?")) void mutate("/members/" + m.userId, "DELETE"); }}>Revoke</button>}</div>)}</div></section>}
        </>}
      </div>
    </div>
  );
}
