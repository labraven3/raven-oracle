"use client";
import { useClock } from "@/lib/client-state";
import { useEffect, useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
import { getToken } from "@/lib/auth";
import { useTheme } from "@/contexts/ThemeContext";

type Campaign = { id: string; opensAt: string; closesAt: string; status: "OPEN" | "CANCELLED" | "SETTLED"; policyVersion: string; termsHash: string; agreement: { collectorTerms?:{opensAt:string}|null; projectId:string; gtd: number; fcfs: number; communityName: string; mintChain: string|null; mintAddress: string|null; workspace: { project: { name: string } } }; _count: { entries: number }; entered?: boolean; myEntryId?: string | null; award?:{tier:string}|null; walletProof?: {address:string;verifiedAt:string} | null };
type SolanaProvider = { connect: () => Promise<{publicKey:{toString():string}}>; signMessage: (message:Uint8Array, encoding?:"utf8") => Promise<{signature:Uint8Array;publicKey?:{toString():string}}> };
type EvmProvider = { request: (args: {method:string;params?:unknown[]})=>Promise<unknown> };
type Challenge = {id:string;address:string;message:string;expiresAt:string};
async function api<T>(suffix: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch(API_BASE_URL + "/collabs/campaigns" + suffix, { ...options, headers, credentials: "include", cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(response.status === 401 ? "Sign in to view whitelist campaigns." : data.code === "COLLAB_NOT_AVAILABLE" ? "Whitelist campaign registration is not enabled in this environment." : data.code ?? data.message ?? "Request failed");
  return data.data as T;
}
export default function ProtectedCampaigns({ id }: { id?: string }) {
  return <CampaignList key={id ?? "all"} id={id} />;
}
function CampaignList({ id }: { id?: string }) {
  const now = useClock();
  const { theme } = useTheme();
  const light = theme === "light";
  const panel = light ? "ui-editorial-panel" : "ui-editorial-panel";
  const muted = light ? "text-slate-600" : "text-zinc-400";
  const [query,setQuery]=useState(""); const [rows,setRows] = useState<Campaign[]>([]);
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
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
  async function downloadMyProof(campaign:Campaign){
    setBusy(true);setError("");
    try{const token=getToken();const res=await fetch(API_BASE_URL+"/collabs/awards/"+campaign.agreement.projectId+"/proof",{credentials:"include",cache:"no-store",headers:token?{Authorization:"Bearer "+token}:undefined});const data=await res.json();if(!res.ok||!data.success)throw Error(data.code??"Proof unavailable");const url=URL.createObjectURL(new Blob([JSON.stringify(data.data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="raven-my-mint-proof-"+campaign.agreement.projectId+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    catch(e){setError(e instanceof Error?e.message:"Proof unavailable");}finally{setBusy(false);}
  }
  async function verifyWallet(campaign:Campaign) {
    setBusy(true);setError("");setMessage("");
    try {
      const browser=window as Window & {phantom?:{solana?:SolanaProvider};solana?:SolanaProvider;ethereum?:EvmProvider};
      const evm=campaign.agreement.mintChain?.startsWith("eip155:");
      let challenge:Challenge;
      let signature:string;
      if(evm){
        const wallet=browser.ethereum;
        if(!wallet?.request)throw new Error("Install or unlock an EVM wallet with personal message signing support.");
        const accounts=await wallet.request({method:"eth_requestAccounts"});
        const account=Array.isArray(accounts)&&typeof accounts[0]==="string"?accounts[0]:"";
        if(!/^0x[0-9a-fA-F]{40}$/.test(account))throw new Error("No valid EVM wallet selected.");
        const address=account.toLowerCase();
        const expected=campaign.agreement.mintChain!.slice(7);
        const ensureChain=async()=>{
          const chain=await wallet.request({method:"eth_chainId"});
          if(typeof chain!=="string"||!/^0x[0-9a-f]+$/i.test(chain)||BigInt(chain).toString()!==expected)throw new Error("Switch your wallet to EVM chain ID "+expected+" and retry.");
        };
        await ensureChain();
        if(!window.confirm("Lock "+address+" to this campaign? You will sign a message only, never a transaction."))return;
        challenge=await api<Challenge>("/"+campaign.id+"/wallet/challenge",{method:"POST",body:JSON.stringify({address})});
        if(challenge.address!==address)throw new Error("Challenge address mismatch.");
        const hex="0x"+Array.from(new TextEncoder().encode(challenge.message),byte=>byte.toString(16).padStart(2,"0")).join("");
        const signed=await wallet.request({method:"personal_sign",params:[hex,address]});
        if(typeof signed!=="string"||!/^0x[0-9a-fA-F]{130}$/.test(signed))throw new Error("Unsupported signature format.");
        await ensureChain();
        const current=await wallet.request({method:"eth_accounts"});
        if(!Array.isArray(current)||typeof current[0]!=="string"||current[0].toLowerCase()!==address)throw new Error("Wallet changed during signing.");
        signature=signed.toLowerCase();
      }else{
        const wallet=browser.phantom?.solana??browser.solana;
        if(!wallet?.connect||!wallet.signMessage)throw new Error("Install or unlock a Solana wallet with message-signing support.");
        const connected=await wallet.connect();
        const address=connected.publicKey.toString();
        if(!window.confirm("Lock this public wallet for this campaign? "+address+" — you will sign a message only, never a transaction."))return;
        challenge=await api<Challenge>("/"+campaign.id+"/wallet/challenge",{method:"POST",body:JSON.stringify({address})});
        if(challenge.address!==address)throw new Error("Challenge address mismatch.");
        const signed=await wallet.signMessage(new TextEncoder().encode(challenge.message),"utf8");
        if(signed.publicKey&&signed.publicKey.toString()!==address)throw new Error("Wallet changed during signing.");
        signature=Array.from(signed.signature,byte=>byte.toString(16).padStart(2,"0")).join("");
      }
      const proof=await api<{address:string;verifiedAt:string}>("/"+campaign.id+"/wallet/confirm",{method:"POST",body:JSON.stringify({challengeId:challenge.id,signature})});
      setRows(old=>old.map(row=>row.id===campaign.id?{...row,walletProof:proof}:row));
      setMessage("Wallet ownership verified and locked. No mint rights or whitelist award issued.");
    }catch(e){setError(e instanceof Error?e.message:"Wallet verification failed");}finally{setBusy(false);}
  }
  return <div className={`min-h-screen ${light?"bg-[#f6f7fb] text-slate-900":"bg-[#09090d] text-zinc-100"}`}><div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
    <Link href={id?"/collabs/campaigns":"/collabs"} className={`text-sm ${muted}`}>← {id?"All whitelist campaigns":"Raven Collabs"}</Link>
    <p className="mt-6 text-xs font-semibold uppercase tracking-widest ui-editorial-eyebrow">Campaigns · Preview</p>
    <h1 className="mt-3 text-4xl font-semibold tracking-tight">{id?"Whitelist campaign":"Whitelist campaigns"}</h1>
    <p className={`mt-4 max-w-3xl text-sm leading-6 ${muted}`}>Founder-reserved and independently accepted community allocations. Register your interest using a linked Discord account. Experimental EVM or Solana message-signature verification is available after registration, depending on the accepted mint target. Draw and internal settlement are separately gated; no on-chain mint grants are issued.</p>
    {error&&<p role="alert" className="mt-5 ui-preview-notice border p-4 text-sm">{error} <Link href="/login" className="underline">Sign in</Link></p>}
    {message&&<p role="status" className="mt-5 rounded-xl border border-emerald-500/30 p-4 text-sm">{message}</p>}
<input aria-label="Search campaigns" placeholder="Search campaigns" value={query} onChange={e=>setQuery(e.target.value)} />
    <div className={`mt-7 grid gap-4 ${id?"":"sm:grid-cols-2"}`}>{loading?<p>Loading campaigns…</p>:rows.length===0?<p className={`rounded-none border p-6 ${panel}`}>No available campaigns.</p>:rows.filter(c=>(c.agreement.workspace.project.name+c.agreement.communityName).toLowerCase().includes(query.toLowerCase())).map(c=>{
      const open=c.status==="OPEN"&&now>=new Date(c.opensAt).getTime()&&now<new Date(c.closesAt).getTime();
      return <article key={c.id} className={`rounded-none border p-6 ${panel}`}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{c.agreement.workspace.project.name}</h2><p className={`mt-1 text-sm ${muted}`}>{c.agreement.communityName}</p></div><span className="text-xs font-semibold text-violet-500">{c.status==="SETTLED"?"Internally settled":open?"Registration open":"Registration closed"}</span></div>
      <div className="mt-5 grid grid-cols-2 gap-3">{[{name:"GTD",value:c.agreement.gtd},{name:"FCFS",value:c.agreement.fcfs}].map(t=><div key={t.name} className="rounded-xl border border-current/10 p-4"><p className={`text-xs ${muted}`}>{t.name} reserved</p><p className="mt-2 text-3xl font-semibold">{t.value}</p></div>)}</div>
      <p className={`mt-4 text-sm ${muted}`}>{c._count.entries} registrations · Closes {new Date(c.closesAt).toLocaleString()}</p>
      {c.agreement.collectorTerms && <p className="ui-preview-notice mt-4 border p-4 text-sm">Advisory preview only. Opens {new Date(c.opensAt).toLocaleString()}. No draw or mint rights. {c.entered && <Link className="underline" href="/collabs/eligibility">Review my checks →</Link>}</p>}
      {c.agreement.mintChain?<div className={`mt-4 rounded-xl border border-current/10 p-3 text-sm ${muted}`}><p>Manually reviewed mint target · {c.agreement.mintChain}</p><p className="mt-1 break-all font-mono text-xs">{c.agreement.mintAddress}</p><p className="mt-1 text-xs">Not an on-chain control or mint eligibility guarantee.</p></div>:<p className="mt-4 text-xs text-amber-500">Unbound identity preview · Solana only · no mint grants</p>}
      {id?<><div id="join" className={`mt-4 scroll-mt-24 rounded-xl border border-current/10 p-4 text-sm leading-6 ${muted}`}><p>Requirements: link one Discord account; belong to the verified community at least 7 days before campaign opening; no project team, proposer or community representative entries.</p><Link href="/account" className="underline">Manage linked accounts</Link></div><p className="mt-4 text-sm"><Link href={"/collabs/proofs/"+c.id} className="text-violet-500 underline">Open public draw receipt (preview)</Link></p>{c.myEntryId&&<p className="mt-2 break-all text-xs">Your entry reference (may appear in the public pseudonymous draw receipt): {c.myEntryId}</p>}<details className={`mt-4 text-xs ${muted}`}><summary>Accepted terms commitment</summary><p className="mt-2 break-all font-mono">{c.termsHash}</p></details>{c.award&&<div className="mt-4 rounded-xl border border-emerald-500/30 p-4"><p className="font-semibold text-emerald-500">Internal award · {c.award.tier}</p><p className="mt-2 text-xs">Not an on-chain mint authorization. Check the project’s official mint instructions.</p><button disabled={busy} onClick={()=>void downloadMyProof(c)} className="mt-3 rounded-lg border border-current/20 px-3 py-2 text-xs">Download my sealed proof</button></div>}{c.entered?<div className="mt-5 space-y-3"><p className="text-sm font-semibold text-violet-500">Registration recorded</p>{c.walletProof?<div className="rounded-xl border border-emerald-500/30 p-4"><p className="text-sm font-semibold text-emerald-500">{c.agreement.mintChain?.startsWith("eip155:")?"EVM":"Solana"} ownership verified</p><p className="mt-2 break-all text-xs">{c.walletProof.address}</p><p className="mt-2 text-xs">Locked to this registration. This is not a mint grant.</p></div>:<><p className={`text-sm ${muted}`}>Message-signature identity preview. No transaction or payment is required. The verified address cannot be replaced.</p><button disabled={busy||!open} onClick={()=>void verifyWallet(c)} className="rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Verifying…":c.agreement.mintChain?.startsWith("eip155:")?"Connect EVM wallet and sign":"Connect Solana wallet and sign"}</button></>}</div>:<button disabled={busy||!open} onClick={()=>void register(c)} className="mt-5 rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?"Verifying…":"Verify Discord and register"}</button>}</>:<Link href={"/collabs/campaigns/"+c.id} className="mt-5 inline-flex rounded-lg bg-violet-600 px-5 py-3 text-sm font-semibold text-white">View campaign →</Link>}
      </article>;
    })}</div>
  </div></div>;
}
