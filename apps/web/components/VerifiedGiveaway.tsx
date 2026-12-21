"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "@/lib/api-config";
import RaffleFacts from "./RaffleFacts";

type Task = { id: string; type: string; title: string; target: string; targetUrl?: string | null; isRequired: boolean };
type Giveaway = { id: string; title: string; prizeName: string; description?: string | null; status: string;
  startsAt: string; endsAt: string; winnerCount?: number; chainName?: string | null;
  project?: { name?: string | null; bannerUrl?: string | null } | null };
type Outcome = { status: string; message: string; provider?: "discord" | "x"; authorizationUrl?: string };
export function directEntry(rules: unknown) {
  return rules && typeof rules === "object" && "joinMode" in rules && rules.joinMode === "DISCORD_VERIFIED_V1";
}
function destination(task: Task) {
  const link = task.targetUrl || task.target;
  if (task.type === "DISCORD_JOIN")
    return /^https:\/\/(?:discord\.gg\/|discord\.com\/invite\/)[a-zA-Z0-9_-]{2,64}$/.test(link) ? link : null;
  if (/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/\w{1,15}(?:\/status\/\d+)?\/?$/i.test(link)) return link;
  if (task.type === "X_FOLLOW" && /^@?\w{1,15}$/.test(link)) return "https://x.com/" + link.replace(/^@/, "");
  if (task.type !== "X_FOLLOW" && /^\d+$/.test(link)) return "https://x.com/i/status/" + link;
  return null;
}

export default function VerifiedGiveaway({ raffle, tasks, fcfs }: { raffle: Giveaway; tasks: Task[]; fcfs: boolean }) {
  const id = raffle.id;
  const [result, setResult] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const ticket = useRef<string | undefined>(undefined);
  const running = useRef(false);
  const check = useCallback(async (confirm: boolean, captcha?: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const response = await fetch(API_BASE_URL + "/discord/raffle-join/" + id, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", cache: "no-store",
        body: JSON.stringify({ ticket: ticket.current, confirm, captcha }),
      });
      const data: Outcome = await response.json();
      if (!data.message) throw Error();
      setResult(data);
      if (["joined", "already", "expired", "full", "ineligible"].includes(data.status)) {
        ticket.current = undefined;
        sessionStorage.removeItem("raven:join:" + id);
        window.history.replaceState(null, "", window.location.pathname + "#join");
      }
    } catch { setResult({ status: "unavailable", message: "Unable to confirm your entry. Check again." }); }
    finally { setBusy(false); running.current = false; }
  }, [id]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("join") !== "1") {
      // Refresh after a successful join is a read-only check, never another confirmation.
      ticket.current = undefined;
      if (window.location.hash === "#join") void Promise.resolve().then(() => check(false));
      return;
    }
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const received = fragment.get("intent");
    if (received) {
      ticket.current = received;
      window.history.replaceState(null, "", window.location.pathname + "?join=1#join");
    } else ticket.current = sessionStorage.getItem("raven:join:" + id) ?? undefined;
    if (ticket.current) sessionStorage.setItem("raven:join:" + id, ticket.current);
    document.getElementById("join")?.scrollIntoView({ block: "center" });
    if (params.has("retry")) {
      queueMicrotask(() => setResult({ status: "retry", message: "Authorization incomplete. Use the Discord account that clicked Join Giveaway and retry." }));
      return;
    }
    void Promise.resolve().then(() => check(false));
  }, [id, check]);

  const widget = useRef<HTMLDivElement>(null);
  const requiresCaptcha = result?.message === "Complete the required CAPTCHA on Raven.";
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  useEffect(() => {
    if (!requiresCaptcha || !siteKey || !widget.current) return;
    const root = widget.current;
    const render = () => {
      if (!window.turnstile || !root.isConnected) return;
      const key = window.turnstile.render(root, {
        sitekey: siteKey, size: "flexible",
        callback: (token: string) => { void check(true, token).finally(() => window.turnstile?.reset(key)); },
      });
    };
    const script = document.querySelector<HTMLScriptElement>('script[data-raven-turnstile="1"]') || document.createElement("script");
    if (window.turnstile) render();
    else {
      script.addEventListener("load", render, { once: true });
      if (!script.isConnected) {
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.dataset.ravenTurnstile = "1";
        document.head.appendChild(script);
      }
    }
    return () => { script.removeEventListener("load", render); root.replaceChildren(); };
  }, [requiresCaptcha, check, siteKey]);

  const done = result && ["joined", "already", "expired", "full", "ineligible"].includes(result.status);
  return <main className="mx-auto max-w-5xl px-5 py-8">
    <Link className="text-sm underline" href="/raffles">All raffles</Link>
    <div className="mt-6 grid gap-6 md:grid-cols-[1fr_22rem]">
      <article className="min-w-0 overflow-hidden rounded-2xl border border-zinc-500/30">
        {raffle.project?.bannerUrl && <Image unoptimized width={1200} height={520} className="max-h-80 w-full object-cover" src={raffle.project.bannerUrl} alt="" />}
        <div className="space-y-4 p-6">
          <p className="text-sm opacity-80">{raffle.project?.name}</p>
          <h1 className="break-words text-3xl font-bold">{raffle.title}</h1>
          <p className="font-semibold">{raffle.prizeName}</p>
          <RaffleFacts raffle={raffle} fcfs={fcfs} />
          <p className="whitespace-pre-wrap break-words text-sm leading-6">{raffle.description}</p>
        </div>
      </article>
      <section id="join" className="scroll-mt-24 self-start rounded-2xl border border-violet-400/40 p-5">
        <h2 className="text-xl font-semibold">Join Giveaway</h2>
        <p className="mt-2 text-sm opacity-80">One entry per account. No wallet needed.</p>
        <ul className="my-5 divide-y divide-zinc-500/20 text-sm">
          {tasks.filter(t => t.isRequired).map(t => {
            const href = destination(t);
            return <li className="break-words py-3" key={t.id}>{href ?
              <a className="underline" href={href} target="_blank" rel="noopener noreferrer">{t.title} ↗</a> : t.title}</li>;
          })}
        </ul>
        <p role="status" className="mb-4 whitespace-pre-line break-words text-sm font-medium">
          {busy ? "Checking your entry…" : result?.message || "Raven checks the required accounts when you join."}
        </p>
        {requiresCaptcha && (siteKey ? <div ref={widget} /> : <p role="alert">CAPTCHA is unavailable. Contact the host.</p>)}
        {result?.authorizationUrl && !busy ? <>
          <a className="primary-button block w-full rounded-xl px-4 py-3 text-center font-semibold"
            href={result.authorizationUrl} onClick={() => localStorage.removeItem("raven_token")}>
            {result.provider === "discord" ? "Continue with Discord" : "Connect X"}
          </a>
          {result.provider === "discord" && <a className="mt-4 block text-center text-sm underline"
            onClick={() => { if (ticket.current) sessionStorage.setItem("raven:join:" + id, ticket.current); }}
            href={"/login?next=" + encodeURIComponent("/raffles/" + id + "?join=1")}>Sign in to an existing Raven account</a>}
        </> : !done && !requiresCaptcha && <button disabled={busy} className="primary-button w-full rounded-xl px-4 py-3 font-semibold disabled:opacity-50"
          onClick={() => void check(true)}>{result ? "Check and join" : "Join Giveaway"}</button>}
      </section>
    </div>
  </main>;
}
