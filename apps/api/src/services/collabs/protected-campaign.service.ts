import { discordGrant } from "../raffle-task-verification.service.js";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { collectorSchedulePreviewEnabled, requireCollectorPreview, CollabError, lockProject, activeUser, lockCommunity, ensureIndependentPartner } from "./workspace.service.js";
import { collabTermsHash } from "./partner-policy.js";
import { assertScheduledPolicy, scheduledTerms } from "./collector-schedule-policy.js";
import { PROTECTED_POLICY, campaignIsOpen, joinedBeforeCutoff, participantAllowed } from "./protected-policy.js";
type Tx = Prisma.TransactionClient;
function fail(status: number, code: string): never { throw new CollabError(status, code); }

async function linkedDiscord(tx: Tx, userId: string) {
  const accounts = await tx.socialAccount.findMany({ where: { userId, provider: "DISCORD", isActive: true, disconnectedAt: null, accessTokenEncrypted:{not:null} }, take: 2 });
  if (accounts.length !== 1 || !accounts[0] || !/^[0-9]{17,20}$/.test(accounts[0].providerAccountId)) fail(409, "ONE_LINKED_DISCORD_ACCOUNT_REQUIRED");
  return accounts[0];
}

// Only Discord's authenticated API is authoritative for guild membership.
// Do not fetch caller-supplied URLs, accept screenshots, or trust client flags.
async function guildMembership(guildId: string, discordId: string): Promise<Date> {
  if (!env.DISCORD_BOT_TOKEN) fail(503, "DISCORD_VERIFICATION_UNAVAILABLE");
  if (!/^[0-9]{17,20}$/.test(guildId)) fail(503, "DISCORD_VERIFICATION_UNAVAILABLE");
  let response: Response;
  try {
    response = await fetch("https://discord.com/api/v10/guilds/" + guildId + "/members/" + discordId, { headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN }, signal: AbortSignal.timeout(8000), redirect: "error" });
  } catch { fail(503, "DISCORD_VERIFICATION_UNAVAILABLE"); }
  if (response.status === 404) fail(403, "COMMUNITY_MEMBERSHIP_NOT_VERIFIED");
  if (!response.ok) fail(503, "DISCORD_VERIFICATION_UNAVAILABLE");
  const member = await response.json().catch(() => null) as { user?: { id?: string; bot?: boolean }; joined_at?: string; pending?: boolean } | null;
  const joinedAt = new Date(member?.joined_at ?? "");
  if (member?.user?.id !== discordId || member.user.bot || member.pending === true || !Number.isFinite(joinedAt.getTime()) || joinedAt > new Date()) fail(403, "COMMUNITY_MEMBERSHIP_NOT_VERIFIED");
  return joinedAt;
}

const publicSelect = {
  id: true, opensAt: true, closesAt: true, status: true, policyVersion: true, termsHash: true,
  agreement: { select: { projectId:true, gtd: true, fcfs: true, mintChain:true, mintAddress:true, collectorTerms:true, communityName: true, workspace: { select: { project: { select: { name: true } } } } } },
  _count: { select: { entries: true } },
} satisfies Prisma.ProtectedCollabCampaignSelect;

function previewFilter() {
  return collectorSchedulePreviewEnabled()
    ? { OR: [{collectorTerms:{equals:Prisma.DbNull}}, {mintChain:null,mintAddress:null}] }
    : { collectorTerms:{equals:Prisma.DbNull} };
}
const visibleWhere = { agreement: { state: "RESERVED" as const, community: { revokedAt: null }, workspace: { project: { status: "APPROVED" as const, category: "NFT" as const, deletedAt: null } } } };
export async function listProtectedCampaigns() {
  return prisma.protectedCollabCampaign.findMany({ where: { agreement:{...visibleWhere.agreement,...previewFilter()}, status: "OPEN", closesAt: { gt: new Date() } }, select: publicSelect, orderBy: [{ closesAt: "asc" }, { id: "asc" }], take: 100 });
}
export async function protectedCampaign(id: string, actorId: string) {
  const row = await prisma.protectedCollabCampaign.findFirst({ where: { id, agreement: {...visibleWhere.agreement,...previewFilter(),state:{in:["RESERVED","SETTLED"]}} }, select: { ...publicSelect, entries: { where: { userId: actorId }, select: { id: true, verifiedAt: true, walletProof: {select:{address:true,verifiedAt:true}},award:{select:{tier:true}} }, take: 1 } } });
  if (!row) fail(404, "CAMPAIGN_NOT_AVAILABLE");
  const {entries,...campaign}=row;
  return { ...campaign, entered: entries.length > 0, myEntryId: entries[0]?.id ?? null, walletProof: entries[0]?.walletProof ?? null,award:entries[0]?.award??null };
}
export async function registerProtectedInterest(id: string, actorId: string) {
  const pre = await prisma.protectedCollabCampaign.findFirst({ where: { id, ...visibleWhere, status: "OPEN" }, include: { agreement: { include: { community: true } } } });
  if (!pre || !pre.agreement.community) fail(404, "CAMPAIGN_NOT_AVAILABLE");
  requireCollectorPreview(pre.agreement);
  if (!campaignIsOpen(pre.opensAt, pre.closesAt, new Date())) fail(409, "CAMPAIGN_CLOSED");
  const account = await linkedDiscord(prisma, actorId);
  const discordId = account.providerAccountId;
  if (env.RAVEN_STAGING_MODE === "true") {
    try { await discordGrant(account); } catch { fail(409, "DISCORD_REAUTH_REQUIRED"); }
  }
  const joinedAt = await guildMembership(pre.agreement.community.discordGuildId, discordId);
  const verifiedAt = new Date();
  return prisma.$transaction(async tx => {
    // Use the same lock order as reservation/cancellation and partner acceptance.
    await lockProject(tx, pre.agreement.projectId);
    await activeUser(tx, actorId);
    const row = await tx.protectedCollabCampaign.findUnique({ where: { id }, include: { agreement: { include: { acceptance: true } }, collectorEligibilityPolicy:true } });
    if (!row || !row.agreement.communityId || row.status !== "OPEN" || row.agreement.state !== "RESERVED") fail(409, "CAMPAIGN_NOT_AVAILABLE");
    requireCollectorPreview(row.agreement);
    const community = await lockCommunity(tx, row.agreement.communityId);
    await ensureIndependentPartner(tx, row.agreement.projectId, row.agreement.proposedById, community.representativeId);
    if (row.policyVersion !== PROTECTED_POLICY || row.agreement.campaignPolicy !== PROTECTED_POLICY || row.termsHash !== collabTermsHash(row.agreement) || row.agreement.acceptance?.termsHash !== row.termsHash || row.agreement.acceptance?.acceptedById !== community.representativeId) fail(409, "INVALID_CAMPAIGN_TERMS");
    try { assertScheduledPolicy(row); } catch { fail(409,"INVALID_SCHEDULED_COLLECTOR_POLICY"); }
    await tx.$queryRaw`SELECT id FROM "SocialAccount" WHERE id = ${account.id}::uuid FOR SHARE`;
    const current = await linkedDiscord(tx, actorId);
    if (community.discordGuildId !== pre.agreement.community?.discordGuildId ||
        current.providerAccountId !== discordId || current.id !== account.id || +current.updatedAt !== +account.updatedAt) fail(409, "DISCORD_IDENTITY_CHANGED");
    const now = new Date();
    if (!campaignIsOpen(row.opensAt, row.closesAt, now) || now.getTime() - verifiedAt.getTime() > 30000) fail(409, "CAMPAIGN_CLOSED_OR_PROOF_STALE");
    if (!joinedBeforeCutoff(joinedAt, row.opensAt)) fail(403, "COMMUNITY_MEMBERSHIP_TOO_RECENT");
    const member = await tx.collabInsider.findUnique({ where: { projectId_userId: { projectId: row.agreement.projectId, userId: actorId } } });
    if (!participantAllowed(actorId, row.agreement.proposedById, community.representativeId, Boolean(member))) fail(403, "PROJECT_OR_PARTNER_INELIGIBLE");
    const old = await tx.protectedCollabEntry.findUnique({ where: { campaignId_userId: { campaignId: id, userId: actorId } } });
    if (old) {
      if (old.discordAccountId !== discordId) fail(409, "ENTRY_IDENTITY_LOCKED");
      return { id: old.id, verifiedAt: old.verifiedAt };
    }
    const duplicate = await tx.protectedCollabEntry.findUnique({ where: { campaignId_discordAccountId: { campaignId: id, discordAccountId: discordId } } });
    if (duplicate) fail(409, "DISCORD_ACCOUNT_ALREADY_ENTERED");
    const entry = await tx.protectedCollabEntry.create({ data: { campaignId: id, userId: actorId, discordAccountId: discordId, guildJoinedAt: joinedAt, verifiedAt }, select: { id: true, verifiedAt: true } });
    return entry;
  }, { maxWait: 10000, timeout: 20000 });
}

// Participant-owned historical projection. No global entries, signatures,
// Discord account identifiers or other people's wallet data are returned.
export async function myProtectedRegistrations(actorId: string, cursor?: string) {
 const anchor = cursor ? await prisma.protectedCollabEntry.findFirst({
   where: { id: cursor, userId: actorId }, select: { id: true, verifiedAt: true },
 }) : null;
 if (cursor && !anchor) fail(400, "INVALID_CURSOR");
 const rows=await prisma.protectedCollabEntry.findMany({
  where: {
    userId: actorId,
    ...(anchor ? { OR: [
      { verifiedAt: { lt: anchor.verifiedAt } },
      { verifiedAt: anchor.verifiedAt, id: { lt: anchor.id } },
    ] } : {}),
  },
  select:{id:true,verifiedAt:true,walletProof:{select:{address:true,verifiedAt:true}},award:{select:{tier:true}},
    collectorAppeal:{select:{createdAt:true,resolvedAt:true,reviewReason:true}},
    campaign:{select:{id:true,opensAt:true,closesAt:true,status:true,recovery:{select:{reason:true}},agreement:{select:{collectorTerms:true,projectId:true,communityName:true,mintChain:true,mintAddress:true,workspace:{select:{project:{select:{name:true,status:true,deletedAt:true,category:true}},sealedAllowlist:{select:{sealedAt:true}}}},community:{select:{revokedAt:true}}}}}}},
  orderBy:[{verifiedAt:"desc"},{id:"desc"}],take:101
 });
 const now=Date.now();
 const nextCursor = rows.length > 100 ? rows[99]?.id ?? null : null;
 return {truncated:nextCursor !== null, nextCursor, registrations:rows.slice(0,100).map(row=>{
  const c=row.campaign,a=c.agreement,p=a.workspace.project;
  const available=p.status==="APPROVED"&&p.category==="NFT"&&!p.deletedAt&&a.community!==null&&!a.community.revokedAt&&c.status!=="CANCELLED";
  const stage=c.recovery?"EXPIRED":c.status==="CANCELLED"?"CANCELLED":c.status==="SETTLED"?(row.award?"AWARDED":"NOT_AWARDED"):!available?"REVIEW_REQUIRED":now>=c.closesAt.getTime()?"AWAITING_SETTLEMENT":row.walletProof?"WALLET_VERIFIED":"WALLET_REQUIRED";
  const schedule=scheduledTerms(a.collectorTerms);
  const collector=schedule ? {
    policyHash:schedule.policyHash, requireHumanityProof:schedule.config.policy.requireHumanityProof,
    opensAt:c.opensAt, appeal:row.collectorAppeal, enforcementActive:false,
    canReview:collectorSchedulePreviewEnabled() && available && !a.mintChain && !a.mintAddress &&
      c.status==="OPEN" && now>=c.opensAt.getTime() && now<c.closesAt.getTime(),
  } : null;
  return {collector,entryId:row.id,registeredAt:row.verifiedAt,campaignId:c.id,projectId:a.projectId,projectName:p.name,communityName:a.communityName,mintChain:a.mintChain,mintAddress:a.mintAddress,closesAt:c.closesAt,stage,available,walletProof:row.walletProof,award:row.award,sealedAt:a.workspace.sealedAllowlist?.sealedAt??null,proofAvailable:Boolean(row.award&&a.workspace.sealedAllowlist&&p.status==="APPROVED"&&p.category==="NFT"&&!p.deletedAt)};
 })};
}
