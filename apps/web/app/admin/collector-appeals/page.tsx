"use client";

import { useState, type FormEvent } from "react";
import AdminLayout from "@/components/AdminLayout";
import { API_BASE_URL } from "@/lib/api-config";
import { useClock } from "@/lib/client-state";
import s from "./appeals.module.css";

type Appeal = {
  entryId: string;
  createdAt: string;
  reason: string;
  initialAssessment: {status: string; reasons: string[]; observedAt: string; expiresAt: string};
};
type Queue = {appeals: Appeal[]; truncated: boolean; reviewDeadline: string};
type Review = {
  campaignId: string;
  entryId: string;
  enforcementActive: false;
  decision: {status: string};
  appeal: {resolvedAt: string} | null;
};
const statuses: Record<string, string> = {
  pending_review: "Pending review", ineligible: "Ineligible", eligible: "Eligible",
};
const reasons: Record<string, string> = {
  PRIOR_PROJECT_AWARD: "Previous award in this project",
  DUPLICATE_ENTRY: "Duplicate registration",
  CONFIRMED_AUTOMATION_ABUSE: "Confirmed automation abuse",
  WALLET_PROOF_REQUIRED: "Wallet proof missing",
  WALLET_VERIFIER_UNAVAILABLE: "Wallet verification unavailable",
  HUMANITY_PROOF_REQUIRED: "Humanity proof missing",
  HUMANITY_VERIFIER_UNAVAILABLE: "Humanity verification unavailable",
  DUPLICATE_REVIEW_REQUIRED: "Allocation history needs review",
  AUTOMATION_REVIEW_REQUIRED: "Automation checks inconclusive",
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function time(iso: string) {
  return new Date(iso).toLocaleString(undefined, {dateStyle: "medium", timeStyle: "long"});
}

async function request<T>(campaign: string, review?: {entryId: string; reason: string}): Promise<T> {
  const token = localStorage.getItem("raven_admin_token");
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (review) headers.set("Content-Type", "application/json");
  const path = "/admin/collabs/campaigns/" + encodeURIComponent(campaign) + "/collector-appeals";
  const url = API_BASE_URL + path + (review ? "/" + encodeURIComponent(review.entryId) + "/review" : "");
  const response = await fetch(url, {
    headers, credentials: "include", cache: "no-store", redirect: "error",
    ...(review ? {method: "POST", body: JSON.stringify({reason: review.reason})} : {}),
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) throw Error("Sign in again with your approved reviewer account.");
  if (response.status === 403) throw Error("This campaign requires an independent, approved reviewer.");
  if (response.status === 404) throw Error("Campaign or appeal unavailable. Check the campaign ID.");
  if (body?.code === "COLLECTOR_REVIEW_WINDOW_CLOSED") throw Error("The review window is closed.");
  if (response.status === 409) throw Error("The review record changed. Open the queue again.");
  if (body?.code === "COLLECTOR_SCHEDULE_PREVIEW_DISABLED") throw Error("Scheduled previews are paused on this server.");
  if (!response.ok || !body?.success || !body.data) throw Error("Could not confirm the request. Reload the queue before retrying.");
  return body.data;
}

function Reviewer() {
  const [id, setId] = useState("");
  const [queue, setQueue] = useState<Queue>();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const now = useClock();
  const campaign = id.trim().toLowerCase();
  const item = queue?.appeals[0];
  const closed = !!queue && !(now < Date.parse(queue.reviewDeadline));

  function clear() {
    setQueue(undefined);
    setReason("");
    setError("");
    setNotice("");
  }

  async function load(event: FormEvent) {
    event.preventDefault();
    if (busy || !uuid.test(campaign)) return;
    clear();
    setBusy(true);
    try {
      setQueue(await request<Queue>(campaign));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load appeals.");
    } finally { setBusy(false); }
  }

  async function recheck(event: FormEvent) {
    event.preventDefault();
    if (!queue || !item || closed || busy || reason.trim().length < 10) return;
    if (!window.confirm("Send this explanation to the collector and close their appeal? The server will recheck the evidence.")) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await request<Review>(campaign, {entryId: item.entryId, reason: reason.trim()});
      if (result.enforcementActive !== false || result.campaignId !== campaign ||
          result.entryId !== item.entryId || !result.appeal?.resolvedAt || !statuses[result.decision.status]) {
        throw Error("Review could not be confirmed. Reload the queue.");
      }
      setReason("");
      setNotice("Review recorded. New advisory result · " + statuses[result.decision.status]);
      setQueue({...queue, appeals: queue.appeals.slice(1)});
    } catch (err) {
      clear();
      setError(err instanceof Error ? err.message : "Reload the queue before retrying.");
    } finally { setBusy(false); }
  }

  return <div className={s.page}>
    <small className={s.label}>Independent review · Advisory only</small>
    <h1>Collector appeals</h1>
    <p>Recheck an appeal before registration closes. The server decides eligibility from fresh evidence. This review cannot award spots or change the draw.</p>
    <form className={s.lookup} onSubmit={load}>
      <label>Campaign ID
        <input required autoComplete="off" placeholder="Paste the campaign ID" disabled={busy}
          value={id} onChange={e => { clear(); setId(e.target.value); }} />
      </label>
      <button disabled={busy || !uuid.test(campaign)}>{queue ? "Refresh queue" : "Open queue"}</button>
    </form>
    {id && !uuid.test(campaign) && <p>Use the full campaign ID from the entry or campaign commitments.</p>}
    {error && <p role="alert">{error}</p>}
    <p role="status">{busy ? "Checking records…" : notice}</p>
    {queue && <>
      <div className={s.row}>
        <strong>{queue.truncated ? "Showing up to 100 appeals" : queue.appeals.length + " open"}</strong>
        <span>Review deadline · {time(queue.reviewDeadline)}</span>
      </div>
      {closed ? <p>Review window closed.</p> : !item ?
        <p>{queue.truncated ? "Refresh the queue for more appeals." : "No open appeals."}</p> :
        <section key={item.entryId} className={s.panel}>
          <div>
            <h2>Oldest open appeal</h2>
            <small>Submitted {time(item.createdAt)}</small>
            <blockquote dir="auto">{item.reason}</blockquote>
            <small>Entry ID</small><code>{item.entryId}</code>
            <h3>At submission · {statuses[item.initialAssessment.status.toLowerCase()] ?? "Unknown"}</h3>
            <ul>{item.initialAssessment.reasons.map(code => <li key={code}>{reasons[code] ?? code}</li>)}</ul>
            <small>Checked {time(item.initialAssessment.observedAt)}</small>
            <small>{now >= Date.parse(item.initialAssessment.expiresAt) ? "Expired" : "Expires"} {time(item.initialAssessment.expiresAt)}</small>
          </div>
          <form onSubmit={recheck}>
            <label>Explanation for the collector
              <textarea required minLength={10} maxLength={1000} rows={5} autoComplete="off" value={reason}
                disabled={busy} onChange={e => setReason(e.target.value)} />
            </label>
            <small>{reason.trim().length} / 1,000 · At least 10 characters</small>
            <p>This closes the appeal. Missing evidence can still leave the result pending. Keep personal details and private keys out of your explanation.</p>
            <button disabled={busy || reason.trim().length < 10}>Recheck and close appeal</button>
          </form>
        </section>}
    </>}
  </div>;
}

export default function CollectorAppeals() {
  return <AdminLayout><Reviewer /></AdminLayout>;
}
