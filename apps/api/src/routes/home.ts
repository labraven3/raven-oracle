import { getProjectChains } from "../services/chain-config.service.js";
import { Router } from "express";
import { prisma } from "../lib/prisma.js";

const router = Router();
const CACHE_MS = 15_000;
let cache: { expiresAt: number; payload: unknown } | null = null;

router.get("/", async (_req, res, next) => {
  try {
    if (cache && cache.expiresAt > Date.now()) {
      res.setHeader("Cache-Control", "public, max-age=5, stale-while-revalidate=15");
      return res.json(cache.payload);
    }

    const now = new Date();
    const [projects, raffles] = await Promise.all([
      prisma.project.findMany({
        where: { deletedAt: null, status: { in: ["APPROVED", "SUBMITTED"] }, category: "NFT" },
        orderBy: { createdAt: "desc" },
        take: 12,
        select: { id: true, name: true, slug: true, description: true, logoUrl: true, bannerUrl: true, category: true, status: true, createdAt: true },
      }),
      prisma.raffle.findMany({
        where: {
          cancelledAt: null,
          projectId: { not: null },
          status: { in: ["SCHEDULED", "ACTIVE"] },
          project: { status: { in: ["APPROVED", "SUBMITTED"] }, category: "NFT", deletedAt: null },
        },
        orderBy: [{ status: "asc" }, { startsAt: "desc" }],
        take: 30,
        select: {
          id: true, title: true, description: true, prizeName: true, prizeQuantity: true,
          startsAt: true, endsAt: true, status: true, winnerCount: true, entryRules: true,
          project: { select: { id: true, name: true, logoUrl: true, bannerUrl: true } },
          _count: { select: { entries: true, winners: true, tasks: true } },
        },
      }),
    ]);

    const projectMetadata = await Promise.all(projects.map(async (project) => {
      const rows = await prisma.$queryRaw<Array<{ metadata: unknown }>>`
        SELECT "metadata" FROM "ProjectClassification" WHERE "projectId" = ${project.id}::uuid LIMIT 1
      `;
      return [project.id, rows[0]?.metadata ?? {}] as const;
    }));
    const metadataByProject = new Map(projectMetadata);
    const projectsWithMetadata = projects.map((project) => ({ ...project, metadata: metadataByProject.get(project.id) ?? {} }));

    const raffleProjectIds = raffles.map((raffle) => raffle.project?.id).filter(Boolean) as string[];
    const raffleProjectMetadata = await Promise.all([...new Set(raffleProjectIds)].map(async (projectId) => {
      const rows = await prisma.$queryRaw<Array<{ metadata: unknown }>>`
        SELECT "metadata" FROM "ProjectClassification" WHERE "projectId" = ${projectId}::uuid LIMIT 1
      `;
      return [projectId, rows[0]?.metadata ?? {}] as const;
    }));
    const raffleMetadataByProject = new Map(raffleProjectMetadata);

    const chains = new Map((raffleProjectIds.length ? await getProjectChains(raffleProjectIds) : [])
      .map(row => [row.projectId, row.chainName]));
    const normalizedRaffles = raffles.map(({ entryRules, ...raffle }) => {
      let status = raffle.status;
      if (status === "SCHEDULED" && now >= raffle.startsAt && now < raffle.endsAt) status = "ACTIVE";
      if ((status === "SCHEDULED" || status === "ACTIVE") && now >= raffle.endsAt) status = "CLOSED";
      return {
        ...raffle,
        status,
        isFcfs: !!entryRules && typeof entryRules === "object" && !Array.isArray(entryRules) && entryRules.raffleType === "FCFS",
        chainName: raffle.project ? chains.get(raffle.project.id) ?? null : null,
        project: raffle.project
          ? { ...raffle.project, metadata: raffleMetadataByProject.get(raffle.project.id) ?? {} }
          : null,
      };
    }).filter((raffle) => raffle.status === "SCHEDULED" || raffle.status === "ACTIVE");

    // Keep the legacy presentation status for the current homepage while also
    // exposing the real raffle lifecycle status as raffleStatus.
    const homeRaffles = normalizedRaffles.map((raffle) => ({
      ...raffle,
      raffleStatus: raffle.status,
      status: raffle.status === "ACTIVE" ? "PUBLISHED" : raffle.status,
    }));

    const payload = {
      success: true,
      projects: projectsWithMetadata,
      raffles: homeRaffles,
      stats: { projects: projectsWithMetadata.length, liveRaffles: normalizedRaffles.filter((raffle) => raffle.status === "ACTIVE").length },
    };

    cache = { expiresAt: Date.now() + CACHE_MS, payload };
    res.setHeader("Cache-Control", "public, max-age=5, stale-while-revalidate=15");
    return res.json(payload);
  } catch (error) {
    next(error);
  }
});

export default router;
