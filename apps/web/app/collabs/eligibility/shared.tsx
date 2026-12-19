"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { API_BASE_URL } from "@/lib/api-config";
import { getToken } from "@/lib/auth";
import styles from "./eligibility.module.css";

const messages: Record<string,string> = {
  COLLAB_NOT_AVAILABLE: "Collaboration previews are disabled on this server.",
  COLLAB_FORBIDDEN: "Your project role does not allow this action.",
  COLLECTOR_SCHEDULE_PREVIEW_DISABLED: "The server has paused scheduled previews.",
  COLLECTOR_PREVIEW_REQUIRES_UNBOUND_PROJECT: "Choose a project without a mint target.",
  COLLECTOR_POLICY_NOT_CONFIGURED: "This campaign has no active review policy.",
  COLLECTOR_REVIEW_WINDOW_CLOSED: "The review window is closed.",
  COLLECTOR_OPENING_PASSED: "The start time has passed. Choose a future start.",
  COLLECTOR_REFRESH_TOO_SOON: "Wait 30 seconds between saved checks.",
  COLLECTOR_APPEAL_ALREADY_SUBMITTED: "An appeal already exists. Reload to see it.",
  INSUFFICIENT_AVAILABLE_SPOTS: "The available budget changed. Reload to review the balance.",
  PARTNER_ACCEPTANCE_REQUIRED: "The community must accept the exact terms first.",
  PARTNER_PROJECT_ROLE_CONFLICT: "The representative must be independent of the project.",
};

export async function request<T>(path: string, signal?: AbortSignal, body?: object): Promise<T> {
  const token=getToken();
  const headers=new Headers();
  if (token) headers.set("Authorization", "Bearer "+token);
  if (body) headers.set("Content-Type","application/json");
  const response=await fetch(API_BASE_URL+"/collabs"+path, {
    cache:"no-store", credentials:"include", signal,
    headers, ...(body ? {method:"POST",body:JSON.stringify(body)} : {}),
  });
  const result=await response.json().catch(()=>null);
  if (!response.ok || !result?.success) {
    if (response.status===401) throw Error("Sign in to view your campaigns.");
    throw Error(messages[result?.code] ?? "Unable to complete the request. Reload and try again.");
  }
  return result.data;
}

// Scope each response to the selected campaign or project, even during a switch.
export function useData<T>(path: string) {
  const [version,reload]=useState(0);
  const [state,set]=useState<{path:string;version:number;value?:T;error?:string}>();
  useEffect(()=>{
    const controller=new AbortController();
    request<T>(path,controller.signal).then(value=>{
      if (!controller.signal.aborted) set({path,version,value});
    }).catch(error=>{
      if (!controller.signal.aborted) set({path,version,error:error.message});
    });
    return ()=>controller.abort();
  },[path,version]);
  const current=state?.path===path && state.version===version ? state : null;
  return {value:current?.value,error:current?.error,refresh:()=>reload(n=>n+1)};
}

export function date(iso:string) {
  return new Date(iso).toLocaleString(undefined,{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"});
}

export function Notice({error,retry}:{error?:string;retry:()=>void}) {
  return error ? <div className={styles.note} role="alert">{error} <button type="button" onClick={retry}>Retry</button> <Link href="/login">Sign in</Link></div>
    : <p role="status">Loading records…</p>;
}

export function Shell({founder=false,children}:{founder?:boolean;children:ReactNode}) {
  return <main className={"re-page "+styles.page}>
    <div className="re-wrap">
      <div className="re-masthead"><span>Raven Collabs / Eligibility</span>
        <Link href={founder?"/collabs/workspace":"/collabs/my-registrations"}>{founder?"Project workspace":"My registrations"} ↗</Link>
      </div>
      <header className={styles.hero}>
        <h1 className="re-display">{founder?"Campaign ":"Collector "}<em>{founder?"planning":"eligibility"}</em></h1>
        <p>{founder?"Set a review window and share exact terms with a community.":"Check your wallet proof, evidence and appeal before registration closes."}</p>
      </header>
      <nav className={styles.tabs} aria-label="Eligibility views">
        <Link aria-current={founder?undefined:"page"} href="/collabs/eligibility">Collector</Link>
        <Link aria-current={founder?"page":undefined} href="/collabs/eligibility/founder">Founder</Link>
        <span>Advisory only</span>
      </nav>
      <p className={styles.description}>These checks cannot change the draw, issue awards or grant mint access. Humanity and automation providers are unconfigured.</p>
      {children}
    </div>
  </main>;
}
