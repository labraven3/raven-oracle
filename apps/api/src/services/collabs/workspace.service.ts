import { agreementAuthority, checkAuthority } from "./discord-authority.js";
import { sitePostConfig } from "../discord-site-message.js";
import type { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { applyAllocationAction } from "./allocation-policy.js";
import { collabTermsHash, independentPartner } from "./partner-policy.js";
import { PROTECTED_POLICY, campaignWindow } from "./protected-policy.js";
import { parseCollectorSchedule, scheduledTerms } from "./collector-schedule-policy.js";

type Tx = Prisma.TransactionClient;
type Role = "FOUNDER" | "CM" | "AUDITOR";
type Tier = "GTD" | "FCFS";
export class CollabError extends Error {
  constructor(public readonly status: number, public readonly code: string) { super(code); }
}
function fail(status: number, code: string): never { throw new CollabError(status, code); }

// One lock order for every write, including membership changes and reservations.
// Postgres READ COMMITTED re-reads the current state after the lock is acquired.
export async function lockProject(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Project" WHERE "id" = ${projectId}::uuid FOR UPDATE`;
  if (!rows.length) fail(404, "PROJECT_NOT_FOUND");
  const project = await tx.project.findUnique({ where: { id: projectId }, select: { status: true, category: true, deletedAt: true } });
  if (!project || project.deletedAt || project.status !== "APPROVED" || project.category !== "NFT") fail(409, "PROJECT_NOT_ELIGIBLE");
}
export async function activeUser(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true, deletedAt: true } });
  if (!user || user.deletedAt || user.status !== "ACTIVE") fail(403, "ACCOUNT_NOT_ACTIVE");
  return user;
}
export async function membership(tx: Tx, projectId: string, userId: string, allowed: readonly Role[]) {
  await activeUser(tx, userId);
  const member = await tx.collabMembership.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (!member || !allowed.includes(member.role)) fail(403, "COLLAB_FORBIDDEN");
  return member;
}
async function audit(tx: Tx, projectId: string, actorUserId: string, summary: string, metadata: Prisma.InputJsonObject) {
  await tx.auditLog.create({ data: { actorUserId, action: "ADMIN_ACTION", entityType: "CollabWorkspace", entityId: projectId, summary, metadata } });
}

export async function provisionWorkspace(projectId: string, founderId: string, adminId: string, verificationNote: string) {
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    const admin = await activeUser(tx, adminId);
    if (admin.role !== "ADMIN") fail(403, "ADMIN_REQUIRED");
    await activeUser(tx, founderId);
    if (await tx.collabWorkspace.findUnique({ where: { projectId } })) fail(409, "WORKSPACE_EXISTS");
    const workspace = await tx.collabWorkspace.create({ data: { projectId, members: { create: { userId: founderId, role: "FOUNDER" } } } });
    await audit(tx, projectId, adminId, "Verified founder workspace provisioned", { founderId, verificationNote });
    return workspace;
  });
}

export async function listWorkspaces(userId: string) {
  return prisma.collabMembership.findMany({ where: { userId, workspace: { project: { status: "APPROVED", category: "NFT", deletedAt: null } } }, select: { projectId: true, role: true, workspace: { select: { project: { select: { name: true } } } } }, orderBy: { createdAt: "desc" } });
}

export async function readWorkspace(projectId: string, userId: string) {
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    const member = await membership(tx, projectId, userId, ["FOUNDER", "CM", "AUDITOR"]);
    const [pools, agreements, members, mintTarget, offer, stateCounts, sealedAllowlist] = await Promise.all([
      tx.collabPool.findMany({ where: { projectId }, orderBy: { tier: "asc" } }),
      tx.collabAgreement.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: 100, include: { events: { orderBy: { createdAt: "asc" } }, acceptance: { select: { acceptedAt: true, termsHash: true } }, community: { select: { revokedAt: true } }, campaign: { select: { id: true, opensAt: true, closesAt: true, status: true, collectorEligibilityPolicy: { select: { policyHash:true, lockedAt:true } }, _count: { select: { entries: true } } } } } }),
      member.role === "FOUNDER" ? tx.collabMembership.findMany({ where: { projectId }, select: { userId: true, role: true, createdAt: true, user: { select: { username: true, displayName: true } } } }) : Promise.resolve([]),
      tx.collabMintTarget.findUnique({where:{projectId},select:{chain:true,address:true,reviewedAt:true}}),
      tx.collabOffer.findFirst({where:{projectId,closedAt:null}}),
      tx.collabAgreement.groupBy({by:["state"],where:{projectId},_count:{_all:true}}),
      tx.collabSealedAllowlist.findUnique({where:{projectId},select:{commitment:true,merkleRoot:true,entryCount:true,sealedAt:true}}),
    ]);
    return {
      role: member.role, pools, agreements, members, mintTarget, offer, stateCounts, sealedAllowlist,
      sitePosts: member.role !== "AUDITOR" && Boolean(sitePostConfig()?.projects.includes(projectId)),
      collectorPreviewEnabled: member.role === "FOUNDER" && !mintTarget && !sealedAllowlist && collectorSchedulePreviewEnabled(),
    };
  });
}

// Call only under the project lock. A matching aggregate balance alone does not
// authorize spending another campaign's reservation.
export async function assertPoolLedger(tx: Tx, projectId: string, tier: Tier,
    pool: { total:number; reserved:number; distributed:number }, agreementId: string, reserved: number) {
  const events = await tx.collabLedgerEvent.findMany({ where: { agreementId, tier, agreement: { projectId } } });
  if (reserved ? events.length !== 1 || events[0]?.action !== "RESERVE" || events[0].count !== reserved : events.length !== 0)
    fail(409, "RESERVATION_MISMATCH");
  const totals = await tx.collabLedgerEvent.groupBy({ by: ["action"], where: { tier, agreement: { projectId } }, _sum:{ count:true } });
  const sum = (action:string) => totals.find(row => row.action === action)?._sum.count ?? 0;
  if (pool.reserved < 0 || pool.distributed < 0 || pool.reserved + pool.distributed > pool.total ||
      pool.reserved !== sum("RESERVE") - sum("RELEASE") - sum("DISTRIBUTE") ||
      pool.distributed !== sum("DISTRIBUTE") ||
      pool.distributed !== await tx.protectedCollabAward.count({ where: { projectId, tier } }))
    fail(409, "LEDGER_BALANCE_MISMATCH");
}

export async function initializePools(projectId: string, actorId: string, gtd: number, fcfs: number) {
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    await membership(tx, projectId, actorId, ["FOUNDER"]);
    if (await tx.collabPool.count({ where: { projectId } })) fail(409, "BUDGET_ALREADY_INITIALIZED");
    await tx.collabPool.createMany({ data: [{ projectId, tier: "GTD", total: gtd }, { projectId, tier: "FCFS", total: fcfs }] });
    await audit(tx, projectId, actorId, "Founder initialized collaboration budgets", { gtd, fcfs });
    return tx.collabPool.findMany({ where: { projectId } });
  });
}

export async function changeMember(projectId: string, actorId: string, userId: string, role: "CM" | "AUDITOR" | null) {
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    await membership(tx, projectId, actorId, ["FOUNDER"]);
    const key = { projectId_userId: { projectId, userId } };
    const existing = await tx.collabMembership.findUnique({ where: key });
    if (existing?.role === "FOUNDER") fail(403, "FOUNDER_ROLE_LOCKED");
    if (role) {
      await activeUser(tx, userId);
      if(!existing && await tx.protectedCollabCampaign.findFirst({where:{status:"OPEN",agreement:{projectId,state:"RESERVED"}},select:{id:true}})) fail(409,"NEW_TEAM_MEMBERS_LOCKED_DURING_CAMPAIGNS");
      if (await tx.collabAgreement.findFirst({ where: { projectId, state: { not: "CANCELLED" }, community: { representativeId: userId } }, select: { id: true } })) fail(409, "PARTNER_PROJECT_ROLE_CONFLICT");
      await tx.collabMembership.upsert({ where: key, create: { projectId, userId, role }, update: { role } });
    } else if (existing) {
      await tx.collabMembership.delete({ where: key });
    }
    await audit(tx, projectId, actorId, "Collaboration membership changed", { userId, previousRole: existing?.role ?? null, role });
    return { userId, role };
  });
}

// All agreement paths acquire the project lock before the community lock.
export async function lockCommunity(tx: Tx, communityId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "CollabCommunity" WHERE "id" = ${communityId}::uuid FOR UPDATE`;
  if (!rows.length) fail(404, "COMMUNITY_NOT_FOUND");
  const community = await tx.collabCommunity.findUnique({ where: { id: communityId } });
  if (!community || community.revokedAt) fail(409, "COMMUNITY_NOT_VERIFIED");
  await activeUser(tx, community.representativeId);
  const social = await tx.socialAccount.findFirst({ where: { userId: community.representativeId, provider: "DISCORD", providerAccountId: community.representativeDiscordId, isActive: true, disconnectedAt: null, accessTokenEncrypted: {not:null} } });
  if (!social) fail(409, "COMMUNITY_REPRESENTATIVE_DISCONNECTED");
  return community;
}
export async function ensureIndependentPartner(tx: Tx, projectId: string, proposerId: string, representativeId: string) {
  const member = await tx.collabInsider.findUnique({ where: { projectId_userId: { projectId, userId: representativeId } } });
  if (!independentPartner(proposerId, representativeId, Boolean(member))) fail(409, "PARTNER_PROJECT_ROLE_CONFLICT");
}

export function collectorSchedulePreviewEnabled() {
  // Advisory receipt support alone does not authorize live campaigns.
  // Keep the preview isolated from live workers and production.
  return env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED === "true" && env.NODE_ENV !== "production" && env.COLLAB_SNAPSHOT_ENABLED !== "true" && env.COLLAB_EVIDENCE_ENABLED !== "true" && env.COLLAB_SETTLEMENT_ENABLED !== "true";
}
// Preview agreements must remain unbound so they always have a safe release
// path. Checked again under the project lock on each participating write.
export function requireCollectorPreview(a: { collectorTerms: unknown; mintChain: string | null; mintAddress: string | null }) {
  if (a.collectorTerms == null) return;
  if (!collectorSchedulePreviewEnabled()) fail(503,"COLLECTOR_SCHEDULE_PREVIEW_DISABLED");
  if (a.mintChain || a.mintAddress) fail(409,"COLLECTOR_PREVIEW_REQUIRES_UNBOUND_PROJECT");
}
type Proposal = { requestId: string; communityId: string; gtd: number; fcfs: number; collector?: unknown };
export async function propose(projectId: string, actorId: string, input: Proposal) {
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    const proposer = await membership(tx, projectId, actorId, input.collector === undefined ? ["FOUNDER", "CM"] : ["FOUNDER"]);
    let schedule = null;
    if (input.collector !== undefined) {
      try { schedule = parseCollectorSchedule(input.collector); } catch { fail(400,"INVALID_COLLECTOR_SCHEDULE"); }
    }
    if(await tx.collabSealedAllowlist.findUnique({where:{projectId}}))fail(409,"ALLOWLIST_SEALED");
    const old = await tx.collabAgreement.findUnique({ where: { projectId_requestId: { projectId, requestId: input.requestId } } });
    if (old) {
      if (old.proposedById !== actorId || old.communityId !== input.communityId || old.gtd !== input.gtd || old.fcfs !== input.fcfs || JSON.stringify(scheduledTerms(old.collectorTerms)) !== JSON.stringify(schedule)) fail(409, "REQUEST_ID_CONFLICT");
      return old;
    }
    if (proposer.role === "CM") {
      const budgets = await tx.collabPool.findMany({ where: { projectId } });
      if (budgets.length !== 2) fail(409, "BUDGET_NOT_INITIALIZED");
      for (const p of budgets) {
        if ((p.tier === "GTD" ? input.gtd : input.fcfs) > p.total - p.reserved - p.distributed)
          fail(409, "INSUFFICIENT_AVAILABLE_SPOTS");
      }
    }
    if (schedule && !collectorSchedulePreviewEnabled()) fail(503,"COLLECTOR_SCHEDULE_PREVIEW_DISABLED");
    if (schedule && Date.parse(schedule.opensAt) <= Date.now()) fail(409,"COLLECTOR_OPENING_PASSED");
    const community = await lockCommunity(tx, input.communityId);
    await ensureIndependentPartner(tx, projectId, actorId, community.representativeId);
    const target=await tx.collabMintTarget.findUnique({where:{projectId}});
    if (schedule && target) fail(409,"COLLECTOR_PREVIEW_REQUIRES_UNBOUND_PROJECT");
    const created = await tx.collabAgreement.create({ data: { projectId, proposedById: actorId, requestId:input.requestId, communityId:input.communityId, gtd:input.gtd, fcfs:input.fcfs, ...(schedule ? {collectorTerms:schedule} : {}), communityName: community.name, communityUrl: community.officialUrl, campaignPolicy: PROTECTED_POLICY, mintChain:target?.chain??null, mintAddress:target?.address??null } });
    await audit(tx, projectId, actorId, "Verified community collaboration proposed", { agreementId: created.id, communityId: community.id, termsHash: collabTermsHash(created) });
    return created;
  });
}

export function autoApprovalEnabled(){return env.COLLAB_PLANNING_ENABLED==="true"&&env.COLLAB_SNAPSHOT_ENABLED==="true"&&env.COLLAB_EVIDENCE_ENABLED==="true"&&env.COLLAB_SETTLEMENT_ENABLED==="true"&&env.COLLAB_AUTO_APPROVAL_ENABLED==="true"&&Boolean(env.COLLAB_WITNESS_URL?.startsWith("https://")&&env.COLLAB_WITNESS_PUBLIC_KEY);}
export async function decide(projectId: string, agreementId: string, actorId: string, decision: "RESERVE" | "CANCEL", automatic=false) {
  if(automatic&&(!autoApprovalEnabled()||decision!=="RESERVE"))fail(503,"AUTO_APPROVAL_DISABLED");
  const proof = decision === "RESERVE" && env.RAVEN_STAGING_MODE === "true"
    ? await membership(prisma, projectId, actorId, ["FOUNDER"]).then(() => agreementAuthority(projectId, agreementId)) : null;
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    await membership(tx, projectId, actorId, ["FOUNDER"]);
    const agreement = await tx.collabAgreement.findFirst({ where: { id: agreementId, projectId } });
    if (!agreement) fail(404, "AGREEMENT_NOT_FOUND");
    const schedule = scheduledTerms(agreement.collectorTerms);
    if (decision === "RESERVE") {
      if(await tx.collabSealedAllowlist.findUnique({where:{projectId}}))fail(409,"ALLOWLIST_SEALED");
      if (!agreement.communityId) fail(409, "VERIFIED_COMMUNITY_REQUIRED");
      const community = await lockCommunity(tx, agreement.communityId);
      if (proof) await checkAuthority(tx, proof, community);
      await ensureIndependentPartner(tx, projectId, agreement.proposedById, community.representativeId);
      const acceptance = await tx.collabAcceptance.findUnique({ where: { agreementId } });
      if (!acceptance || acceptance.acceptedById !== community.representativeId || acceptance.termsHash !== collabTermsHash(agreement)) fail(409, "PARTNER_ACCEPTANCE_REQUIRED");
      if (agreement.state === "RESERVED") return agreement;
      requireCollectorPreview(agreement);
      if (schedule && await tx.collabMintTarget.findUnique({where:{projectId}})) fail(409,"COLLECTOR_PREVIEW_REQUIRES_UNBOUND_PROJECT");
      if (schedule && (automatic || Date.parse(schedule.opensAt) <= Date.now() || acceptance.acceptedAt >= new Date(schedule.opensAt))) fail(409,"COLLECTOR_OPENING_PASSED");
      if (agreement.campaignPolicy !== PROTECTED_POLICY) fail(409, "NEW_PROTECTED_TERMS_REQUIRED");
      const offer=agreement.offerId?await tx.collabOffer.findUnique({where:{id:agreement.offerId}}):null;
      if(automatic&&(!offer||offer.closedAt||offer.founderId!==actorId||offer.maxAutoCampaigns<=0||!agreement.mintChain||!agreement.mintAddress))fail(409,"AUTO_APPROVAL_NOT_AUTHORIZED");
      if(offer&&offer.maxAutoCampaigns>0){
        // Count every campaign ever created, even cancelled ones. Closing an offer stops automation.
        const used=await tx.protectedCollabCampaign.count({where:{agreement:{offerId:offer.id}}});
        if(used>=offer.maxAutoCampaigns)fail(409,"OFFER_CAMPAIGN_CAP_REACHED");
      }
      if(automatic&&offer){
        const next=await tx.collabAgreement.findFirst({where:{offerId:offer.id,state:"PROPOSED",acceptance:{isNot:null},community:{revokedAt:null}},orderBy:[{acceptance:{acceptedAt:"asc"}},{id:"asc"}],select:{id:true}});
        if(next?.id!==agreementId)fail(409,"EARLIER_ACCEPTED_APPLICATION_PENDING");
      }
    }
    if (agreement.state === "SETTLED") fail(409, "AGREEMENT_SETTLED");
    if (decision === "CANCEL" && agreement.state === "RESERVED" && agreement.mintChain) {
      const campaign=await tx.protectedCollabCampaign.findUnique({where:{agreementId}});
      if(campaign && (campaign.closesAt<=new Date() ||
          await tx.protectedCollabEntry.count({where:{campaignId:campaign.id}}) > 0 ||
          await tx.protectedDrawSnapshot.findUnique({where:{campaignId:campaign.id}}))) fail(409,"BOUND_CAMPAIGN_CANCELLATION_LOCKED");
    }
    if (decision === "CANCEL" && agreement.state === "CANCELLED") return agreement;
    if (agreement.state === "CANCELLED") fail(409, "AGREEMENT_CANCELLED");
    // Reservation requires independent acceptance; it still does not grant mint rights.
    if (decision === "RESERVE" || agreement.state === "RESERVED") {
      const action = decision === "RESERVE" ? "RESERVE" : "RELEASE";
      const quantities: Array<[Tier, number]> = [["GTD", agreement.gtd], ["FCFS", agreement.fcfs]];
      for (const [tier, count] of quantities) {
        const where = { projectId_tier: { projectId, tier } };
        const pool = await tx.collabPool.findUnique({ where });
        if (!pool) fail(409, "BUDGET_NOT_INITIALIZED");
        await assertPoolLedger(tx, projectId, tier, pool, agreementId, action === "RESERVE" ? 0 : count);
        if (!count) continue;
        let next;
        try {
          next = applyAllocationAction({ kind: tier, total: pool.total, reserved: pool.reserved, distributed: pool.distributed }, action, count, action === "RESERVE" && !automatic ? "FOUNDER" : "SYSTEM");
        } catch (error) {
          if (error instanceof Error && error.message === "INSUFFICIENT_AVAILABLE_SPOTS") fail(409, error.message);
          throw error;
        }
        await tx.collabPool.update({ where, data: { reserved: next.reserved } });
        await tx.collabLedgerEvent.create({ data: { agreementId, tier, action, count, actorUserId: automatic ? null : actorId } });
      }
    }
    const state = decision === "RESERVE" ? "RESERVED" : "CANCELLED";
    const updated = await tx.collabAgreement.update({ where: { id: agreementId }, data: { state } });
    if (decision === "RESERVE") {
      const lockedAt = new Date();
      const window = campaignWindow(schedule ? new Date(schedule.opensAt) : lockedAt);
      if (schedule && lockedAt >= window.opensAt) fail(409,"COLLECTOR_OPENING_PASSED");
      const campaign = await tx.protectedCollabCampaign.create({ data: { agreementId, termsHash: collabTermsHash(agreement), policyVersion: PROTECTED_POLICY, ...window } });
      if (schedule) {
        await tx.collectorEligibilityPolicy.create({data:{campaignId:campaign.id,...schedule.config,policyHash:schedule.policyHash,lockedAt}});
        await audit(tx,projectId,actorId,"Scheduled advisory collector policy locked with accepted terms",{campaignId:campaign.id,policyHash:schedule.policyHash,termsHash:campaign.termsHash,opensAt:schedule.opensAt});
      }
    } else {
      await tx.protectedCollabCampaign.updateMany({ where: { agreementId, status: "OPEN" }, data: { status: "CANCELLED" } });
    }
    await audit(tx, projectId, actorId, automatic?"System reserved under founder-authorized offer cap":"Collaboration planning state changed", { agreementId, before: agreement.state, after: state, execution:automatic?"SYSTEM":"FOUNDER", authorizationFounderId:actorId });
    return updated;
  }, { maxWait: 10000, timeout: 20000 });
}
