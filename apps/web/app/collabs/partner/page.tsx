"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
import { getToken } from "@/lib/auth";
import { useTheme } from "@/contexts/ThemeContext";

type Agreement = { collectorTerms?: {opensAt:string; policyHash:string; config:{policy:{requireHumanityProof:boolean}}}|null; id: string; projectId: string; communityName: string; communityUrl: string; campaignPolicy?: string | null; mintChain?:string|null; mintAddress?:string|null; gtd: number; fcfs: number; state: "PROPOSED" | "RESERVED" | "CANCELLED" | "SETTLED"; termsHash: string; acceptance: { acceptedAt: string } | null; workspace: { project: { name: string } } };
async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.body) headers.set("Content-Type", "application/json");
  const res = await fetch(API_BASE_URL + "/collabs/partner" + path, { ...options, headers, credentials: "include", cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(res.status === 401 ? "Please sign in." : data.code ?? data.message ?? "Request failed");
  return data.data as T;
}
export default function PartnerInboxPage() {
  const { theme } = useTheme();
  const light = theme === "light";
  const panel = light ? "ui-editorial-panel" : "ui-editorial-panel";
  const muted = light ? "text-slate-600" : "text-zinc-400";
  const [rows, setRows] = useState<Agreement[]>([]);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    request<Agreement[]>("/inbox",{signal:abort.signal}).then(data => { if(!abort.signal.aborted)setRows(data); }).catch(e => {if(!abort.signal.aborted)setError(e.message);}).finally(() => {if(!abort.signal.aborted)setLoading(false);});
    return () => abort.abort();
  },[]);
  async function accept(a: Agreement) {
    const notice=a.collectorTerms ? "Advisory preview only. Opens "+new Date(a.collectorTerms.opensAt).toLocaleString()+". No mint rights. " : "";
    if(!window.confirm(notice+"Accept exactly " + a.gtd + " GTD and " + a.fcfs + " FCFS from " + a.workspace.project.name + "?"))return;
    setBusy(true);setError("");setMessage("");
    try {
      await request("/" + a.projectId + "/" + a.id + "/accept",{method:"POST",body:JSON.stringify({termsHash:a.termsHash})});
      setMessage("Terms accepted. The founder must now reserve the budget.");
      try {setRows(await request<Agreement[]>("/inbox"));}catch {setRows([]);setError("Acceptance recorded, but the inbox could not refresh. Reload this page.");}
    }catch(e){setError(e instanceof Error?e.message:"Acceptance failed");}finally{setBusy(false);}
  }
  return <div className={`min-h-screen ${light?"bg-[#f6f7fb] text-slate-900":"bg-[#09090d] text-zinc-100"}`}><div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
    <Link href="/collabs" className={`text-sm ${muted}`}>← Raven Collabs</Link>
    <p className="mt-6 text-xs font-semibold uppercase tracking-widest ui-editorial-eyebrow">Collaborations · Preview</p>
    <h1 className="mt-3 text-4xl font-semibold tracking-tight">Community inbox</h1>
    <p className={`mt-4 max-w-2xl text-sm leading-6 ${muted}`}>Review the exact allocations offered to your verified community. Acceptance cannot create wallets or grant mint rights.</p>
    {error&&<p role="alert" className="mt-4 ui-preview-notice border p-4 text-sm">{error} <Link href="/login" className="underline">Sign in</Link></p>}
    {message&&<p role="status" className="mt-4 rounded-xl border border-emerald-500/30 p-4 text-sm">{message}</p>}
    <div className="mt-7 space-y-4">{loading?<p>Loading inbox…</p>:rows.length===0?<p className={`rounded-none border p-6 ${panel}`}>No accessible proposals.</p>:rows.map(a=><article key={a.id} className={`rounded-none border p-6 ${panel}`}>
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{a.workspace.project.name}</h2><p className={`mt-1 text-sm ${muted}`}>For {a.communityName}</p></div><span className="text-xs font-semibold">{a.state}</span></div>
      <div className="mt-5 grid grid-cols-2 gap-3"><div className="rounded-xl border border-current/10 p-4"><p className={`text-xs ${muted}`}>GTD</p><p className="mt-2 text-3xl font-semibold">{a.gtd}</p></div><div className="rounded-xl border border-current/10 p-4"><p className={`text-xs ${muted}`}>FCFS</p><p className="mt-2 text-3xl font-semibold">{a.fcfs}</p></div></div>
      <p className={`mt-4 text-sm ${muted}`}>{a.collectorTerms ? <>
        <strong>Advisory preview only</strong><br/>
        Registration opens {new Date(a.collectorTerms.opensAt).toLocaleString()} for 72 hours. Discord membership must predate opening by 7 days. Project team and representative are excluded.
        <br/>Humanity proof {a.collectorTerms.config.policy.requireHumanityProof ? "requested" : "optional"}. No provider is active. Reviews cannot change allocations or grant mint rights.
        <span className="mt-2 block break-all font-mono text-xs">Policy hash {a.collectorTerms.policyHash}</span>
      </> : a.campaignPolicy === "raven-protected-v1" ? "Registration: 72 hours after reservation. Discord membership must predate opening by 7 days; project team and representative are excluded. Message-signature identity preview is available; draws and internal awards require independently verified evidence and staging enablement." : "Legacy proposal: no whitelist campaign; ask the founder to recreate it."}</p><p className={`mt-4 break-all text-sm ${muted}`}>{a.mintChain?"Manually reviewed mint target: "+a.mintChain+" · "+a.mintAddress:"Unbound identity preview. No mint target is part of these terms."}</p><details className={`mt-4 text-xs ${muted}`}><summary>Exact terms commitment</summary><p className="mt-2 break-all font-mono">{a.termsHash}</p></details>
      {a.acceptance?<p className="mt-4 text-sm text-violet-500">Accepted {new Date(a.acceptance.acceptedAt).toLocaleString()}</p>:a.state==="PROPOSED"?<button disabled={busy} onClick={()=>void accept(a)} className="mt-5 rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">Accept exact terms</button>:null}
    </article>)}</div>
  </div></div>;
}
