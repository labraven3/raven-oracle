"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_BASE_URL } from "@/lib/api-config";
import { useTheme } from "@/contexts/ThemeContext";
import RavenLogo from "./RavenLogo";

const AUTH_CACHE_MS = 30_000;

export default function SiteHeader() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const syncAuth = async () => {
      const token = localStorage.getItem("raven_token");
      const tokenPresent = Boolean(token);
      const cachedUntil = Number(sessionStorage.getItem("raven_auth_cache_until") ?? "0");
      if (tokenPresent && cachedUntil > Date.now()) { setIsLoggedIn(true); setAuthChecked(true); return; }
      setIsLoggedIn(tokenPresent); setAuthChecked(true);
      try {
        const response = await fetch(`${API_BASE_URL}/auth/me`, { credentials: "include", cache: "no-store", headers: tokenPresent ? { Authorization: `Bearer ${token}` } : undefined });
        if (cancelled) return;
        if (response.ok) { setIsLoggedIn(true); sessionStorage.setItem("raven_auth_cache_until", String(Date.now() + AUTH_CACHE_MS)); }
        else if (!tokenPresent) { setIsLoggedIn(false); sessionStorage.removeItem("raven_auth_cache_until"); }
      } catch { if (!cancelled) setIsLoggedIn(tokenPresent); }
    };
    void syncAuth();
    const onStorage = (event: StorageEvent) => { if (event.key === "raven_token") void syncAuth(); };
    const onAuthChanged = () => void syncAuth();
    window.addEventListener("storage", onStorage); window.addEventListener("raven-auth-changed", onAuthChanged);
    return () => { cancelled = true; window.removeEventListener("storage", onStorage); window.removeEventListener("raven-auth-changed", onAuthChanged); };
  }, [pathname]);

  useEffect(() => { const onPointerDown = (event: MouseEvent) => { if (profileRef.current && !profileRef.current.contains(event.target as Node)) setProfileOpen(false); }; document.addEventListener("mousedown", onPointerDown); return () => document.removeEventListener("mousedown", onPointerDown); }, []);

  useEffect(() => {
    const match = pathname.match(/^\/dashboard\/raffles\/([^/]+)$/);
    if (!match) return;
    let cancelled = false;
    let observer: MutationObserver | null = null;
    const hidden: HTMLElement[] = [];
    const hideReviewAction = () => {
      if (cancelled) return;
      for (const button of Array.from(document.querySelectorAll("button"))) {
        if (button.textContent?.trim() !== "Review eligibility") continue;
        if (button.dataset.ravenFcfsReviewHidden === "1") continue;
        button.dataset.ravenFcfsReviewHidden = "1";
        button.style.display = "none";
        hidden.push(button);
      }
    };
    const run = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/raffles/${encodeURIComponent(match[1])}`, { cache: "no-store" });
        const data = await response.json().catch(() => ({})) as { raffle?: { entryRules?: unknown } };
        const rules = data.raffle?.entryRules;
        const isFcfs = Boolean(rules && typeof rules === "object" && !Array.isArray(rules) && (rules as Record<string, unknown>).raffleType === "FCFS");
        if (!isFcfs || cancelled) return;
        hideReviewAction();
        observer = new MutationObserver(hideReviewAction);
        observer.observe(document.body, { childList: true, subtree: true });
      } catch {
        // Leave the standard action visible when the raffle type cannot be determined.
      }
    };
    void run();
    return () => {
      cancelled = true;
      observer?.disconnect();
      for (const element of hidden) {
        element.style.display = "";
        delete element.dataset.ravenFcfsReviewHidden;
      }
    };
  }, [pathname]);

  const nav = [["/", "Discover"], ["/raffles", "Raffles"], ["/projects", "Projects"], ["/collabs", "Collabs"], ["/how-it-works", "How it Works"], ["/docs", "Docs"]] as const;

  return (
    <nav className={`ro-header sticky top-0 z-50 border-b backdrop-blur-xl ${theme==="light"?"border-slate-200 bg-white/90 text-slate-900":"border-white/10 bg-[#09090d]/90 text-zinc-100"}`} aria-label="Primary navigation">
      <div className="mx-auto flex min-h-[72px] max-w-[1380px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6 lg:flex-nowrap lg:px-10 lg:py-0">
        <Link href="/" className="shrink-0" aria-label="Raven Oracle home"><RavenLogo compact /><span className="ro-version ml-2 hidden rounded-md border border-violet-400/30 px-1.5 py-1 text-[9px] font-bold text-violet-500 sm:inline-block">2.0</span></Link>
        <div className="order-3 min-w-0 basis-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:order-none lg:flex-1 lg:basis-auto">
          <div className="flex min-w-max items-center justify-start gap-2 lg:justify-center px-1 py-1 text-[12px] font-semibold sm:gap-6 sm:text-[14px] lg:gap-8">{nav.map(([href, label]) => <Link key={href} href={href} aria-current={pathname===href||(href==="/collabs"&&(pathname==="/collabs"||pathname.startsWith("/collabs/")))?"page":undefined} className={`whitespace-nowrap rounded-lg px-2.5 py-2 transition-colors ${(pathname===href||(href!=="/"&&pathname.startsWith(href+"/"))||(href==="/collabs"&&(pathname==="/collabs"||pathname.startsWith("/collabs/")))) ? (theme==="light"?"bg-violet-100 text-violet-700":"bg-violet-500/10 text-violet-300") : (theme==="light"?"text-slate-600 hover:text-violet-700":"text-zinc-400 hover:text-white")}`}>{label}</Link>)}</div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button type="button" onClick={toggleTheme} aria-label="Toggle color theme" className="rounded-lg border border-current/15 px-2 py-2 text-xs">{theme==="dark"?"☀":"☾"}</button>
          {!authChecked ? null : isLoggedIn ? (
            <>
              <Link href="/dashboard" className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-[9px] font-black text-violet-200 hover:border-violet-400/60 hover:bg-violet-500/20 sm:px-4 sm:text-[10px]">Dashboard</Link>
              <div className="relative" ref={profileRef}>
                <button type="button" onClick={() => setProfileOpen((open) => !open)} aria-expanded={profileOpen} aria-haspopup="menu" className="rounded-lg bg-gradient-to-r from-violet-500 to-purple-600 px-3 py-2 text-[9px] font-black text-white shadow-lg shadow-violet-500/20 sm:px-4 sm:text-xs">Profile</button>
                {profileOpen && <div className="absolute right-0 mt-2 w-48 rounded-xl border border-white/10 bg-[#0d0c11] p-2 shadow-2xl" role="menu"><Link href="/account" onClick={() => setProfileOpen(false)} className="block rounded-lg px-3 py-2.5 text-xs font-bold text-zinc-200 hover:bg-white/5">My Profile</Link><button type="button" onClick={() => { toggleTheme(); setProfileOpen(false); }} className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-xs font-bold text-zinc-200 hover:bg-white/5"><span>Theme</span><span>{theme === "dark" ? "Dark" : "Light"}</span></button></div>}
              </div>
            </>
          ) : (
            <Link href="/login" className="rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500 sm:px-4">Login</Link>
          )}
        </div>
      </div>
    </nav>
  );
}
