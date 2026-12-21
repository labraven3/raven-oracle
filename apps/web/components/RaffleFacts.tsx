"use client";

import { useEffect, useState } from "react";

type Summary = {
  status: string;
  raffleStatus?: string;
  startsAt?: string;
  endsAt: string;
  winnerCount?: number;
  chainName?: string | null;
  replacementOpen?: boolean;
};

function duration(ms: number) {
  if (ms <= 0) return "Ended";
  const seconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + "d " + hours % 24 + "h";
  if (hours) return hours + "h " + minutes % 60 + "m";
  return minutes ? minutes + "m" : seconds + "s";
}

// These cards mount after the client loads the giveaway. The clock is
// display-only and never opens entries or changes the server's deadline.
export function RaffleTime({ at, relative = false, scheduled = false }: {
  at: string; relative?: boolean; scheduled?: boolean;
}) {
  const deadline = Date.parse(at);
  const [now, setNow] = useState(() => Date.now());
  const remaining = deadline - now;
  useEffect(() => {
    if (!Number.isFinite(remaining) || remaining <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), remaining <= 60000 ? 1000 : Math.min(remaining - 60000, 15000));
    return () => window.clearTimeout(timer);
  }, [remaining]);
  if (!Number.isFinite(deadline)) return <>Not specified</>;
  const local = new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const value = scheduled && remaining <= 0 ? "Check status" : duration(remaining);
  return <time dateTime={at} title={local} className="tabular-nums">
    {relative && remaining > 0 ? "In " : ""}{value}
    {relative && <span className="block text-xs text-zinc-300">{local}</span>}
  </time>;
}

export default function RaffleFacts({ raffle, fcfs = false }: { raffle: Summary; fcfs?: boolean }) {
  const status = raffle.raffleStatus ?? raffle.status;
  const scheduled = status === "SCHEDULED" && !!raffle.startsAt;
  const finished = !scheduled && status !== "ACTIVE" && status !== "PUBLISHED";
  const label = raffle.replacementOpen ? "FCFS entry" : scheduled ? "Starts in" : finished ? "Entry" : fcfs ? "Ends in" : "Raffle ends in";
  const clock = raffle.replacementOpen ? "Until filled" : finished ? "Closed" :
    <RaffleTime at={scheduled ? raffle.startsAt! : raffle.endsAt} scheduled={scheduled} />;
  return <dl aria-label="Raffle facts" className="grid grid-cols-[1.2fr_0.85fr_1fr] gap-2 border-t border-current/15 py-4">
    {[
      { name: label, value: clock },
      { name: fcfs ? "Spots" : "Winners", value: raffle.winnerCount?.toLocaleString() ?? "—" },
      { name: "Blockchain", value: raffle.chainName?.trim() || "Not specified" },
    ].map(({ name, value }) => <div key={name} className="min-w-0 [overflow-wrap:anywhere]">
      <dt className="text-[10px] font-semibold uppercase tracking-[.08em] opacity-75">{name}</dt>
      <dd className="mt-1 text-sm font-semibold tabular-nums sm:text-base">{value}</dd>
    </div>)}
  </dl>;
}
