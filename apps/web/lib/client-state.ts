import { useEffect, useState, useSyncExternalStore } from "react";

// Cancel obsolete initial loads before they start, including the first
// setup/cleanup pair when React replays an effect in development.
export function scheduleRequest(start: () => Promise<unknown>) {
  const timer = window.setTimeout(() => { void start(); }, 0);
  return () => window.clearTimeout(timer);
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

export function useStoredValue(key: string) {
  return useSyncExternalStore(subscribe, () => localStorage.getItem(key), () => null);
}

export function useStoredDraft<T>(key: string, fallback: T) {
  const saved = useStoredValue(key);
  const [draft, edit] = useState<T>();
  if (draft !== undefined || !saved) return [draft ?? fallback, edit] as const;
  try { return [JSON.parse(saved) as T, edit] as const; }
  catch { return [fallback, edit] as const; }
}

// Display only. All deadlines are enforced by the server.
export function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
