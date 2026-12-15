"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

function syncAuthNavigation() {
  const isLoggedIn = Boolean(localStorage.getItem("raven_token"));
  document.querySelectorAll<HTMLAnchorElement>('a[href="/login"], a[href="/register"]').forEach((link) => {
    link.style.display = isLoggedIn ? "none" : "";
  });
}

export default function BrandSync() {
  const pathname = usePathname();
  useEffect(() => {
    syncAuthNavigation();
    const observer = new MutationObserver(() => syncAuthNavigation());
    observer.observe(document.body, { childList: true, subtree: true });
    const interval = window.setInterval(syncAuthNavigation, 500);
    const onAuthChanged = () => syncAuthNavigation();
    window.addEventListener("raven-auth-changed", onAuthChanged);
    return () => {
      observer.disconnect();
      window.clearInterval(interval);
      window.removeEventListener("raven-auth-changed", onAuthChanged);
    };
  }, [pathname]);
  return null;
}
