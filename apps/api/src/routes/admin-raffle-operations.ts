import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { evaluateRaffleEntry } from "../services/eligibility.service.js";
import { drawRaffle } from "../services/raffle-draw.service.js";
import { notifyWinner } from "../services/raffle-winner.service.js";
import { requireAdminAuth } from "../middleware/auth.js";
import { getGoogleOAuthAccessToken } from "../services/google-oauth.service.js";
import { createWinnerGoogleSheetForUser } from "../services/google-winner-sheet.service.js";

const router = Router();
router.use(requireAdminAuth);

function csvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

router.get("/", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const type = typeof req.query.projectType === "string" ? req.query.projectType : undefined;
    const where = status && ["DRAFT","SCHEDULED","ACTIVE","CLOSED","DRAWING","COMPLETED","CANCELLED"].includes(status) ? { status: status as never } : {};
    const raffles = await prisma.raffle.findMany({ where, orderBy: { createdAt: "desc" }, take: 200, include: { project: { select: { id: true, name: true, logoUrl: true, category: true } }, createdBy: { select: { username: true, email: true } }, _count: { select: { entries: true, winners: true, tasks: true } } } });
    let projectTypeById = new Map<string, string>();
    if (type && raffles.length) {
      const ids = [...new Set(raffles.map((r) => r.projectId).filter((id): id is string => Boolean(id)))];
      if (ids.length) {
        const rows = await prisma.$queryRaw<Array<{ projectId: string; type: string }>>`
          SELECT "projectId", "type" FROM "ProjectClassification"
          WHERE "projectId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
        `;
        projectTypeById = new Map(rows.map((row) => [row.projectId, row.type]));
      }
    }
    const filtered = type ? raffles.filter((r) => projectTypeById.get(r.projectId ?? "") === type) : raffles;
    return res.json({ success: true, raffles: filtered, projectTypes: Object.fromEntries(projectTypeById) });
  } catch (error) { next(error); }
});

router.post("/:raffleId/evaluate", async (req, res, next) => {
  try {
    const raffle = await prisma.raffle.findUnique({ where: { id: req.params.raffleId }, select: { id: true, status: true, endsAt: true } });
    if (!raffle) return res.status(404).json({ success: false, message: "Raffle not found" });
    if (!["CLOSED", "DRAWING"].includes(raffle.status)) return res.status(400).json({ success: false, message: "Raffle must be closed before evaluation" });
    const entries = await prisma.raffleEntry.findMany({ where: { raffleId: raffle.id, status: { not: "INELIGIBLE" } }, select: { id: true } });
    let evaluated = 0;
    for (const entry of entries) { await evaluateRaffleEntry(entry.id); evaluated += 1; }
    const summary = await prisma.raffleEntry.groupBy({ by: ["status"], where: { raffleId: raffle.id }, _count: { _all: true } });
    return res.json({ success: true, evaluated, summary });
  } catch (error) { next(error); }
});

router.post("/:raffleId/draw", async (req, res, next) => {
  try {
    if (!req.userId) return res.status(401).json({ success: false, message: "Authentication required" });
    const raffle = await prisma.raffle.findUnique({ where: { id: req.params.raffleId }, select: { id: true, status: true, endsAt: true } });
    if (!raffle) return res.status(404).json({ success: false, message: "Raffle not found" });
    if (["COMPLETED", "DRAWING"].includes(raffle.status)) return res.status(409).json({ success: false, message: "Raffle has already been drawn or is currently drawing" });
    if (new Date() < raffle.endsAt) return res.status(400).json({ success: false, message: "Raffle end time has not arrived" });
    if (!["CLOSED", "ACTIVE", "SCHEDULED"].includes(raffle.status)) return res.status(400).json({ success: false, message: "Raffle is not drawable in its current state" });

    // Admins can finalize an ended raffle directly. This keeps the admin
    // workflow one-click: close the raffle, evaluate pending entries, then draw.
    if (raffle.status !== "CLOSED") {
      await prisma.raffle.updateMany({ where: { id: raffle.id, status: raffle.status as never }, data: { status: "CLOSED" } });
    }

    const pendingEntries = await prisma.raffleEntry.findMany({ where: { raffleId: raffle.id, status: "PENDING" }, select: { id: true } });
    for (const entry of pendingEntries) await evaluateRaffleEntry(entry.id);

    const result = await drawRaffle(raffle.id, req.userId, { allowAdmin: true, actorUserId: req.userId });
    const notifications = await Promise.allSettled(result.winners.map((winner) => notifyWinner(raffle.id, winner.id)));
    return res.json({ success: true, result, notifications: notifications.map((n, i) => ({ winnerId: result.winners[i]?.id, sent: n.status === "fulfilled" })) });
  } catch (error) { next(error); }
});

router.get("/:raffleId/winners", async (req, res, next) => {
  try {
    const raffle = await prisma.raffle.findUnique({ where: { id: req.params.raffleId }, select: { id: true, title: true, status: true, winnerCount: true, prizeName: true } });
    if (!raffle) return res.status(404).json({ success: false, message: "Raffle not found" });
    const winners = await prisma.raffleWinner.findMany({ where: { raffleId: raffle.id }, orderBy: { selectionRank: "asc" }, select: { id: true, entryId: true, userId: true, walletAddressSnapshot: true, selectionRank: true, status: true, notificationStatus: true, selectedAt: true, notifiedAt: true, user: { select: { displayName: true, username: true, email: true, socialAccounts: { where: { provider: { in: ["X", "DISCORD"] }, isActive: true }, select: { provider: true, providerUsername: true, displayName: true } } } } } });
    return res.json({ success: true, raffle, winners });
  } catch (error) { next(error); }
});

router.get("/:raffleId/winners/export.google-sheet", async (req, res, next) => {
  try {
    if (!req.userId) return res.status(401).json({ success: false, message: "Authentication required" });
    const raffle = await prisma.raffle.findUnique({ where: { id: req.params.raffleId }, select: { id: true, title: true } });
    if (!raffle) return res.status(404).json({ success: false, message: "Raffle not found" });
    const winners = await prisma.raffleWinner.findMany({ where: { raffleId: raffle.id }, orderBy: { selectionRank: "asc" }, select: { walletAddressSnapshot: true, user: { select: { email: true, socialAccounts: { where: { provider: { in: ["X", "DISCORD"] }, isActive: true }, select: { provider: true, providerUsername: true, displayName: true } } } }, entry: { select: { enteredAt: true } } } });
    const rows = winners.map((winner) => { const x = winner.user.socialAccounts.find((account) => account.provider === "X"); const discord = winner.user.socialAccounts.find((account) => account.provider === "DISCORD"); return { x: x?.providerUsername ?? x?.displayName ?? "", discord: discord?.providerUsername ?? discord?.displayName ?? "", walletAddress: winner.walletAddressSnapshot ?? "", email: winner.user.email ?? "", enteredAt: winner.entry.enteredAt }; });
    const accessToken = await getGoogleOAuthAccessToken(req.userId);
    const result = await createWinnerGoogleSheetForUser({ accessToken, raffleTitle: raffle.title, rows });
    return res.json({ success: true, ...result, rowCount: rows.length });
  } catch (error) { next(error); }
});

router.get("/:raffleId/winners/export.csv", async (req, res, next) => {
  try {
    const raffle = await prisma.raffle.findUnique({ where: { id: req.params.raffleId }, select: { id: true, title: true, prizeName: true, status: true } });
    if (!raffle) return res.status(404).json({ success: false, message: "Raffle not found" });
    const winners = await prisma.raffleWinner.findMany({ where: { raffleId: raffle.id }, orderBy: { selectionRank: "asc" }, select: { id: true, selectionRank: true, status: true, walletAddressSnapshot: true, selectedAt: true, notifiedAt: true, notificationStatus: true, user: { select: { username: true, displayName: true, email: true } } } });
    const header = ["rank", "winner_id", "username", "display_name", "email", "wallet", "status", "notification_status", "selected_at", "notified_at"];
    const rows = winners.map((winner) => [winner.selectionRank, winner.id, winner.user.username, winner.user.displayName, winner.user.email, winner.walletAddressSnapshot, winner.status, winner.notificationStatus, winner.selectedAt.toISOString(), winner.notifiedAt?.toISOString() ?? ""]);
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
    const filename = `raven-oracle-${raffle.id}-winners.csv`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Cache-Control", "no-store");
    return res.send(csv);
  } catch (error) { next(error); }
});

router.get("/:raffleId/summary", async (req, res, next) => {
  try {
    const raffle = await prisma.raffle.findUnique({ where: { id: req.params.raffleId }, select: { id: true, title: true, status: true, winnerCount: true, prizeName: true } });
    if (!raffle) return res.status(404).json({ success: false, message: "Raffle not found" });
    const [entries, winners] = await Promise.all([
      prisma.raffleEntry.groupBy({ by: ["status"], where: { raffleId: raffle.id }, _count: { _all: true } }),
      prisma.raffleWinner.findMany({ where: { raffleId: raffle.id }, orderBy: { selectionRank: "asc" }, select: { id: true, selectionRank: true, status: true, notificationStatus: true, walletAddressSnapshot: true, selectedAt: true, notifiedAt: true, user: { select: { username: true, displayName: true, email: true } } } }),
    ]);
    return res.json({ success: true, raffle, entries, winners });
  } catch (error) { next(error); }
});

export default router;
