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

function OgShowcase() {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [index, setIndex] = useState(0);
  const [ecoIndex, setEcoIndex] = useState(0);
  const collection = COLLECTIONS[index];
  const ecosystem = ECOSYSTEMS[ecoIndex];

  useEffect(() => {
    const collectionTimer = window.setInterval(
      () => setIndex((value) => (value + 1) % COLLECTIONS.length),
      5000,
    );
    const ecosystemTimer = window.setInterval(
      () => setEcoIndex((value) => (value + 1) % ECOSYSTEMS.length),
      3000,
    );
    return () => {
      window.clearInterval(collectionTimer);
      window.clearInterval(ecosystemTimer);
    };
  }, []);

  return (
    <div
      className={`relative min-h-[360px] overflow-hidden rounded-[30px] border sm:min-h-[470px] ${
        isLight
          ? "border-violet-100 bg-[radial-gradient(circle_at_50%_35%,rgba(196,181,253,.42),transparent_34%),radial-gradient(circle_at_15%_80%,rgba(224,242,254,.52),transparent_30%),#fff"
          : "border-white/10 bg-[#08070e]"
      }`}
    >
      <style jsx>{`
        @keyframes ravenOgEnter {
          0% { opacity: 0; transform: translateY(24px) scale(.92) rotateX(8deg) rotateY(-10deg); }
          100% { opacity: 1; transform: translateY(0) scale(1) rotateX(0deg) rotateY(0deg); }
        }
        @keyframes ravenOgFloat {
          0%, 100% { transform: translateY(0) rotateX(0deg) rotateY(-1deg); }
          50% { transform: translateY(-9px) rotateX(1.5deg) rotateY(1.5deg); }
        }
        @keyframes ravenOgGlow {
          0%, 100% { opacity: .55; transform: scale(.96); }
          50% { opacity: .9; transform: scale(1.04); }
        }
        @keyframes ravenOgProgress {
          from { width: 0%; }
          to { width: 100%; }
        }
        @keyframes ravenOgShine {
          0% { transform: translateX(-120%); opacity: 0; }
          18% { opacity: .45; }
          42% { opacity: .08; }
          100% { transform: translateX(140%); opacity: 0; }
        }
      `}</style>

      <div className="pointer-events-none absolute -left-16 top-12 h-44 w-44 rounded-full bg-violet-400/20 blur-[80px]" style={{ animation: "ravenOgGlow 4.5s ease-in-out infinite" }} />
      <div className="pointer-events-none absolute -right-20 bottom-8 h-52 w-52 rounded-full bg-cyan-300/15 blur-[90px]" style={{ animation: "ravenOgGlow 5.5s ease-in-out .6s infinite" }} />

      <div className="absolute left-5 right-5 top-5 z-20 flex items-center justify-between sm:left-6 sm:right-6 sm:top-6">
        <div
          className={`rounded-full border px-3 py-2 text-[8px] font-black uppercase tracking-[.2em] backdrop-blur-xl ${
            isLight
              ? "border-violet-200 bg-white/80 text-violet-700 shadow-[0_8px_30px_rgba(124,58,237,.08)]"
              : "border-white/10 bg-black/35 text-violet-200"
          }`}
        >
          ✦ OG Collections
        </div>

        <div className={`flex items-center gap-2 rounded-full border px-2 py-1.5 backdrop-blur-xl ${isLight ? "border-slate-200 bg-white/75" : "border-white/10 bg-black/25"}`}>
          {COLLECTIONS.map((item, i) => (
            <button
              aria-label={`Show ${item.name}`}
              key={item.name}
              onClick={() => setIndex(i)}
              className="relative h-1.5 w-7 overflow-hidden rounded-full bg-black/10 dark:bg-white/15"
            >
              {i === index ? (
                <span
                  key={`progress-${index}`}
                  className="absolute inset-y-0 left-0 rounded-full bg-violet-500"
                  style={{ animation: "ravenOgProgress 5s linear both" }}
                />
              ) : null}
            </button>
          ))}
        </div>
      </div>

      <div className="absolute inset-x-0 top-[62px] flex justify-center px-5 sm:top-[70px] sm:px-8">
        <div className="relative [perspective:1200px]">
          <div
            key={collection.name}
            className="relative h-[255px] w-[255px] transform-gpu sm:h-[345px] sm:w-[345px]"
            style={{ animation: "ravenOgEnter .7s cubic-bezier(.22,.8,.22,1) both, ravenOgFloat 5s ease-in-out .7s infinite" }}
          >
            <div className={`absolute -inset-7 rounded-[46px] blur-3xl ${isLight ? "bg-violet-300/35" : "bg-violet-500/20"}`} style={{ animation: "ravenOgGlow 4s ease-in-out infinite" }} />
            <div className={`relative h-full w-full rounded-[34px] border p-2 shadow-[0_30px_80px_rgba(15,23,42,.18)] sm:p-3 ${isLight ? "border-white/80 bg-white/65" : "border-white/15 bg-white/[.06]"}`}>
              <div className="relative h-full w-full overflow-hidden rounded-[29px] [transform-style:preserve-3d]">
                <CollectionVisual collection={collection} />
                <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[29px]">
                  <div className="absolute -left-1/2 top-0 h-full w-[45%] skew-x-[-18deg] bg-gradient-to-r from-transparent via-white/30 to-transparent" style={{ animation: "ravenOgShine 5s ease-in-out 1s infinite" }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="absolute bottom-4 left-4 right-4 z-20 flex items-center justify-between gap-3 sm:bottom-6 sm:left-6 sm:right-6">
        <div
          className={`flex min-w-0 items-center gap-3 rounded-2xl border px-3 py-2.5 backdrop-blur-xl sm:px-4 sm:py-3 ${
            isLight
              ? "border-violet-100 bg-white/85 shadow-[0_12px_36px_rgba(124,58,237,.10)]"
              : "border-white/10 bg-black/45"
          }`}
        >
          <div
            className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl p-2 ${isLight ? "bg-slate-100" : "bg-white/10"}`}
            style={{ boxShadow: `0 0 22px ${ecosystem.color}33` }}
          >
            <EcosystemLogo ecosystem={ecosystem} />
          </div>
          <div className="min-w-0">
            <div className={`text-[7px] font-black uppercase tracking-[.2em] ${isLight ? "text-violet-500" : "text-zinc-500"}`}>
              Ecosystem
            </div>
            <div className={`truncate text-xs font-black ${isLight ? "text-zinc-900" : "text-white"}`}>
              {ecosystem.name}
            </div>
          </div>
        </div>

        <div
          className={`hidden rounded-full border px-3 py-2 text-[8px] font-black uppercase tracking-[.16em] backdrop-blur-xl sm:block ${
            isLight
              ? "border-slate-200 bg-white/75 text-slate-500"
              : "border-white/10 bg-black/30 text-zinc-400"
          }`}
        >
          {collection.subtitle}
        </div>
      </div>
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
      className="group overflow-hidden rounded-2xl border border-white/[.08] bg-white/[.025] transition duration-300 hover:-translate-y-1 hover:border-violet-500/40"
    >
      <div className="relative h-36 overflow-hidden border-b border-white/[.06] bg-gradient-to-br from-violet-600/20 via-fuchsia-500/10 to-cyan-400/10">
        {project.bannerUrl ? (
          <img
            src={project.bannerUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-90 transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_40%,rgba(139,92,246,.35),transparent_35%),radial-gradient(circle_at_80%_60%,rgba(34,211,238,.18),transparent_30%)]" />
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
    <div className={`min-h-screen ${light ? "bg-[#f6f7fb] text-slate-900" : "bg-[#09090d] text-zinc-100"}`}>
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
        {process.env.NEXT_PUBLIC_RAVEN_RELEASE_SHA && <div className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs ${panel}`}><span className="font-semibold text-violet-500">Raven Oracle 2.0 · Staging preview</span><span className={muted}>Release {process.env.NEXT_PUBLIC_RAVEN_RELEASE_SHA.slice(0,7)} · Separate test database · Live distribution disabled</span></div>}
        <section className={`relative overflow-hidden rounded-3xl border p-6 sm:p-10 lg:p-12 ${panel}`}>
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(139,92,246,.18),transparent_55%)]" />
          <div className="relative grid items-center gap-8 lg:grid-cols-[1.5fr_1fr]">
            <div>
              <p className={`text-xs font-semibold uppercase tracking-[.2em] ${light ? "text-violet-700" : "text-violet-300"}`}>Raven Oracle 2.0 · Collaboration platform</p>
              <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-[1.06] tracking-tight sm:text-5xl lg:text-6xl">Every spot.<br/> <span className={light ? "text-violet-700" : "text-violet-300"}>Accounted for.</span></h1>
              <p className={`mt-4 max-w-xl text-base leading-7 ${muted}`}>Founder-controlled whitelist budgets, direct community collaborations and auditable distribution. Explore the new collaboration tools or discover NFT projects and raffles.</p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href="/collabs/workspace" className="rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white hover:bg-violet-500">Open founder workspace →</Link>
                <Link href="/projects/new" className={`rounded-xl border px-5 py-3 text-sm font-semibold ${light ? "border-slate-300 hover:bg-slate-100" : "border-white/15 hover:bg-white/5"}`}>Create a project</Link>
              </div>
            </div>
            <div className={`rounded-2xl border p-5 sm:p-6 ${light ? "border-violet-200 bg-violet-50/80" : "border-violet-400/20 bg-[#151221]"}`}>
              <p className={`text-xs font-semibold uppercase tracking-widest ${light ? "text-violet-700" : "text-violet-300"}`}>Raven Collabs · Planning preview</p>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight">Every spot accounted for.</h2>
              <p className={`mt-2 text-sm leading-6 ${muted}`}>Review allocation budgets, request collaborations and inspect the resulting agreements. Live protected distribution requires additional provider and mint verification.</p>
              <Link href="/collabs" className={`mt-5 inline-flex text-sm font-semibold ${light ? "text-violet-700" : "text-violet-300"}`}>Open collaboration overview →</Link>
            </div>
          </div>
        </section>

        <section aria-labelledby="raven-product-hub" className="mt-8">
          <div className="mb-5"><p className="text-xs font-semibold uppercase tracking-widest text-violet-500">Product workspace</p><h2 id="raven-product-hub" className="mt-2 text-3xl font-semibold tracking-tight">Explore Raven 2.0</h2><p className={`mt-2 text-sm ${muted}`}>Planning and discovery previews. Actual distribution remains feature-gated.</p></div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {name:"Raven Collabs",status:"Planning preview",description:"Direct founder and community offers, agreements and allocation requests.",href:"/collabs/marketplace",action:"Explore marketplace"},
              {name:"Raven Guard",status:"Planning preview",description:"Separate guaranteed and FCFS budgets, role permissions and reviewed mint targets.",href:"/collabs/workspace",action:"Open workspace"},
              {name:"Raven Identity",status:"Verification required",description:"Community inbox, verified representatives and account-linked eligibility.",href:"/collabs/partner",action:"Open community inbox"},
              {name:"Raven Settlement",status:"Feature-gated",description:"Protected campaigns, participant receipts and allowlist workflows.",href:"/collabs/campaigns",action:"View campaigns"},
              {name:"Raven Intelligence",status:"Directory preview",description:"Discover verified communities and compare budget fit without paid AI calls.",href:"/collabs/intelligence",action:"Explore intelligence"},
              {name:"Raven Discover",status:"Existing platform",description:"Find projects, explore NFT raffles and review recorded results.",href:"/raffles",action:"Explore raffles"},
            ].map(item=><article key={item.name} className={`flex min-h-[200px] flex-col rounded-2xl border p-5 sm:p-6 ${panel}`}><p className="text-xs font-medium text-violet-500">{item.status}</p><h3 className="mt-3 text-xl font-semibold">{item.name}</h3><p className={`mt-2 flex-1 text-sm leading-6 ${muted}`}>{item.description}</p><Link href={item.href} className="mt-5 text-sm font-semibold text-violet-500">{item.action} →</Link></article>)}
          </div>
          <div className={`mt-5 rounded-2xl border p-5 ${panel}`}><p className="text-sm font-semibold">Staging and testing</p><p className={`mt-2 text-sm leading-6 ${muted}`}>An empty test database has no real projects or offers. User sign-in requires separate test provider credentials. Live protected settlement and mint testing are not yet enabled.</p><div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold text-violet-500"><Link href="/admin/login">Administrator login →</Link><Link href="/admin/collab-readiness">Readiness dashboard →</Link><Link href="/collabs/my-registrations">My registrations →</Link></div></div>
        </section>

        <section aria-label="Discovery overview" className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            { label: "Projects in feed", value: data.projects.length },
            { label: "Live raffles in feed", value: data.raffles.filter(isLive).length },
            { label: "Upcoming in feed", value: data.raffles.filter(r => (r.raffleStatus ?? r.status) === "SCHEDULED").length },
          ].map(item => <div key={item.label} className={`rounded-2xl border p-4 sm:p-5 ${panel}`}><p className={`text-xs font-medium ${muted}`}>{item.label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{loading || error ? "—" : item.value}</p></div>)}
        </section>

        <section className="mt-10" aria-labelledby="raffle-discovery">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div><p className={`text-xs font-semibold uppercase tracking-widest ${light ? "text-violet-700" : "text-violet-300"}`}>Discover opportunities</p><h2 id="raffle-discovery" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Raffles</h2></div>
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
          ) : <div className={`mt-4 rounded-2xl border p-8 text-center text-sm ${panel} ${muted}`}>{error ? "Raffle feed unavailable." : "No raffles match your current filters."} <Link href="/raffles" className="underline">Browse all raffles</Link></div>}
        </section>

        <section className="mt-12" aria-labelledby="project-discovery">
          <div className="mb-5 flex items-end justify-between gap-3"><div><p className={`text-xs font-semibold uppercase tracking-widest ${light ? "text-violet-700" : "text-violet-300"}`}>The next generation</p><h2 id="project-discovery" className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">NFT projects</h2></div><Link href="/projects" className={`text-sm font-semibold ${muted}`}>View all projects →</Link></div>
          {visibleProjects.length ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visibleProjects.map(project => <ProjectCard key={project.id} project={project}/>)}</div> : <div className={`rounded-2xl border p-8 text-center text-sm ${panel} ${muted}`}>{loading ? "Loading projects…" : error ? "Project feed unavailable." : "No projects match your search."}</div>}
        </section>

        <section className="mt-12" aria-label="NFT collection showcase"><h2 className="mb-5 text-2xl font-semibold tracking-tight">Explore NFT culture</h2><OgShowcase /></section>
      </div>
    </div>
  );
}
