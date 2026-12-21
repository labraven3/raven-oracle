"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
import { getToken } from "@/lib/auth";

type Item = { kind: "raffle" | "campaign"; id: string; title: string; state: "READY" | "PENDING" | "UNKNOWN" | "SENT" | "REJECTED" };
type Preview = { state: "PREVIEW"; digest: string; channelName: string; roleName: string; endsAt: string;
  embed: { author: { name: string }; title: string; description: string; fields: { name: string; value: string }[] } };
type Result = Preview | { state: "SENT" };
const primary = "rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 disabled:opacity-50";
const secondary = "rounded-lg border border-white/20 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50";

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const token = getToken();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (options.body) headers.set("Content-Type", "application/json");
  const response = await fetch(API_BASE_URL + "/discord/site-posts/" + path, {
    ...options, headers, credentials: "include", cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) throw new Error(data?.message || "Unable to check Discord status. Reload to confirm.");
  return data as T;
}

export default function DiscordSitePosts({ projectId, publishedId }: { projectId: string; publishedId?: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const share = publishedId || new URLSearchParams(window.location.search).get("share");
    request<{ items: Item[] }>(projectId, { signal: controller.signal }).then(({ items }) => {
      if (controller.signal.aborted) return;
      // A scheduled launch must never silently select another open giveaway.
      const focus = share && /^[a-f0-9-]{36}$/i.test(share) ? share : "";
      setPublished(focus);
      setItems(items);
      setSelected(focus ? items.find(i => i.id === focus)?.id ?? "" : items[0]?.id ?? "");
      setReady(true);
      if (focus) requestAnimationFrame(() => document.getElementById("discord-post")?.scrollIntoView());
    }).catch(e => {
      if (!controller.signal.aborted) { setReady(true); setError(e.message); }
    });
    return () => controller.abort();
  }, [projectId, publishedId]);
  const item = items.find(i => i.id === selected);

  async function reviewOrSend() {
    if (!item || busy) return;
    setBusy(true);
    setError("");
    try {
      const path = projectId + "/" + item.kind + "/" + item.id;
      const result = await request<Result>(path, preview ? { method: "POST", body: JSON.stringify({ digest: preview.digest }) } : {});
      if (result.state === "SENT") {
        setItems(list => list.map(i => i.id === item.id ? { ...i, state: "SENT" } : i));
        setPreview(null);
      } else setPreview(result);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : "Could not check delivery.");
    } finally { setBusy(false); }
  }
  if (!ready || (!items.length && !published && !error)) return null;
  return <section id="discord-post" aria-label="Discord announcement"
    className="mt-6 scroll-mt-24 rounded-xl border border-white/15 bg-[#101116] p-5 text-zinc-100 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Post giveaway in your Discord?</h2>
      {(item || published) && <Link className="text-sm text-zinc-200 underline underline-offset-4"
        href={(item?.kind === "campaign" ? "/collabs/campaigns/" : "/raffle/") + (item?.id ?? published)}>View giveaway ↗</Link>}
    </div>
    {items.length > 0 && <label className="mt-4 block text-xs font-medium text-zinc-300">Open giveaway
      <select value={selected} disabled={busy} onChange={event => {
        setSelected(event.target.value); setPreview(null); setError("");
      }} className="mt-1 block w-full min-w-0 truncate rounded-lg border border-white/20 bg-[#191b23] p-3 text-sm text-white">
        {!selected && <option value="">Choose an open giveaway</option>}
        {items.map(i => <option key={i.id} value={i.id}>{i.title} · {i.kind} · {i.id.slice(0, 8)}</option>)}
      </select>
    </label>}
    {!item && published && <p className="mt-3 text-sm">Published. You can post here once entries open. Nothing was sent.</p>}
    {item?.state === "SENT" ? <p role="status" className="mt-3 text-sm text-emerald-300">Posted to Discord. No further notification will be sent.</p>
      : item?.state === "PENDING" || item?.state === "UNKNOWN" ?
        <p role="status" className="mt-3 text-sm text-amber-200">Delivery pending or unconfirmed. Check the channel and refresh. Repeat posts are blocked.</p>
      : item && <>
        {preview ? <div className="mt-4 space-y-3">
          <p className="text-sm text-zinc-200">This will notify <strong>@{preview.roleName}</strong> in <strong>#{preview.channelName}</strong> once.</p>
          <div className="rounded-lg border-l-4 border-[#7885ff] bg-[#1b1d26] p-4">
            <p className="text-xs text-zinc-300">{preview.embed.author.name}</p>
            <h3 className="mt-1 font-semibold text-white">{preview.embed.title}</h3>
            <p className="mt-1 text-sm text-zinc-200">{preview.embed.description}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              {preview.embed.fields.map(f => <div key={f.name} className={f.name === "Requirements" ? "col-span-full" : ""}>
                <dt className="text-xs font-medium text-zinc-400">{f.name}</dt>
                <dd>{f.name === "Ends" ? new Date(preview.endsAt).toLocaleString() : f.value}</dd>
              </div>)}
            </dl>
          </div>
          <p className="text-xs text-zinc-300">Staging test. Both Discord buttons open Raven. Joining still requires the normal entry checks.</p>
        </div> : <p className="mt-3 text-sm text-zinc-300">Optional. Review the channel, role and message before sending.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={reviewOrSend} className={preview ? primary : secondary}>
            {busy ? preview ? "Posting…" : "Checking…" : preview ? "Post to Discord" : "Preview Discord post"}
          </button>
          {preview && <button type="button" disabled={busy} onClick={() => setPreview(null)} className={secondary}>Cancel</button>}
        </div>
      </>}
    {error && <p role="alert" className="mt-3 text-sm text-amber-200">{error}</p>}
  </section>;
}
