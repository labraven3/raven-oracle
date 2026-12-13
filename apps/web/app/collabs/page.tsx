"use client";

import Link from "next/link";
import { useTheme } from "@/contexts/ThemeContext";

const stages = [
  { title: "Founder-controlled budget", description: "Define separate guaranteed and first-come-first-served allocations. Managers request spots; they never receive custody." },
  { title: "Verified collaboration agreement", description: "Both sides confirm the allocation and eligibility requirements before the campaign is published." },
  { title: "Independent distribution", description: "A protected raffle selects eligible participants using auditable rules, not a manager's personal wallet list." },
  { title: "Accountable final allowlist", description: "Record every distribution and return unused spots according to the approved policy." },
];

export default function CollabsPage() {
  const { theme } = useTheme();
  const light = theme === "light";
  const panel = light ? "border-slate-200 bg-white" : "border-white/10 bg-[#111118]";
  const muted = light ? "text-slate-600" : "text-zinc-400";
  return (
    <div className={`min-h-screen ${light ? "bg-[#f6f7fb] text-slate-900" : "bg-[#09090d] text-zinc-100"}`}>
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-16">
        <section className={`rounded-3xl border p-7 sm:p-12 ${panel}`}>
          <p className="text-xs font-semibold uppercase tracking-widest text-violet-500">Raven Collabs · In development</p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">Every spot. Accounted for.</h1>
          <p className={`mt-5 max-w-2xl text-base leading-7 ${muted}`}>Our proposed collaboration infrastructure is designed to prevent unauthorized whitelist diversion and remove discretionary winner selection from collaboration managers.</p>
          <p role="note" className={`mt-5 max-w-2xl rounded-xl border p-4 text-sm ${panel} ${muted}`}>Development preview: protected campaigns and marketplace are feature-gated. Existing Raven Oracle raffles remain available and are not covered by the proposed allocation protections.</p>
          <div className="mt-6 flex flex-wrap gap-3"><Link href="/raffles" className="rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white hover:bg-violet-500">Explore existing raffles →</Link><Link href="/projects" className={`rounded-xl border px-5 py-3 text-sm font-semibold ${panel}`}>Explore projects</Link><Link href="/collabs/marketplace" className="rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white hover:bg-violet-500">Explore direct marketplace →</Link><Link href="/collabs/intelligence" className={`rounded-xl border px-5 py-3 text-sm font-semibold ${panel}`}>Raven Intelligence (preview)</Link><Link href="/collabs/workspace" className={`rounded-xl border px-5 py-3 text-sm font-semibold ${panel}`}>Planning workspace (preview)</Link><Link href="/collabs/partner" className={`rounded-xl border px-5 py-3 text-sm font-semibold ${panel}`}>Community inbox (preview)</Link><Link href="/collabs/campaigns" className={`rounded-xl border px-5 py-3 text-sm font-semibold ${panel}`}>Protected campaigns (preview)</Link></div>
        </section>
        <section className="mt-10" aria-labelledby="collab-workflow">
          <h2 id="collab-workflow" className="mb-5 text-2xl font-semibold tracking-tight">How protected collaborations are intended to work</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {stages.map((stage,i)=><article key={stage.title} className={`rounded-2xl border p-6 ${panel}`}><p className="text-sm font-semibold text-violet-500">0{i+1}</p><h3 className="mt-3 text-xl font-semibold">{stage.title}</h3><p className={`mt-2 text-sm leading-6 ${muted}`}>{stage.description}</p></article>)}
          </div>
          <p className={`mt-5 text-sm leading-6 ${muted}`}>Fair distribution cannot eliminate every form of collusion or guarantee market performance. The security goal is to make unauthorized actions impossible within the enforced workflow and make suspicious patterns reviewable.</p>
        </section>
      </div>
    </div>
  );
}
