"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { API_BASE_URL } from "@/lib/api-config";
import { useTheme } from "@/contexts/ThemeContext";

type Raffle = {
  id: string;
  title: string;
  prizeName: string;
  prizeQuantity: number;
  endsAt: string;
  startsAt?: string;
  status: string;
  raffleStatus?: string;
  project?: { name?: string | null; logoUrl?: string | null } | null;
  _count?: { entries: number };
};

type Project = {
  id: string;
  name: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  metadata?: {
    supply?: number;
    mintDate?: string;
    mintPrice?: string;
    standard?: string;
  } | null;
};

async function readHome() {
  const response = await fetch(`${API_BASE_URL}/home`, { cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message ?? "Unable to load live data");
  return data as { projects?: Project[]; raffles?: Raffle[] };
}

function remaining(value: string) {
  const ms = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "Ended";
  const minutes = Math.floor(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

function Logo({ src, name }: { src?: string | null; name: string }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/10 bg-white/[.04]">
      {src && !failed ? (
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="font-black text-violet-300">{name.slice(0, 1).toUpperCase()}</span>
      )}
    </div>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const metadata = project.metadata ?? {};
  const mintDate = metadata.mintDate
    ? new Date(metadata.mintDate).toLocaleDateString()
    : "Not set";

  return (
    <Link
      href={`/projects/${project.id}`}
      className="ui-project-card group overflow-hidden border"
    >
      <div className="relative h-36 overflow-hidden border-b border-white/[.06] ui-art-surface">
        {project.bannerUrl ? (
          <img
            src={project.bannerUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-90 transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="absolute inset-0 ui-art-surface" />
        )}
        <div className="absolute inset-x-0 bottom-0 h-16 pointer-events-none" />
        <div className="absolute bottom-3 left-4">
          <Logo src={project.logoUrl} name={project.name} />
        </div>
      </div>

      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white">{project.name}</h3>
            <p className="mt-1 text-xs text-zinc-500">{metadata.standard ?? "NFT Project"}</p>
          </div>
          <span className="text-xs text-zinc-400">View →</span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-[10px]">
          <div>
            <div className="text-zinc-500">Supply</div>
            <div className="mt-1 font-bold text-zinc-200">{metadata.supply ?? "Not set"}</div>
          </div>
          <div>
            <div className="text-zinc-500">Mint date</div>
            <div className="mt-1 font-bold text-zinc-200">{mintDate}</div>
          </div>
          <div>
            <div className="text-zinc-500">Mint price</div>
            <div className="mt-1 font-bold text-zinc-200">{metadata.mintPrice ?? "Not set"}</div>
          </div>
        </div>
      </div>
    </Link>
  );
}

export default function HomePage() {
  const { theme } = useTheme();
  const light = theme === "light";
  const [data, setData] = useState<{ projects: Project[]; raffles: Raffle[] }>({ projects: [], raffles: [] });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"live" | "upcoming" | "all">("live");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const next = await readHome();
        if (active) {
          setData({ projects: next.projects ?? [], raffles: next.raffles ?? [] });
          setError("");
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Unable to load live data");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(load, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const isLive = (raffle: Raffle) => ["ACTIVE", "PUBLISHED"].includes(raffle.raffleStatus ?? raffle.status);
  const normalizedQuery = query.trim().toLowerCase();
  const visibleRaffles = useMemo(() => data.raffles.filter((raffle) => {
    const status = raffle.raffleStatus ?? raffle.status;
    const live = status === "ACTIVE" || status === "PUBLISHED";
    const matches = [raffle.title, raffle.prizeName, raffle.project?.name ?? ""].join(" ").toLowerCase().includes(normalizedQuery);
    return matches && (filter === "all" || (filter === "live" ? live : status === "SCHEDULED"));
  }), [data.raffles, filter, normalizedQuery]);
  const raffleEmptyMessage = error
    ? "Raffle feed unavailable."
    : normalizedQuery
      ? "No raffles match your search."
      : filter === "live"
        ? "No active raffles."
        : filter === "upcoming"
          ? "No upcoming raffles."
          : "No raffles listed yet.";
  const visibleProjects = data.projects.filter((project) => project.name.toLowerCase().includes(normalizedQuery));
  const panel = light ? "border-slate-200 bg-white text-slate-900" : "border-white/10 bg-[#111118] text-zinc-100";
  const muted = light ? "text-slate-600" : "text-zinc-400";

  return (
    <div className="re-page re-product-home min-h-screen">
      <div className="re-wrap">
        <header className="re-merged-intro">
          <h1 className="re-display re-merged-title">NFT raffles and <em>whitelist collaborations</em></h1>
          <div className="re-intro-bottom">
            <div>
              <p className="re-lead">Browse NFT raffles, apply for whitelist spots or manage allocations for your project.</p>
              <div className="re-actions"><Link href="/raffles" className="re-primary">Browse raffles</Link><Link href="/projects/new" className="re-text-link">Create a project</Link></div>
            </div>
            <aside className="re-merged-note" aria-label="Allocation process">
              <span className="re-note-line" aria-hidden="true"/>
              <p>Community managers request spots. Project founders approve allocations.</p>
            </aside>
          </div>
        </header>
        {process.env.NEXT_PUBLIC_RAVEN_RELEASE_SHA && <div className="re-preview"><span>Staging preview · Test data. Live whitelist distribution and provider sign-in are disabled.</span><span>Release {process.env.NEXT_PUBLIC_RAVEN_RELEASE_SHA.slice(0,7)}</span></div>}
        <section className="mt-10 " aria-labelledby="raffle-discovery">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><h2 id="raffle-discovery" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Raffles</h2></div>
            <Link href="/raffles" className={`text-sm font-semibold ${muted}`}>View all raffles →</Link>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className={`flex flex-wrap gap-1 rounded-xl border p-1 ${panel}`} aria-label="Raffle filter">
              {(["live", "upcoming", "all"] as const).map(value => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`rounded-lg px-3 py-2 text-sm font-medium capitalize ${filter === value ? "bg-violet-600 text-white" : muted}`}>{value}</button>)}
            </div>
            <label className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 sm:w-auto ${panel}`}>
              <span className={`text-xs font-semibold ${muted}`}>Search</span>
              <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Projects or raffles" aria-label="Search projects or raffles" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-500 sm:w-52 focus-visible:ring-2 focus-visible:ring-violet-500" />
              {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className={muted}>×</button>}
            </label>
          </div>
          {error && <p role="status" className="mt-4 text-sm text-amber-500">The live feed could not be refreshed. Please try again shortly.</p>}
          {loading ? <div role="status" className={`mt-4 rounded-2xl border p-8 text-center ${panel}`}>Loading raffles…</div> : visibleRaffles.length ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {visibleRaffles.map(raffle => {
                const live = isLive(raffle);
                return <Link key={raffle.id} href={`/raffles/${raffle.id}`} className={`group rounded-2xl border p-5 transition hover:border-violet-500/60 focus-visible:ring-2 focus-visible:ring-violet-500 ${panel}`}>
                  <div className="flex items-center gap-3">
                    <Logo key={raffle.project?.logoUrl ?? raffle.id} src={raffle.project?.logoUrl} name={raffle.project?.name ?? raffle.title}/>
                    <div className="min-w-0 flex-1"><p className={`truncate text-xs ${muted}`}>{raffle.project?.name ?? "Raffle"}</p><h3 className="mt-1 break-words text-base font-semibold">{raffle.title}</h3></div>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${live ? (light ? "bg-emerald-100 text-emerald-800" : "bg-emerald-400/10 text-emerald-300") : (light ? "bg-slate-100 text-slate-700" : "bg-white/10 text-zinc-300")}`}>{live ? "Live" : (raffle.raffleStatus ?? raffle.status) === "SCHEDULED" ? "Upcoming" : (raffle.raffleStatus ?? raffle.status).toLowerCase()}</span>
                  </div>
                  <p className={`mt-4 text-sm ${muted}`}>{raffle.prizeName} × {raffle.prizeQuantity}</p>
                  <div className={`mt-4 flex flex-wrap justify-between gap-2 border-t pt-4 text-xs ${light ? "border-slate-200" : "border-white/10"} ${muted}`}><span>{raffle._count ? `${raffle._count.entries.toLocaleString()} entries` : "Entry count unavailable"}</span><span>{live ? `Ends in ${remaining(raffle.endsAt)}` : raffle.startsAt ? `Starts ${new Date(raffle.startsAt).toLocaleDateString()}` : "Scheduled"}</span><span className={light ? "text-violet-700" : "text-violet-300"}>View →</span></div>
                </Link>;
              })}
            </div>
          ) : <div className="re-empty mt-4">{raffleEmptyMessage} <Link href="/raffles" className="underline">Browse all raffles</Link></div>}
        </section>

        <section className="re-home-collabs" aria-labelledby="raven-product-hub">
          <div className="re-home-section-heading"><h2 id="raven-product-hub">Whitelist collaborations</h2><Link href="/collabs" className="re-text-link">How it works</Link></div>
          <div className="re-feature-spread re-merged-spread">
            <article className="re-feature-main">
              <p className="re-overline">For projects</p>
              <h3>Manage your <em>whitelist allocations</em></h3>
              <p>Set guaranteed and first-come-first-served budgets, publish offers and approve allocations.</p>
              <Link href="/collabs/workspace" className="re-feature-link">Open founder workspace <span aria-hidden="true">↗</span></Link>
            </article>
            <div className="re-feature-side">
              <article><h3>For communities</h3><p>Apply to project offers and confirm the agreed number of spots.</p><Link href="/collabs/marketplace" className="re-text-link">Browse marketplace</Link><Link href="/collabs/partner" className="re-text-link">Community inbox</Link></article>
            </div>
          </div>
          <div className="re-index re-merged-index">
            <Link href="/collabs/intelligence"><span>Community directory</span><span>Find communities and review allocation fit.</span><span aria-hidden="true">↗</span></Link>
            <Link href="/collabs/campaigns"><span>Whitelist campaigns</span><span>Check registration requirements and campaign details.</span><span aria-hidden="true">↗</span></Link>
            <Link href="/collabs/my-registrations"><span>My registrations</span><span>Review your entries and available receipts.</span><span aria-hidden="true">↗</span></Link>
          </div>
        </section>

        <section className="mt-12 " aria-labelledby="project-discovery">
          <div className="mb-5 flex items-end justify-between gap-3"><div><h2 id="project-discovery" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">NFT projects</h2></div><Link href="/projects" className={`text-sm font-semibold ${muted}`}>View all projects →</Link></div>
          {visibleProjects.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visibleProjects.map(project => <ProjectCard key={project.id} project={project}/>)}</div> : <div className="re-empty">{loading ? "Loading projects…" : error ? "Project feed unavailable." : query.trim() ? "No projects match your search." : "No published projects yet."}</div>}
        </section>

        <div className="re-utility-links"><Link href="/admin/login">Administrator login</Link><Link href="/admin/collab-readiness">Readiness dashboard</Link></div>
      </div>
    </div>
  );
}
