"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import AdminLayout from "@/components/AdminLayout";
import { API_BASE_URL } from "@/lib/api-config";
const field="mt-2 block w-full rounded-lg border border-white/15 bg-[#0c0c12] px-3 py-3 text-sm text-white";
export default function AdminCommunityVerificationPage(){
  const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [message,setMessage]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>,revoke:boolean){
    event.preventDefault();const form=event.currentTarget;const values=new FormData(form);
    if(!window.confirm(revoke?"Revoke community verification? Existing reservations must be reviewed.":"Confirm you independently verified guild control and the representative's linked Discord identity?"))return;
    setBusy(true);setError("");setMessage("");
    try{
      const headers=new Headers({"Content-Type":"application/json"});const token=localStorage.getItem("raven_admin_token");if(token)headers.set("Authorization","Bearer "+token);
      const read=(key:string)=>String(values.get(key)??"").trim();
      const path=revoke?"/"+encodeURIComponent(read("communityId"))+"/revoke":"";
      const body=revoke?{reason:read("reason")}:{name:read("name"),officialUrl:read("officialUrl"),discordGuildId:read("discordGuildId"),representativeId:read("representativeId"),verificationNote:read("verificationNote")};
      const response=await fetch(API_BASE_URL+"/admin/collabs/communities"+path,{method:"POST",headers,credentials:"include",body:JSON.stringify(body)});
      const data=await response.json().catch(()=>({}));if(!response.ok||!data.success)throw new Error(data.code??data.message??"Request failed");
      setMessage(revoke?"Community revoked.":"Community verified. ID: "+data.data.id);form.reset();
    }catch(e){setError(e instanceof Error?e.message:"Request failed");}finally{setBusy(false);}
  }
  return <AdminLayout><div className="mx-auto max-w-3xl"><p className="text-xs font-semibold uppercase tracking-widest text-violet-300">Raven Guard · staging</p><h1 className="mt-3 text-4xl font-semibold tracking-tight">Community verification</h1><p className="mt-4 text-sm leading-6 text-zinc-400">Full administrators only. Confirm the official Discord guild and representative through independent official channels; a linked account alone is not proof of guild control. Do not store secrets or personal documents.</p>{error&&<p role="alert" className="mt-5 text-sm text-red-300">{error}</p>}{message&&<p role="status" className="mt-5 break-all text-sm text-emerald-300">{message}</p>}
    <form onSubmit={e=>void submit(e,false)} className="mt-6 space-y-4 rounded-2xl border border-white/10 bg-[#111118] p-6"><h2 className="text-xl font-semibold">Verify community</h2><label className="block text-sm">Community name<input name="name" required maxLength={120} className={field}/></label><label className="block text-sm">Official HTTPS URL<input name="officialUrl" required type="url" className={field}/></label><label className="block text-sm">Discord guild ID<input name="discordGuildId" required pattern="[0-9]{17,20}" className={field}/></label><label className="block text-sm">Representative Raven user ID<input name="representativeId" required className={field}/></label><label className="block text-sm">Independent verification summary<textarea name="verificationNote" required minLength={20} maxLength={1000} rows={4} className={field}/></label><button disabled={busy} className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">Verify community</button></form>
    <form onSubmit={e=>void submit(e,true)} className="mt-6 space-y-4 rounded-2xl border border-white/10 bg-[#111118] p-6"><h2 className="text-xl font-semibold">Revoke verification</h2><p className="text-sm text-zinc-400">Blocks new acceptance and reservations. Existing reserved budgets are retained until reviewed and cancelled. Re-verification is not supported in this slice.</p><label className="block text-sm">Community ID<input name="communityId" required className={field}/></label><label className="block text-sm">Reason<textarea name="reason" required minLength={10} maxLength={1000} rows={3} className={field}/></label><button disabled={busy} className="rounded-lg border border-red-500/40 px-5 py-3 text-sm font-semibold text-red-300 disabled:opacity-50">Revoke verification</button></form>
  </div></AdminLayout>;
}
