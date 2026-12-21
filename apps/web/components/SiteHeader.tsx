"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_BASE_URL } from "@/lib/api-config";
import { useTheme } from "@/contexts/ThemeContext";
import RavenLogo from "./RavenLogo";
import styles from "./navigation.module.css";

const AUTH_CACHE_MS = 30_000;

export default function SiteHeader() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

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

  const nav = [["/raffles", "Raffles"], ["/projects", "Projects"], ["/collabs", "Collabs"]] as const;

  return (
    <nav className="ro-header sticky top-0 z-50 border-b" aria-label="Primary navigation">
      <div className={styles.topbar}>
        <Link href="/" className={styles.brand} aria-label="Raven Oracle home"><RavenLogo compact /></Link>
        <div className={styles.routes}>
          {nav.map(([href, label]) => (
            <Link key={href} href={href} className="ui-nav-item"
              aria-current={pathname === href || pathname.startsWith(href + "/") ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </div>
        <div className={styles.account}>
          <button type="button" onClick={toggleTheme} aria-label="Toggle color theme"
            title={theme === "dark" ? "Use light theme" : "Use dark theme"} className="ui-theme-control">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              {theme === "dark"
                ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>
                : <path d="M20.5 14.5A9 9 0 0 1 9.5 3.5a9 9 0 1 0 11 11Z" />}
            </svg>
          </button>
          {authChecked && (isLoggedIn ? (
            <>
              <Link href="/account" className={styles.profile} aria-label="My profile" title="My profile">
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <circle cx="12" cy="8" r="4" /><path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
                </svg>
              </Link>
              <Link href="/dashboard" className="ui-nav-login">Dashboard</Link>
            </>
          ) : <Link href="/login" className="ui-nav-login">Login</Link>)}
        </div>
      </div>
    </nav>
  );
}
