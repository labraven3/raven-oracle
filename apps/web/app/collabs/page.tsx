"use client";

import Link from "next/link";
import MotionControl from "@/components/marketing/MotionControl";
import OracleVisual from "@/components/marketing/OracleVisual";
import SignalArt from "@/components/marketing/SignalArt";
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
    <div className="ro-edition min-h-screen">
      <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-6 lg:py-16">
<div className="ro-motion-toolbar"><span>BLACK SIGNAL / MOTION EDITION</span><MotionControl/></div>
        <section className="ro-hero ro-mini-hero"><div className="ro-hero-copy"><p className="ro-kicker">Raven Collabs / Command centre</p><h1 className="ro-headline"><span className="ro-headline-line">Every spot.</span> <span className="ro-gradient ro-headline-line">Accounted for.</span></h1><p>From founder-approved budgets to community agreements: one accountable workflow for every allocation. Planning preview; protected distribution remains feature-gated.</p><div className="ro-actions"><Link href="/collabs/marketplace" className="ro-btn">Explore direct marketplace →</Link><Link href="/collabs/workspace" className="ro-btn ro-btn-secondary">Planning workspace (preview)</Link></div></div><OracleVisual/></section>
        <div className="ro-strip"><span>GTD / FCFS budgets</span><span>Verified partners</span><span>Founder approval</span></div>
        <section className="mt-10"><p className="ro-section-index mb-3">02 / Collaboration systems</p><h2 className="ro-section-title ro-scroll-reveal font-semibold">Your collaboration command centre</h2><div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[
        ["◇","Marketplace","Discover direct partnership opportunities.","/collabs/marketplace"],
        ["⬡","Founder workspace","Manage budgets, agreements and permissions.","/collabs/workspace"],
        ["◎","Community inbox","Review and accept exact terms.","/collabs/partner"],
        ["⌁","Protected campaigns","Explore eligibility and receipt workflows.","/collabs/campaigns"],
        ["✧","Raven Intelligence","Find verified communities by budget fit.","/collabs/intelligence"],
        ["⊕","My registrations","Inspect your own campaign participation.","/collabs/my-registrations"]
        ].map(([,title,description,href],i)=><Link key={href} href={href} className="ro-card ro-editorial-card ro-scroll-reveal"><SignalArt index={i}/><div className="ro-card-body"><h3 className="font-semibold">{title}</h3><p className="mt-3 text-sm leading-6">{description}</p><span className="ro-card-link">Open<span className="ro-arrow" aria-hidden="true">↗</span></span></div></Link>)}</div><p role="note" className={`mt-5 text-sm ${muted}`}>Existing raffles are separate from protected allocations. <Link href="/raffles" className="underline">Explore existing raffles</Link> · <Link href="/projects" className="underline">Explore projects</Link> · <Link href="/admin/collab-readiness" className="underline">Admin readiness</Link></p></section>
        <section className="mt-10" aria-labelledby="collab-workflow">
          <p className="ro-section-index mb-3">03 / Allocation lifecycle</p><h2 id="collab-workflow" className="mb-5 text-2xl font-semibold tracking-tight">How protected collaborations are intended to work</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {stages.map((stage,i)=><article key={stage.title} className={`ro-card ro-scroll-reveal border p-6 ${panel}`}><p className="text-sm font-semibold text-violet-500">0{i+1}</p><h3 className="mt-3 text-xl font-semibold">{stage.title}</h3><p className={`mt-2 text-sm leading-6 ${muted}`}>{stage.description}</p></article>)}
          </div>
          <p className={`mt-5 text-sm leading-6 ${muted}`}>Fair distribution cannot eliminate every form of collusion or guarantee market performance. The security goal is to make unauthorized actions impossible within the enforced workflow and make suspicious patterns reviewable.</p>
        </section>
      </div>
    </div>
  );
}
