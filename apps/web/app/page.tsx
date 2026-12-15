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

type Collection = {
  name: string;
  chain: string;
  sources: string[];
  tone: string;
  subtitle: string;
};

type Ecosystem = {
  name: string;
  logo: string;
  fallbackLogo?: string;
  color: string;
  fallback: string;
};

// Use stable, real artwork URLs instead of the older SeaDN/IPFS links that were
// intermittently returning broken images in production.
const COLLECTIONS: Collection[] = [
  {
    name: "CryptoPunks",
    chain: "Ethereum",
    sources: [
      "https://cryptopunks.app/api/punks/2008/image",
      "https://coin-images.coingecko.com/nft_contracts/images/270/small_2x/cryptopunks.png?1707287245",
    ],
    tone: "from-cyan-300 via-sky-500 to-indigo-700",
    subtitle: "10,000 pixel legends",
  },
  {
    name: "Bored Ape Yacht Club",
    chain: "Ethereum",
    sources: [
      "https://coinspot-nfts.s3-ap-southeast-2.amazonaws.com/0xbc4ca0eda7647a8ab7c2061c2e118a18a936f13d/400px/1722.png",
      "https://coin-images.coingecko.com/nft_contracts/images/20/small_2x/bored-ape-yacht-club.png?1707287177",
    ],
    tone: "from-amber-300 via-orange-500 to-red-700",
    subtitle: "10,000 iconic apes",
  },
  {
    name: "Pudgy Penguins",
    chain: "Ethereum",
    sources: [
      "https://www.coinrank.io/wp-content/uploads/2024/12/Pudgy-Penguins-NFT-1.webp",
      "https://coin-images.coingecko.com/nft_contracts/images/38/small_2x/pudgy.jpg?1730778323",
    ],
    tone: "from-sky-200 via-cyan-400 to-blue-700",
    subtitle: "8,888 penguins",
  },
  {
    name: "Azuki",
    chain: "Ethereum",
    sources: [
      "https://azk.imgix.net/big_azukis/a-3309.png?w=1200&h=1200&fit=crop",
      "https://azk.imgix.net/big_azukis/a-253.png?w=1200&h=1200&fit=crop",
    ],
    tone: "from-rose-300 via-fuchsia-500 to-violet-700",
    subtitle: "10,000 anime-inspired NFTs",
  },
];

const ECOSYSTEMS: Ecosystem[] = [
  { name: "Bitcoin", logo: "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/bitcoin.svg", fallbackLogo: "https://cdn.simpleicons.org/bitcoin/F7931A", color: "#F7931A", fallback: "BTC" },
  { name: "Sui", logo: "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/sui.svg", fallbackLogo: "https://cdn.simpleicons.org/sui/6FBCF0", color: "#6FBCF0", fallback: "SUI" },
  { name: "Solana", logo: "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/solana.svg", fallbackLogo: "https://cdn.simpleicons.org/solana/14F195", color: "#14F195", fallback: "SOL" },
  { name: "Ethereum", logo: "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/ethereum.svg", fallbackLogo: "https://cdn.simpleicons.org/ethereum/627EEA", color: "#627EEA", fallback: "ETH" },
  { name: "Robinhood Chain", logo: "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/robinhood.svg", fallbackLogo: "https://cdn.simpleicons.org/robinhood/CCFF00", color: "#CCFF00", fallback: "RH" },
  { name: "Ink", logo: "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/ink.svg", fallbackLogo: "https://cdn.simpleicons.org/ink/7B61FF", color: "#7B61FF", fallback: "INK" },
  { name: "Arc", logo: "https://cms-images.arc.xyz/arc-logomark-white.svg", fallbackLogo: "https://cdn.simpleicons.org/arc/FFFFFF", color: "#FFFFFF", fallback: "ARC" },
  { name: "Monad", logo: "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/monad.svg", fallbackLogo: "https://cdn.simpleicons.org/monad/6E54FF", color: "#6E54FF", fallback: "MON" },
];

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

function CollectionVisual({ collection }: { collection: Collection }) {
  const [sourceIndex, setSourceIndex] = useState(0);

  useEffect(() => setSourceIndex(0), [collection.name]);

  const rawSource = collection.sources[sourceIndex];

  return (
    <div className={`relative h-full w-full overflow-hidden rounded-[27px] bg-gradient-to-br ${collection.tone}`}>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_22%_18%,rgba(255,255,255,.36),transparent_26%),radial-gradient(circle_at_82%_78%,rgba(255,255,255,.14),transparent_30%)]" />
      <div className="absolute inset-2 rounded-[23px] border border-white/25" />

      <div className="absolute inset-[7%] overflow-hidden rounded-[24px] border border-white/25 bg-black/20 shadow-[0_24px_70px_rgba(0,0,0,.34)] backdrop-blur-[2px]">
        <img
          key={rawSource}
          src={rawSource}
          alt={collection.name}
          referrerPolicy="no-referrer"
          onError={() =>
            setSourceIndex((value) =>
              value + 1 < collection.sources.length ? value + 1 : value,
            )
          }
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,.15),transparent_26%,transparent_58%,rgba(0,0,0,.78))]" />
        <div className="pointer-events-none absolute left-4 top-4 h-2 w-2 rounded-full bg-white/80 shadow-[0_0_16px_rgba(255,255,255,.9)]" />
      </div>

      <div className="absolute left-5 right-5 top-5 z-10 flex items-center justify-between">
        <span className="rounded-full border border-white/20 bg-black/25 px-2.5 py-1 text-[7px] font-black uppercase tracking-[.2em] text-white/85 backdrop-blur-md">
          {collection.chain}
        </span>
        <span className="rounded-full border border-white/20 bg-white/15 px-2.5 py-1 text-[7px] font-black uppercase tracking-[.18em] text-white/90 backdrop-blur-md">
          OG
        </span>
      </div>

      <div className="absolute bottom-5 left-5 right-5 z-10">
        <div className="text-[9px] font-black uppercase tracking-[.18em] text-white/70">OG collection</div>
        <div className="mt-1 text-base font-black text-white sm:text-lg">{collection.name}</div>
      </div>
    </div>
  );
}

function EcosystemLogo({ ecosystem }: { ecosystem: Ecosystem }) {
  // The jsDelivr Simple Icons files are monochrome by default, which made the
  // ecosystem logos appear black. Start with the colored Simple Icons endpoint,
  // then fall back to the original logo URL, then to the text mark.
  const sources = [ecosystem.fallbackLogo, ecosystem.logo].filter(Boolean) as string[];
  const [sourceIndex, setSourceIndex] = useState(0);

  useEffect(() => setSourceIndex(0), [ecosystem.name, ecosystem.logo, ecosystem.fallbackLogo]);

  if (sourceIndex >= sources.length) {
    return (
      <span className="text-[8px] font-black" style={{ color: ecosystem.color }}>
        {ecosystem.fallback}
      </span>
    );
  }

  return (
    <img
      src={sources[sourceIndex]}
      alt={ecosystem.name}
      referrerPolicy="no-referrer"
      onError={() => setSourceIndex((value) => value + 1)}
      className="h-full w-full object-contain"
    />
  );
}

function OgShowcase(){
 const [index,setIndex]=useState(0);
 const [ecoIndex,setEcoIndex]=useState(0);
 const collection=COLLECTIONS[index],ecosystem=ECOSYSTEMS[ecoIndex];
 return <div className="ui-culture"><div className="ui-culture-image"><CollectionVisual collection={collection}/></div><div className="ui-culture-copy"><p className="re-overline">Collection spotlight</p><h3>{collection.name}</h3><p>{collection.chain} · {collection.subtitle}</p><div className="ui-culture-controls" aria-label="Choose collection">{COLLECTIONS.map((item,i)=><button key={item.name} type="button" aria-pressed={index===i} aria-label={`Show ${item.name}`} onClick={()=>setIndex(i)}>{item.name}</button>)}</div><div className="ui-culture-ecosystem"><EcosystemLogo ecosystem={ecosystem}/><span>{ecosystem.name}</span><button type="button" onClick={()=>setEcoIndex(i=>(i+1)%ECOSYSTEMS.length)}>Next ecosystem →</button></div></div></div>;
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
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 to-transparent" />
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
  const visibleProjects = data.projects.filter((project) => project.name.toLowerCase().includes(normalizedQuery));
  const panel = light ? "border-slate-200 bg-white text-slate-900" : "border-white/10 bg-[#111118] text-zinc-100";
  const muted = light ? "text-slate-600" : "text-zinc-400";

  return (
    <div className="re-page min-h-screen">
      <div className="re-wrap">
        <header className="re-home-intro">
          <div className="re-masthead"><span>Raven Oracle 2.0</span><Link href="/collabs">About the collaboration tools ↗</Link></div>
          <h1 className="re-display">A whitelist should<br className="re-desktop-break"/> not be a <em>favour.</em></h1>
          <div className="re-intro-bottom">
            <div><p className="re-lead">Give NFT founders control of their whitelist budgets, let communities apply directly, and leave a record of who received each spot.</p><div className="re-actions"><Link href="/collabs/workspace" className="re-primary">Open founder workspace <span aria-hidden="true">↗</span></Link><Link href="/collabs/marketplace" className="re-text-link">Browse the marketplace</Link></div></div>
            <aside className="re-margin-note"><span className="re-note-line"/><p>Built around a simple rule.</p><p className="re-note-quote">Managers can request spots.<br/>They should not control who gets them.</p></aside>
          </div>
        </header>
        {process.env.NEXT_PUBLIC_RAVEN_RELEASE_SHA && <div className="re-preview"><span>Private preview · Test data. Protected distribution and provider sign-in are not enabled.</span><span>Release {process.env.NEXT_PUBLIC_RAVEN_RELEASE_SHA.slice(0,7)}</span></div>}
        <section aria-labelledby="raven-product-hub" className="re-editorial-section">
          <div className="re-section-heading"><span className="re-section-no">01</span><h2 id="raven-product-hub">The collaboration tools.</h2><Link href="/collabs" className="re-text-link">How it works ↗</Link></div>
          <div className="re-feature-spread">
            <article className="re-feature-main"><p className="re-overline">For founders</p><h3>Keep your allocation.<br/><em>Keep the decision.</em></h3><p>Set separate guaranteed and first-come-first-served budgets. Review the exact terms of a partnership before reserving a single spot.</p><Link href="/collabs/workspace" className="re-feature-link">Manage your allocation <span aria-hidden="true">↗</span></Link><Link href="/projects/new" className="re-feature-link">Create a project <span aria-hidden="true">↗</span></Link></article>
            <div className="re-feature-side"><article><p className="re-overline">For communities</p><h3>Find a partner.</h3><p>Apply to founder-published offers and accept the terms in your community inbox.</p><Link href="/collabs/marketplace" className="re-text-link">Explore marketplace ↗</Link><Link href="/collabs/partner" className="re-text-link">Community inbox ↗</Link></article><article><h3>After the agreement.</h3><p>Review eligibility, campaign receipts and the planned allowlist workflow.</p><Link href="/collabs/campaigns" className="re-text-link">View campaigns ↗</Link></article></div>
          </div>
          <div className="re-index">
            <Link href="/collabs/intelligence"><span>Community directory</span><span>Compare verified communities and budget fit.</span><span aria-hidden="true">↗</span></Link>
            <Link href="/collabs/my-registrations"><span>My registrations</span><span>Review your own participation and receipts.</span><span aria-hidden="true">↗</span></Link>
            <Link href="/raffles"><span>Raven Discover</span><span>Browse NFT raffles and recorded results.</span><span aria-hidden="true">↗</span></Link>
          </div>
        </section>
        <section aria-label="Discovery overview" className="re-discovery-counts">
          <div><span className="re-overline">02 / Discover</span><h2>What's on Raven.</h2></div>
          <dl>{[{label:"Projects",value:data.projects.length},{label:"Live raffles",value:data.raffles.filter(isLive).length},{label:"Upcoming raffles",value:data.raffles.filter(r=>(r.raffleStatus??r.status)==="SCHEDULED").length}].map(item=><div key={item.label}><dt>{item.label}</dt><dd>{loading||error?"—":item.value}</dd></div>)}</dl>
        </section>
        <section className="mt-10 " aria-labelledby="raffle-discovery">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><p className={`text-xs font-semibold uppercase tracking-widest ${light ? "text-violet-700" : "text-violet-300"}`}>Raffle directory</p><h2 id="raffle-discovery" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Raffles</h2></div>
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
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold ${live ? (light ? "bg-emerald-100 text-emerald-800" : "bg-emerald-400/10 text-emerald-300") : (light ? "bg-slate-100 text-slate-700" : "bg-white/10 text-zinc-300")}`}>{live ? "Live" : "Upcoming"}</span>
                  </div>
                  <p className={`mt-4 text-sm ${muted}`}>{raffle.prizeName} × {raffle.prizeQuantity}</p>
                  <div className={`mt-4 flex flex-wrap justify-between gap-2 border-t pt-4 text-xs ${light ? "border-slate-200" : "border-white/10"} ${muted}`}><span>{(raffle._count?.entries ?? 0).toLocaleString()} entries</span><span>{live ? `Ends in ${remaining(raffle.endsAt)}` : raffle.startsAt ? `Starts ${new Date(raffle.startsAt).toLocaleDateString()}` : "Scheduled"}</span><span className={light ? "text-violet-700" : "text-violet-300"}>View →</span></div>
                </Link>;
              })}
            </div>
          ) : <div className="re-empty mt-4">{error ? "Raffle feed unavailable." : "No raffles match your current filters."} <Link href="/raffles" className="underline">Browse all raffles</Link></div>}
        </section>

        <section className="mt-12 " aria-labelledby="project-discovery">
          <div className="mb-5 flex items-end justify-between gap-3"><div><p className={`text-xs font-semibold uppercase tracking-widest ${light ? "text-violet-700" : "text-violet-300"}`}>Project directory</p><h2 id="project-discovery" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">NFT projects</h2></div><Link href="/projects" className={`text-sm font-semibold ${muted}`}>View all projects →</Link></div>
          {visibleProjects.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visibleProjects.map(project => <ProjectCard key={project.id} project={project}/>)}</div> : <div className="re-empty">{loading ? "Loading projects…" : error ? "Project feed unavailable." : "No projects match your search."}</div>}
        </section>

        <section className="mt-12 ui-culture-section" aria-label="NFT collection showcase"><h2 className="mb-5 text-2xl font-semibold tracking-tight">Explore NFT culture</h2><OgShowcase /></section>
        <div className="re-utility-links"><Link href="/admin/login">Administrator login</Link><Link href="/admin/collab-readiness">Readiness dashboard</Link></div>
      </div>
    </div>
  );
}
