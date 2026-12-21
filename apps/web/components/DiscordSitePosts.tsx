"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { RaffleTime } from "./RaffleFacts";
import { API_BASE_URL } from "@/lib/api-config";
import { getToken } from "@/lib/auth";

type Item = { kind: "raffle" | "campaign"; id: string; title: string; state: "READY" | "PENDING" | "UNKNOWN" | "SENT" | "REJECTED" };
type Preview = { state: "PREVIEW"; digest: string; channelName: string; roleName: string; endsAt: string;
  silent?: boolean; announcement: string; links: { label: string; url: string | null }[];
  optionalLinks: { label: string; url: string }[];
  requirements: { label: string; url?: string }[];
  embed: { author: { name: string }; title: string; image: { url: string };
    footer: { text: string }; fields: { name: string; value: string; inline: boolean }[] } };
type Media = { width: number; height: number; proxy: boolean };
type Result = Preview | { state: "SENT"; media?: Media | null };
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
  const [receipt, setReceipt] = useState<{ id: string; media: Media | null } | null>(null);
  const [cover, setCover] = useState<"loading" | "ready" | "failed">("loading");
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
        if (result.media !== undefined) setReceipt({ id: item.id, media: result.media });
        setItems(list => list.map(i => i.id === item.id ? { ...i, state: "SENT" } : i));
        setPreview(null);
      } else {
        setCover("loading");
        setPreview(result);
      }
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
    {item?.state === "SENT" ? <p role="status" className="mt-3 text-sm text-emerald-300">Posted to Discord. No further notification will be sent.
      {receipt?.id === item.id && <span className="mt-1 block text-zinc-200">
        {receipt.media
          ? `Discord reported a ${receipt.media.width} × ${receipt.media.height} cover. ${receipt.media.proxy ? "Image proxy URL returned." : "Check the image in Discord."}`
          : "Discord has not confirmed the cover. Check the original message in the channel. Do not repost."}
      </span>}</p>
      : item?.state === "PENDING" || item?.state === "UNKNOWN" ?
        <p role="status" className="mt-3 text-sm text-amber-200">Delivery pending or unconfirmed. Check the channel and refresh. Repeat posts are blocked.</p>
      : item && (preview ? <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <p className="mb-3 text-sm leading-relaxed text-zinc-200">
            {!preview.silent && <strong className="mr-1 rounded bg-[#353964] px-1.5 py-0.5 text-[#e2e4ff]">@{preview.roleName}</strong>}
            {preview.announcement}
          </p>
          <article aria-label="Raven giveaway preview" className="rounded-md border-l-4 border-[#62cdbb] bg-[#1b1d26] p-4">
            <p className="text-xs font-semibold text-[#91e0d3]">{preview.embed.author.name}</p>
            <h3 className="mt-1.5 text-lg font-semibold text-white">{preview.embed.title}</h3>
            <dl className="mt-4 grid grid-cols-6 gap-x-2 gap-y-4 text-sm">
              {preview.embed.fields.map(f => <div key={f.name} className={!f.inline ? "col-span-full" : f.name === "Ends" || f.name === "Notified role" ? "col-span-3" : "col-span-2"}>
                <dt className="text-xs font-semibold text-zinc-300">{f.name}</dt>
                <dd className="mt-1 leading-relaxed text-zinc-100">
                  {f.name === "Ends" ? <RaffleTime at={preview.endsAt} relative />
                    : f.name === "Notified role" ? <span className="rounded bg-[#353964] px-1 text-[#e2e4ff]">@{preview.roleName}</span>
                    : f.name === "Requirements" ? <><ul className="list-disc space-y-1 pl-4 marker:text-[#62cdbb]">
                      {preview.requirements.map((item, i) => <li key={i}>
                        {item.url ? <a href={item.url} target="_blank" rel="noopener noreferrer"
                          className="focus-visible:outline-offset-4"><span className="text-[#91e0d3] underline underline-offset-4">{item.label}</span></a> : item.label}
                      </li>)}
                    </ul>
                    {!!preview.optionalLinks.length && <p className="mt-2 flex flex-wrap gap-x-3 text-xs text-zinc-300">Optional
                      {preview.optionalLinks.map(link => <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer"
                        className="focus-visible:outline-offset-4"><span className="text-[#91e0d3] underline underline-offset-4">{link.label}</span></a>)}
                    </p>}</> : f.value}
                </dd>
              </div>)}
            </dl>
            <Image unoptimized loading="eager" width={1902} height={827}
              src={new URL(preview.embed.image.url).pathname} alt="Giveaway cover"
              onLoad={() => setCover("ready")} onError={() => setCover("failed")}
              className="mt-4 max-h-72 w-full rounded-md bg-black/25 object-contain" />
            <p className="mt-3 text-xs text-zinc-300">{preview.embed.footer.text}</p>
          </article>
          <div className="mt-2 flex flex-wrap gap-2">
            {preview.links.map(link => !link.url ?
              <span key={link.label} className="rounded-md bg-indigo-600 px-3 py-2 text-xs text-white">{link.label} · in Discord</span>
              : <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer"
              className="rounded-md bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/15">
              {link.label} <span aria-hidden="true">↗</span>
            </a>)}
          </div>
        </div>
        <div className="self-start rounded-lg border border-white/15 p-4">
          <p className="text-xs font-semibold text-zinc-400">Posting to</p>
          <p className="mt-1 text-lg font-semibold text-white">#{preview.channelName}</p>
          <p className="mt-2 text-sm leading-relaxed text-zinc-300">{preview.silent ? "Silent test. No role will be mentioned." : "Posting notifies the selected role once. Open the links to check them before you send."}</p>
          {cover === "failed" && <p role="alert" className="mt-3 text-sm text-amber-200">Cover unavailable. Cancel and preview again before posting.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy || cover !== "ready"} onClick={reviewOrSend} className={primary}>
              {busy ? "Posting…" : "Post to Discord"}
            </button>
            <button type="button" disabled={busy} onClick={() => setPreview(null)} className={secondary}>Cancel</button>
          </div>
        </div>
      </div> : <>
        <p className="mt-3 text-sm text-zinc-300">Optional. Review the channel, role and message before sending.</p>
        <button type="button" disabled={busy} onClick={reviewOrSend} className={secondary + " mt-4"}>
          {busy ? "Checking…" : "Preview Discord post"}
        </button>
      </>)}
    {error && <p role="alert" className="mt-3 text-sm text-amber-200">{error}</p>}
  </section>;
}
