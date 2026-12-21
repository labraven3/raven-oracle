import { verifyCaptchaToken } from "./captcha.service.js";
import type { Prisma, Raffle, SocialAccount } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { assessEntry } from "./eligibility.service.js";
import { maybeAutoDrawFcfs } from "./raffle-draw.service.js";
import { checkRequirements, NeedAuth, validAccount } from "./raffle-task-verification.service.js";
import { joinConfig, verifiedGiveaway } from "./discord-join-policy.js";

type Actor = { discord: string | null; userId?: string; messageId?: string; captcha?: string | undefined };
export type Result = {
  status: "auth" | "joined" | "already" | "expired" | "full" | "ineligible" | "missing" | "unavailable" | "ready";
  message: string; provider?: "discord" | "x";
};
export const unavailable: Result = { status: "unavailable", message: "Raven could not confirm entry. Please check again." };
const auth = (provider: "discord" | "x"): Result => ({ status: "auth", provider,
  message: provider === "discord" ? "Sign in or reconnect Discord to join this giveaway." : "Connect or renew X to verify this giveaway." });
const include = { project: { select: { status: true, deletedAt: true } },
  tasks: { where: { isRequired: true }, orderBy: { id: "asc" as const } } };
type Giveaway = Prisma.RaffleGetPayload<{ include: typeof include }>;
function rules(r: Raffle) { return r.entryRules as Record<string, unknown>; }
function windowIssue(r: Giveaway): Result | null {
  const now = new Date();
  if (r.cancelledAt || r.endsAt <= now || ["CLOSED", "DRAWING", "COMPLETED", "CANCELLED"].includes(r.status))
    return { status: "expired", message: "This giveaway has ended." };
  if (r.status !== "ACTIVE" || r.startsAt > now) return { status: "ineligible", message: "This giveaway is not open." };
  if (r.project?.status !== "APPROVED" || r.project.deletedAt) return unavailable;
  return null;
}
async function entryIssue(tx: Prisma.TransactionClient, r: Giveaway, userId: string | undefined): Promise<Result | null> {
  if (userId) {
    const entry = await tx.raffleEntry.findUnique({ where: { raffleId_userId: { raffleId: r.id, userId } } });
    if (entry) {
      if (["ELIGIBLE", "WINNER", "NOT_SELECTED"].includes(entry.status))
        return { status: "already", message: "Already entered. You have one entry." };
      return { status: "ineligible", message: "Your existing entry is " + entry.status.toLowerCase() + "." };
    }
    if (r.createdByUserId === userId) return { status: "ineligible", message: "Hosts cannot enter their own giveaway." };
  }
  if (rules(r).raffleType === "FCFS" && !r.cancelledAt && await tx.raffleEntry.count({
    where: { raffleId: r.id, status: { in: ["PENDING", "ELIGIBLE", "WINNER"] } },
  }) >= r.winnerCount) return { status: "full", message: "This giveaway is full." };
  return windowIssue(r);
}
function terms(r: Giveaway) {
  return JSON.stringify([r.projectId, r.createdByUserId, r.entryRules, r.tasks, r.startsAt, r.endsAt, r.winnerCount]);
}
async function current(tx: Prisma.TransactionClient, a: SocialAccount) {
  return tx.socialAccount.findFirst({ where: { id: a.id, provider: a.provider, userId: a.userId,
    providerAccountId: a.providerAccountId, isActive: true, disconnectedAt: null,
    tokenExpiresAt: { gt: new Date() }, updatedAt: a.updatedAt, accessTokenEncrypted: a.accessTokenEncrypted } });
}

export async function joinRaffle(raffleId: string, actor: Actor, commit = true): Promise<Result> {
  const c = joinConfig();
  if (!c) return unavailable;
  const r = await prisma.raffle.findUnique({ where: { id: raffleId }, include });
  if (!r || !verifiedGiveaway(r.entryRules) || !r.projectId || !c.projects.includes(r.projectId)) return unavailable;
  if (actor.messageId && !await prisma.discordSitePost.findFirst({ where: { messageId: actor.messageId,
    sourceId: raffleId, kind: "raffle", projectId: r.projectId, guildId: c.guild, channelId: c.channel, state: "SENT" } }))
    return unavailable;
  if (!actor.discord && !actor.userId) return await entryIssue(prisma, r, undefined) ?? auth("discord");
  const d = await prisma.socialAccount.findFirst({ where: { provider: "DISCORD",
    ...(actor.discord ? { providerAccountId: actor.discord } : { userId: actor.userId!, isActive: true }) },
    orderBy: { updatedAt: "desc" }, include: { user: true } });
  if (d && actor.userId && d.userId !== actor.userId)
    return { status: "ineligible", message: "This Discord is linked to a different Raven account. Switch accounts first." };
  if (d && (d.user.status !== "ACTIVE" || d.user.deletedAt))
    return { status: "ineligible", message: "Your Raven account must be active to join." };
  const issue = await entryIssue(prisma, r, d?.isActive ? d.userId : undefined);
  if (issue) return issue;
  if (!d || !d.isActive) return auth("discord");
  const userId = d.userId;
  const x = r.tasks.some(t => t.type !== "DISCORD_JOIN") ? await prisma.socialAccount.findFirst({
    where: { provider: "X", userId, isActive: true }, orderBy: { updatedAt: "desc" },
  }) : null;
  let captchaPassed: boolean | null = null;
  try {
    validAccount(d, "discord");
    if (rules(r).walletRequired !== false || rules(r).minWalletAgeDays !== undefined)
      return { status: "missing", message: "This giveaway requires a payout wallet." };
    const missing = await checkRequirements(r.tasks, d, x ?? undefined);
    if (missing.length) return { status: "missing", message: [...new Set(missing)].join("\n") };
    if (rules(r).captchaRequired === true) {
      if (!actor.userId || !actor.captcha || !(await verifyCaptchaToken(actor.captcha)).verified)
        return { status: "missing", message: "Complete the required CAPTCHA on Raven." };
      captchaPassed = true;
    }
    if (!commit) return { status: "ready", message: "Requirements checked. Confirm your entry." };
  } catch (e) { return e instanceof NeedAuth ? auth(e.provider) : unavailable; }

  // Provider calls happen outside locks. Recheck all mutable inputs and count
  // capacity inside the same transaction that creates the entry and evidence.
  const result = await prisma.$transaction(async (tx): Promise<Result> => {
    await tx.$queryRaw`SELECT id FROM "Raffle" WHERE id = ${raffleId}::uuid FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "SocialAccount" WHERE "userId" = ${userId}::uuid FOR SHARE`;
    const locked = await tx.raffle.findUnique({ where: { id: raffleId }, include });
    if (!locked || terms(locked) !== terms(r)) return unavailable;
    const changed = await entryIssue(tx, locked, userId);
    if (changed) return changed;
    const user = await tx.user.findFirst({ where: { id: userId, status: "ACTIVE", deletedAt: null } });
    if (!user) return { status: "ineligible", message: "Your Raven account must be active to join." };
    if (!await current(tx, d)) return auth("discord");
    if (x && !await current(tx, x)) return auth("x");
    const now = new Date();
    if (now >= locked.endsAt) return { status: "expired", message: "This giveaway has ended." };
    const facts = { accountAgeDaysAtEntry: Math.floor((now.getTime() - user.createdAt.getTime()) / 86400000),
      socialVerifiedAtEntry: true, walletAddressId: null, walletAgeDaysAtEntry: null, captchaPassed };
    const { eligible, reasons, risk } = assessEntry(locked.entryRules, facts, true);
    if (!eligible) return { status: "ineligible", message: Object.values(reasons).join("\n") };
    const entry = await tx.raffleEntry.create({ data: {
      ...facts, raffleId, userId, enteredAt: now, status: "ELIGIBLE", eligibilityCheckedAt: now,
      eligibilityReasons: reasons, riskScore: risk.score, riskLevel: risk.riskLevel, riskSignals: risk.signals as Prisma.InputJsonObject,
    } });
    if (locked.tasks.length) await tx.raffleTaskVerification.createMany({ data: locked.tasks.map(t => ({
      entryId: entry.id, userId, raffleTaskId: t.id, verifiedAt: now, status: "VERIFIED" as const,
      evidence: { method: "provider_v1", accountId: t.type === "DISCORD_JOIN" ? d.id : x!.id, target: t.target },
    })) });
    return { status: "joined", message: "You’re entered. One entry confirmed." };
  });
  if (result.status === "joined" && rules(r).raffleType === "FCFS")
    await maybeAutoDrawFcfs(raffleId, userId).catch(() => console.warn("FCFS draw needs reconciliation", raffleId));
  return result;
}
