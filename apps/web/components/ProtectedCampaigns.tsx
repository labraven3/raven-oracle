"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
import { getToken } from "@/lib/auth";
import { useTheme } from "@/contexts/ThemeContext";

type Campaign = { id: string; opensAt: string; closesAt: string; status: "OPEN" | "CANCELLED"; policyVersion: string; termsHash: string; agreement: { gtd: number; fcfs: number; communityName: string; workspace: { project: { name: string } } }; _count: { entries: number }; entered?: boolean };
async function api<T>(suffix: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch(API_BASE_URL + "/collabs/campaigns" + suffix, { ...options, headers, credentials: "include", cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(response.status === 401 ? "Sign in to view protected campaigns." : data.code === "COLLAB_NOT_AVAILABLE" ? "Protected campaign registration is not enabled in this environment." : data.code ?? data.message ?? "Request failed");
  return data.data as T;
}
export default function ProtectedCampaigns({ id }: { id?: string }) {
  const { theme } = useTheme();
  const light = theme === "light";
  const panel = light ? "border-slate-200 bg-white" : "border-white/10 bg-[#111118]";
  const muted = light ? "text-slate-600" : "text-zinc-400";
  const [rows,setRows] = useState<Campaign[]>([]);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setRows([]); setError(""); setMessage("");
    const load = id ? api<Campaign>("/" + id,{signal:controller.signal}).then(row=>[row]) : api<Campaign[]>("",{signal:controller.signal});
    load.then(result=>{if(!controller.signal.aborted)setRows(result);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[id]);
  async function register(campaign: Campaign) {
    setBusy(true);setError("");setMessage("");
    try {
      await api("/"+campaign.id+"/register",{method:"POST",body:"{}"});
      setMessage("Discord membership verified and registration recorded. This is not a whitelist award.");
      try{setRows([await api<Campaign>("/"+campaign.id)]);}catch{setRows(old=>old.map(row=>row.id===campaign.id?{...row,entered:true}:row));setError("Registration recorded, but the latest count could not be refreshed.");}
    }catch(e){setError(e instanceof Error?e.message:"Registration failed");}finally{setBusy(false);}
  }
  return <div className={`min-h-screen ${light?"bg-[#f6f7fb] text-slate-900":"bg-[#09090d] text-zinc-100"}`}><div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
    <Link href={id?"/collabs/campaigns":"/collabs"} className={`text-sm ${muted}`}>← {id?"All protected campaigns":"Raven Collabs"}</Link>
    <p className="mt-6 text-xs font-semibold uppercase tracking-widest text-violet-500">Raven Guard · Registration preview</p>
    <h1 className="mt-3 text-4xl font-semibold tracking-tight">{id?"Protected campaign":"Protected campaigns"}</h1>
    <p className={`mt-4 max-w-3xl text-sm leading-6 ${muted}`}>Founder-reserved and independently accepted community allocations. Register your interest using a linked Discord account. Wallet verification, final eligibility, random draws and mint grants are not available in this preview.</p>
    {error&&<p role="alert" className="mt-5 rounded-xl border border-amber-500/30 p-4 text-sm">{error} <Link href="/login" className="underline">Sign in</Link></p>}
    {message&&<p role="status" className="mt-5 rounded-xl border border-emerald-500/30 p-4 text-sm">{message}</p>}
    <div className={`mt-7 grid gap-4 ${id?"":"sm:grid-cols-2"}`}>{loading?<p>Loading campaigns…</p>:rows.length===0?<p className={`rounded-2xl border p-6 ${panel}`}>No available campaigns.</p>:rows.map(c=>{
      const open=c.status==="OPEN"&&Date.now()>=new Date(c.opensAt).getTime()&&Date.now()<new Date(c.closesAt).getTime();
      return <article key={c.id} className={`rounded-2xl border p-6 ${panel}`}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{c.agreement.workspace.project.name}</h2><p className={`mt-1 text-sm ${muted}`}>{c.agreement.communityName}</p></div><span className="text-xs font-semibold text-violet-500">{open?"Registration open":"Registration closed"}</span></div>
      <div className="mt-5 grid grid-cols-2 gap-3">{[{name:"GTD",value:c.agreement.gtd},{name:"FCFS",value:c.agreement.fcfs}].map(t=><div key={t.name} className="rounded-xl border border-current/10 p-4"><p className={`text-xs ${muted}`}>{t.name} reserved</p><p className="mt-2 text-3xl font-semibold">{t.value}</p></div>)}</div>
      <p className={`mt-4 text-sm ${muted}`}>{c._count.entries} registrations · Closes {new Date(c.closesAt).toLocaleString()}</p>
      {id?<><div className={`mt-4 rounded-xl border border-current/10 p-4 text-sm leading-6 ${muted}`}><p>Requirements: link one Discord account; belong to the verified community at least 7 days before campaign opening; no project team, proposer or community representative entries.</p><Link href="/account" className="underline">Manage linked accounts</Link></div><details className={`mt-4 text-xs ${muted}`}><summary>Accepted terms commitment</summary><p className="mt-2 break-all font-mono">{c.termsHash}</p></details>{c.entered?<p className="mt-5 text-sm font-semibold text-violet-500">Registration recorded</p>:<button disabled={busy||!open} onClick={()=>void register(c)} className="mt-5 rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Verifying…":"Verify Discord and register"}</button>}</>:<Link href={"/collabs/campaigns/"+c.id} className="mt-5 inline-flex rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white">View campaign →</Link>}
      </article>;
    })}</div>
  </div></div>;
}
