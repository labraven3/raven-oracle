"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import AdminLayout from "@/components/AdminLayout";
import { API_BASE_URL } from "@/lib/api-config";

export default function AdminCollabsPage() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const field = "mt-2 block w-full rounded-lg border border-white/15 bg-[#0c0c12] px-3 py-3 text-sm text-white";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (!window.confirm("Provision this verified founder? Founder transfer is not supported yet.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const token = localStorage.getItem("raven_admin_token");
      const headers = new Headers({ "Content-Type": "application/json" });
      if (token) headers.set("Authorization", "Bearer " + token);
      const response = await fetch(API_BASE_URL + "/admin/collabs/workspaces/" + encodeURIComponent(String(values.get("projectId")).trim()) + "/provision", { method: "POST", headers, credentials: "include", body: JSON.stringify({ founderId: String(values.get("founderId")).trim(), verificationNote: String(values.get("verificationNote")).trim() }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.code ?? data.message ?? "Provisioning failed");
      setMessage("Verified founder workspace provisioned."); form.reset();
    } catch(e) { setError(e instanceof Error ? e.message : "Provisioning failed"); }
    finally { setBusy(false); }
  }
  async function bindMint(event:FormEvent<HTMLFormElement>){
    event.preventDefault();const form=event.currentTarget;const values=new FormData(form);
    if(!window.confirm("Lock this mint target permanently for new proposals? Confirm independent evidence of the official project and mint contract first."))return;
    setBusy(true);setError("");setMessage("");
    try{
      const headers=new Headers({"Content-Type":"application/json"});
      const token=localStorage.getItem("raven_admin_token");if(token)headers.set("Authorization","Bearer "+token);
      const read=(key:string)=>String(values.get(key)??"").trim();
      const response=await fetch(API_BASE_URL+"/admin/collabs/workspaces/"+encodeURIComponent(read("projectId"))+"/mint-target",{method:"POST",headers,credentials:"include",body:JSON.stringify({chain:read("chain"),address:read("address"),verificationNote:read("verificationNote")})});
      const data=await response.json().catch(()=>({}));if(!response.ok||!data.success)throw new Error(data.code??data.message??"Mint target review failed");
      setMessage("Mint target locked for new proposals.");form.reset();
    }catch(e){setError(e instanceof Error?e.message:"Mint target review failed");}finally{setBusy(false);}
  }
  return <AdminLayout><div className="mx-auto max-w-3xl"><p className="text-xs font-semibold uppercase tracking-widest text-violet-300">Raven Guard · staging</p><h1 className="mt-3 text-4xl font-semibold tracking-tight">Verify a founder</h1><p className="mt-4 text-sm leading-6 text-zinc-400">Full administrators only. Independently verify project ownership using official project channels before provisioning. Catalog submission alone is not proof of authority. Do not record passwords, private keys or personal documents in the verification note.</p>{error && <p role="alert" className="mt-5 text-sm text-red-300">{error}</p>}{message && <p role="status" className="mt-5 text-sm text-emerald-300">{message}</p>}<form onSubmit={submit} className="mt-6 space-y-5 rounded-2xl border border-white/10 bg-[#111118] p-6"><label className="block text-sm">Approved NFT project ID<input required name="projectId" className={field}/></label><label className="block text-sm">Verified founder Raven user ID<input required name="founderId" className={field}/></label><label className="block text-sm">Verification evidence summary<textarea required name="verificationNote" minLength={20} maxLength={1000} rows={4} className={field}/></label><button disabled={busy} className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Provisioning…" : "Provision verified workspace"}</button></form><form onSubmit={bindMint} className="mt-6 space-y-5 rounded-2xl border border-white/10 bg-[#111118] p-6"><h2 className="text-xl font-semibold">Review and lock mint target</h2><p className="text-sm text-zinc-400">An administrator distinct from the founder must review official evidence. This is manual review, not on-chain verification. Existing agreements are not changed. There is no amendment flow yet.</p><label className="block text-sm">Approved project ID<input name="projectId" required className={field}/></label><label className="block text-sm">Mint chain<input name="chain" required placeholder="eip155:84532 or solana:devnet" pattern="(eip155:[1-9][0-9]{0,14}|solana:(mainnet|devnet))" className={field}/></label><label className="block text-sm">Mint contract or collection public address<input name="address" required minLength={32} maxLength={44} className={field}/></label><label className="block text-sm">Independent review evidence (no secrets)<textarea name="verificationNote" required minLength={20} maxLength={1000} rows={4} className={field}/></label><button disabled={busy} className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">Lock reviewed target</button></form></div></AdminLayout>;
}
