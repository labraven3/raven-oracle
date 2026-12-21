import { Prisma } from "@prisma/client";
import { assertScheduledPolicy } from "./collector-schedule-policy.js";
import { collabTermsHash } from "./partner-policy.js";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { activeUser, collectorSchedulePreviewEnabled, requireCollectorPreview, CollabError, lockProject } from "./workspace.service.js";
import { hashCollectorEligibilityConfig, parseCollectorEligibilityConfig } from "./collector-eligibility-policy.js";
import { ASSESSMENT_TTL_MS, COLLECTOR_EVIDENCE_VERSION, collectorAppealInput, collectorReviewInput, evaluateFreshCollectorEvidence, validateStoredCollectorWallet, type CollectorEvidenceBundle } from "./collector-evidence-policy.js";

type Tx = Prisma.TransactionClient;
function fail(status: number, code: string): never { throw new CollabError(status, code); }

// Same project lock used by entry, proof, reservation, settlement and freeze.
// Never accept a project ID, user ID, decision or evidence from the request body.
async function context(tx: Tx, campaignId: string) {
  const initial = await tx.protectedCollabCampaign.findUnique({ where: { id: campaignId }, select: { agreement: { select: { projectId: true } } } });
  if (!initial) fail(404, "CAMPAIGN_NOT_AVAILABLE");
  await lockProject(tx, initial.agreement.projectId);
  const campaign = await tx.protectedCollabCampaign.findUnique({ where: { id: campaignId }, include: {
    agreement: { include: { community: true, acceptance:true } }, collectorEligibilityPolicy: true, drawSnapshot: { select: { campaignId: true } },
  } });
  if (!campaign || campaign.agreement.projectId !== initial.agreement.projectId) fail(404, "CAMPAIGN_NOT_AVAILABLE");
  requireCollectorPreview(campaign.agreement);
  if (campaign.status !== "OPEN" || campaign.agreement.state !== "RESERVED" || !campaign.agreement.community ||
      campaign.agreement.community.revokedAt || campaign.drawSnapshot || new Date() < campaign.opensAt || new Date() >= campaign.closesAt)
    fail(409, "COLLECTOR_REVIEW_WINDOW_CLOSED");
  try {
    if (assertScheduledPolicy(campaign) && (campaign.termsHash !== collabTermsHash(campaign.agreement) || campaign.agreement.acceptance?.termsHash !== campaign.termsHash || campaign.agreement.acceptance?.acceptedById !== campaign.agreement.community.representativeId)) throw new Error("terms");
  } catch { fail(409,"INVALID_SCHEDULED_COLLECTOR_POLICY"); }
  const row = campaign.collectorEligibilityPolicy;
  if (!row?.enabled || !row.lockedAt || row.lockedAt > campaign.opensAt) fail(409, "COLLECTOR_POLICY_NOT_CONFIGURED");
  let config;
  try {
    config = parseCollectorEligibilityConfig({ enabled: row.enabled, allocationMode: row.allocationMode, policyVersion: row.policyVersion, policy: row.policy });
    if (hashCollectorEligibilityConfig(config) !== row.policyHash) throw new Error("hash mismatch");
  } catch { fail(409, "COLLECTOR_POLICY_INVALID"); }
  // Direct/hybrid modes are not supported by the protected-community entry path.
  if (config.allocationMode !== "PROTECTED_COMMUNITY") fail(409, "COLLECTOR_ALLOCATION_NOT_SUPPORTED");
  return { campaign, config, policyHash: row.policyHash };
}
type Context = Awaited<ReturnType<typeof context>>;
const includeEntry = { walletProof: { include: { challenge: true } }, collectorAppeal: true } satisfies Prisma.ProtectedCollabEntryInclude;
type Entry = Prisma.ProtectedCollabEntryGetPayload<{ include: typeof includeEntry }>;

async function ownEntry(tx: Tx, campaignId: string, actorId: string) {
  await activeUser(tx, actorId);
  const entry = await tx.protectedCollabEntry.findUnique({ where: { campaignId_userId: { campaignId, userId: actorId } }, include: includeEntry });
  if (!entry) fail(403, "REGISTER_FIRST");
  return entry;
}

async function requireApprovedReviewer(tx: Tx, actorId: string) {
  const actor = await tx.user.findUnique({ where: { id: actorId }, select: { role: true, status: true, deletedAt: true, isAdminApproved: true } });
  if (!actor || actor.role !== "ADMIN" || actor.status !== "ACTIVE" || actor.deletedAt || !actor.isAdminApproved) fail(403, "COLLECTOR_REVIEWER_REQUIRED");
}

async function requireIndependentReviewer(tx: Tx, ctx: Context, actorId: string) {
  await requireApprovedReviewer(tx, actorId);
  const a = ctx.campaign.agreement;
  const [insider, member, entrant] = await Promise.all([
    tx.collabInsider.findUnique({ where: { projectId_userId: { projectId: a.projectId, userId: actorId } } }),
    tx.collabMembership.findUnique({ where: { projectId_userId: { projectId: a.projectId, userId: actorId } } }),
    tx.protectedCollabEntry.findUnique({where:{campaignId_userId:{campaignId:ctx.campaign.id,userId:actorId}},select:{id:true}}),
  ]);
  if (entrant || insider || member || a.proposedById === actorId || a.community?.representativeId === actorId)
    fail(403, "COLLECTOR_REVIEWER_CONFLICT");
}

async function assess(tx: Tx, ctx: Context, entry: Entry) {
  const c = ctx.campaign, a = c.agreement;
  if (entry.campaignId !== c.id) fail(403, "COLLECTOR_ENTRY_SCOPE");
  const now = new Date();
  const expiry = new Date(Math.min(now.getTime() + ASSESSMENT_TTL_MS, c.closesAt.getTime()));
  if (expiry <= now) fail(409, "COLLECTOR_REVIEW_WINDOW_CLOSED");
  const wallet = validateStoredCollectorWallet({ binding: {
    origin: new URL(env.WEB_ORIGIN).origin, campaignId: c.id, entryId: entry.id, userId: entry.userId,
    termsHash: c.termsHash, mintChain: a.mintChain, mintAddress: a.mintAddress,
  }, proof: entry.walletProof, entryCreatedAt: entry.createdAt, opensAt: c.opensAt, closesAt: c.closesAt, now });
  const [user, socials, previousAward, insider] = await Promise.all([
    tx.user.findUnique({ where: { id: entry.userId }, select: { status: true, deletedAt: true } }),
    tx.socialAccount.findMany({ where: { userId: entry.userId, provider: "DISCORD", isActive: true, disconnectedAt: null }, select: { providerAccountId: true }, take: 2 }),
    tx.protectedCollabAward.findFirst({ where: {
      projectId: a.projectId, campaignId: { not: c.id },
      OR: [{ userId: entry.userId }, { discordAccountId: entry.discordAccountId },
        ...(wallet === "verified" && entry.walletProof ? [{ address: entry.walletProof.address }] : [])],
    }, select: { entryId: true } }),
    tx.collabInsider.findUnique({ where: { projectId_userId: { projectId: a.projectId, userId: entry.userId } } }),
  ]);
  const identityCurrent = Boolean(user?.status === "ACTIVE" && !user.deletedAt && socials.length === 1 &&
    socials[0]?.providerAccountId === entry.discordAccountId && !insider &&
    a.proposedById !== entry.userId && a.community?.representativeId !== entry.userId);
  // Registered user/Discord/wallet uniqueness is guaranteed by existing protected
  // entry/proof constraints and project locking. Prior project awards are also unique.
  // A missing proof cannot establish wallet-level uniqueness. Do not infer sybil intent.
  const provenance = (source: string, version = COLLECTOR_EVIDENCE_VERSION) => ({
    source, version, observedAt: now.toISOString(), expiresAt: expiry.toISOString(),
  });
  const evidence: CollectorEvidenceBundle = {
    walletOwnership: { ...provenance("protected-wallet-proof"), state: identityCurrent ? wallet : "unavailable" },
    duplicateEntry: { ...provenance("protected-entry-and-award-constraints"), state: previousAward ? "prior_project_award" : identityCurrent && wallet === "verified" ? "no_confirmed_abuse" : "unavailable" },
    // Honest absence, not a simulated verifier or a clearance result.
    humanity: { ...provenance("unconfigured", "none"), state: "unavailable" },
    automationAbuse: { ...provenance("unconfigured", "none"), state: "unavailable" },
  };
  const decision = evaluateFreshCollectorEvidence(ctx.config.policy, evidence, now);
  if (new Date() >= expiry) fail(409, "COLLECTOR_ASSESSMENT_STALE");
  return { evidence, decision, observedAt: now, expiresAt: expiry };
}
type Assessment = Awaited<ReturnType<typeof assess>>;

async function persist(tx: Tx, ctx: Context, entry: Entry, result: Assessment, actorId: string) {
  const { decision, evidence, observedAt, expiresAt } = result;
  const status = decision.status === "eligible" ? "ELIGIBLE" : decision.status === "ineligible" ? "INELIGIBLE" : "PENDING_REVIEW";
  const row = await tx.collectorAssessment.create({ data: { entryId: entry.id, campaignId: ctx.campaign.id,
    policyVersion: decision.policyVersion, policyHash: ctx.policyHash, status,
    reasons: [...decision.reasons], evidence, observedAt, expiresAt,
  } });
  await tx.auditLog.create({ data: { actorUserId: actorId, action: "ADMIN_ACTION", entityType: "CollectorAssessment",
    entityId: row.id, summary: "Advisory collector assessment recorded", after: { status, policyHash: ctx.policyHash, reasons: [...decision.reasons] },
    metadata: { campaignId: ctx.campaign.id, entryId: entry.id } } });
  return row.id;
}

function present(ctx: Context, entry: Entry, result: Assessment, assessmentId: string | null = null) {
  const appeal = entry.collectorAppeal;
  return { assessmentId, entryId: entry.id, campaignId: ctx.campaign.id, policyHash: ctx.policyHash,
    ...result, enforcementActive: false, reviewDeadline: ctx.campaign.closesAt,
    appeal: appeal ? { reason: appeal.reason, createdAt: appeal.createdAt, resolvedAt: appeal.resolvedAt,
      reviewReason: appeal.reviewReason } : null,
  };
}

export async function getMyCollectorEvidence(campaignId: string, actorId: string) {
  return prisma.$transaction(async tx => {
    await ownEntry(tx, campaignId, actorId);
    const ctx = await context(tx, campaignId);
    const entry = await ownEntry(tx, campaignId, actorId);
    return present(ctx, entry, await assess(tx, ctx, entry));
  });
}

export async function refreshMyCollectorEvidence(campaignId: string, actorId: string) {
  return prisma.$transaction(async tx => {
    // Re-read entry after acquiring the shared project lock.
    await ownEntry(tx, campaignId, actorId);
    const ctx = await context(tx, campaignId);
    const entry = await ownEntry(tx, campaignId, actorId);
    const prior = await tx.collectorAssessment.findFirst({ where: { entryId: entry.id }, orderBy: { observedAt: "desc" } });
    if (prior && Date.now() - prior.observedAt.getTime() < 30_000) fail(429, "COLLECTOR_REFRESH_TOO_SOON");
    const result = await assess(tx, ctx, entry);
    return present(ctx, entry, result, await persist(tx, ctx, entry, result, actorId));
  });
}

export async function submitCollectorAppeal(campaignId: string, actorId: string, input: unknown) {
  const { reason } = collectorAppealInput.parse(input);
  return prisma.$transaction(async tx => {
    await ownEntry(tx, campaignId, actorId);
    const ctx = await context(tx, campaignId);
    const entry = await ownEntry(tx, campaignId, actorId);
    if (entry.collectorAppeal) fail(409, "COLLECTOR_APPEAL_ALREADY_SUBMITTED");
    const result = await assess(tx, ctx, entry);
    if (result.decision.status === "eligible") fail(409, "COLLECTOR_APPEAL_NOT_REQUIRED");
    const initialAssessmentId = await persist(tx, ctx, entry, result, actorId);
    const createdAt = new Date();
    if (createdAt >= ctx.campaign.closesAt) fail(409,"COLLECTOR_REVIEW_WINDOW_CLOSED");
    const appeal = await tx.collectorAppeal.create({ data: { entryId: entry.id, campaignId, initialAssessmentId, reason, createdAt } });
    await tx.auditLog.create({ data: { actorUserId: actorId, action: "ADMIN_ACTION", entityType: "CollectorAppeal", entityId: entry.id,
      summary: "Collector requested review", metadata: { campaignId, initialAssessmentId } } });
    return present(ctx, { ...entry, collectorAppeal: appeal }, result, initialAssessmentId);
  });
}

export async function listCollectorAppeals(campaignId: string, actorId: string) {
  return prisma.$transaction(async tx => {
    await requireApprovedReviewer(tx, actorId);
    const ctx = await context(tx, campaignId);
    await requireIndependentReviewer(tx, ctx, actorId);
    const rows = await tx.collectorAppeal.findMany({ where: { campaignId, resolvedAt: null }, orderBy: [{ createdAt: "asc" }, { entryId: "asc" }], take: 101,
      select: { entryId: true, reason: true, createdAt: true, initialAssessment: { select: { id: true, status: true, reasons: true, observedAt: true, expiresAt: true } } },
    });
    return { appeals: rows.slice(0, 100), truncated: rows.length > 100, reviewDeadline: ctx.campaign.closesAt };
  });
}

export async function resolveCollectorAppeal(campaignId: string, entryId: string, actorId: string, input: unknown) {
  const { reason } = collectorReviewInput.parse(input);
  return prisma.$transaction(async tx => {
    const ctx = await context(tx, campaignId);
    await requireIndependentReviewer(tx, ctx, actorId);
    const entry = await tx.protectedCollabEntry.findUnique({ where: { id_campaignId: { id: entryId, campaignId } }, include: includeEntry });
    if (!entry?.collectorAppeal) fail(404, "COLLECTOR_APPEAL_NOT_FOUND");
    if (entry.userId === actorId) fail(403, "COLLECTOR_REVIEWER_CONFLICT");
    if (entry.collectorAppeal.resolvedAt) fail(409, "COLLECTOR_APPEAL_ALREADY_REVIEWED");
    // Reviewer supplies a rationale, never a verdict or evidence flag. The
    // decision is freshly recomputed from server evidence. A recheck can remain pending.
    const result = await assess(tx, ctx, entry);
    const resolutionAssessmentId = await persist(tx, ctx, entry, result, actorId);
    const resolvedAt = new Date();
    if (resolvedAt >= ctx.campaign.closesAt) fail(409,"COLLECTOR_REVIEW_WINDOW_CLOSED");
    const appeal = await tx.collectorAppeal.update({ where: { entryId }, data: {
      resolutionAssessmentId, reviewedById: actorId, reviewReason: reason, resolvedAt,
    } });
    await tx.auditLog.create({ data: { actorUserId: actorId, action: "ADMIN_ACTION", entityType: "CollectorAppeal", entityId: entry.id,
      summary: "Collector appeal rechecked and resolved", after: { decision: result.decision.status, resolutionAssessmentId, reason },
      metadata: { campaignId, initialAssessmentId: entry.collectorAppeal.initialAssessmentId },
    } });
    return present(ctx, { ...entry, collectorAppeal: appeal }, result, resolutionAssessmentId);
  });
}

// Filter conflicts before grouping so even pending counts stay reviewer-only.
export async function listAppealCampaigns(actorId: string) {
  return prisma.$transaction(async tx => {
    await requireApprovedReviewer(tx, actorId);
    const now = new Date();
    const groups = await tx.collectorAppeal.groupBy({
      by: ["campaignId"],
      where: {
        resolvedAt: null,
        entry: { campaign: {
          status: "OPEN", opensAt: { lte: now }, closesAt: { gt: now }, drawSnapshot: null,
          collectorEligibilityPolicy: { enabled: true, lockedAt: { not: null }, allocationMode: "PROTECTED_COMMUNITY" },
          entries: { none: { userId: actorId } },
          agreement: {
            state: "RESERVED", proposedById: { not: actorId },
            community: { revokedAt: null, representativeId: { not: actorId } },
            workspace: {
              members: { none: { userId: actorId } },
              insiders: { none: { userId: actorId } },
            },
            OR: [
              { collectorTerms: { equals: Prisma.DbNull } },
              ...(collectorSchedulePreviewEnabled() ? [{ mintChain: null, mintAddress: null }] : []),
            ],
          },
        } },
      },
      _count: { _all: true },
      orderBy: [{ _min: { createdAt: "asc" } }, { campaignId: "asc" }],
      take: 100,
    });
    return { campaigns: groups.map(row => ({ campaignId: row.campaignId, pending: row._count._all })) };
  });
}
