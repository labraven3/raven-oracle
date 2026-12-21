import { agreementAuthority, proveAuthority, checkAuthority } from "./discord-authority.js";
import { prisma } from "../../lib/prisma.js";
import { requireCollectorPreview, CollabError, lockProject, activeUser, lockCommunity, ensureIndependentPartner } from "./workspace.service.js";
import { collabTermsHash } from "./partner-policy.js";
import { scheduledTerms } from "./collector-schedule-policy.js";

function fail(status: number, code: string): never { throw new CollabError(status, code); }
type VerifyInput = { name: string; officialUrl: string; discordGuildId: string; representativeId: string; verificationNote: string };
export async function verifyCommunity(adminId: string, input: VerifyInput) {
  if ((await activeUser(prisma, adminId)).role !== "ADMIN") fail(403, "ADMIN_REQUIRED");
  if (adminId === input.representativeId) fail(403, "SELF_VERIFICATION_FORBIDDEN");
  await activeUser(prisma, input.representativeId);
  const proof = await proveAuthority(input.representativeId, input.discordGuildId);
  return prisma.$transaction(async tx => {
    const admin = await activeUser(tx, adminId);
    if (admin.role !== "ADMIN") fail(403, "ADMIN_REQUIRED");
    if (adminId === input.representativeId) fail(403, "SELF_VERIFICATION_FORBIDDEN");
    await activeUser(tx, input.representativeId);
    const linked = await tx.socialAccount.findMany({ where: { userId: input.representativeId, provider: "DISCORD", isActive: true, disconnectedAt: null, accessTokenEncrypted: { not: null } }, select: { providerAccountId: true }, take: 2 });
    if (linked.length !== 1 || !linked[0]) fail(409, "ONE_LINKED_DISCORD_ACCOUNT_REQUIRED");
    await checkAuthority(tx, proof, { ...input, representativeDiscordId: linked[0].providerAccountId });
    const existing = await tx.collabCommunity.findUnique({ where: { discordGuildId: input.discordGuildId } });
    if (existing) fail(409, "DISCORD_COMMUNITY_ALREADY_REGISTERED");
    const community = await tx.collabCommunity.create({ data: { name: input.name, officialUrl: input.officialUrl, discordGuildId: input.discordGuildId, representativeId: input.representativeId, representativeDiscordId: linked[0].providerAccountId } });
    await tx.auditLog.create({ data: { actorUserId: adminId, action: "ADMIN_ACTION", entityType: "CollabCommunity", entityId: community.id, summary: "Discord community authority verified", metadata: { authority: proof.authority, checkedAt: proof.checkedAt.toISOString(), channelId: proof.channelId, verificationNote: input.verificationNote, discordGuildId: input.discordGuildId, representativeId: input.representativeId } } });
    return { id: community.id, name: community.name };
  });
}
export async function revokeCommunity(adminId: string, communityId: string, reason: string) {
  return prisma.$transaction(async tx => {
    const admin = await activeUser(tx, adminId);
    if (admin.role !== "ADMIN") fail(403, "ADMIN_REQUIRED");
    const rows = await tx.$queryRaw<Array<{id:string}>>`SELECT "id" FROM "CollabCommunity" WHERE "id" = ${communityId}::uuid FOR UPDATE`;
    if (!rows.length) fail(404, "COMMUNITY_NOT_FOUND");
    const changed = await tx.collabCommunity.updateMany({ where: { id: communityId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (changed.count) await tx.auditLog.create({ data: { actorUserId: adminId, action: "ADMIN_ACTION", entityType: "CollabCommunity", entityId: communityId, summary: "Community verification revoked", metadata: { reason } } });
    return { id: communityId, revoked: true };
  });
}
export async function directory(query: string) {
  return prisma.collabCommunity.findMany({ where: { revokedAt: null, representative: { status: "ACTIVE", deletedAt: null }, ...(query ? { name: { contains: query, mode: "insensitive" } } : {}) }, select: { id: true, name: true, officialUrl: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 100 });
}
export async function partnerInbox(userId: string) {
  const agreements = await prisma.collabAgreement.findMany({
    where: { community: { representativeId: userId, revokedAt: null }, workspace: { project: { status: "APPROVED", category: "NFT", deletedAt: null } } },
    select: { id: true, projectId: true, proposedById: true, communityId: true, communityName: true, communityUrl: true, gtd: true, fcfs: true, campaignPolicy: true, mintChain:true, mintAddress:true, offerId:true, collectorTerms:true, state: true, acceptance: { select: { acceptedAt: true, termsHash: true } }, workspace: { select: { project: { select: { name: true } } } } },
    orderBy: { createdAt: "desc" }, take: 100,
  });
  return agreements.map(({proposedById, ...a}) => ({ ...a, termsHash: collabTermsHash({...a, proposedById}) }));
}
export async function acceptProposal(userId: string, projectId: string, agreementId: string, expectedHash: string) {
  const proof = await agreementAuthority(projectId, agreementId, userId);
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    await activeUser(tx, userId);
    const agreement = await tx.collabAgreement.findFirst({ where: { id: agreementId, projectId, community: { representativeId: userId } } });
    if (!agreement || !agreement.communityId) fail(404, "AGREEMENT_NOT_FOUND");
    const community = await lockCommunity(tx, agreement.communityId);
    if (proof) await checkAuthority(tx, proof, community);
    if (community.representativeId !== userId) fail(403, "PARTNER_REQUIRED");
    await ensureIndependentPartner(tx, projectId, agreement.proposedById, userId);
    requireCollectorPreview(agreement);
    const termsHash = collabTermsHash(agreement);
    if (expectedHash !== termsHash) fail(409, "TERMS_HASH_MISMATCH");
    if (agreement.state === "CANCELLED") fail(409, "AGREEMENT_CANCELLED");
    const old = await tx.collabAcceptance.findUnique({ where: { agreementId } });
    if (old) {
      if (old.acceptedById !== userId || old.termsHash !== termsHash) fail(409, "ACCEPTANCE_CONFLICT");
      return old;
    }
    if (agreement.state !== "PROPOSED") fail(409, "AGREEMENT_NOT_PROPOSED");
    const schedule = scheduledTerms(agreement.collectorTerms);
    if (schedule && Date.parse(schedule.opensAt) <= Date.now()) fail(409,"COLLECTOR_OPENING_PASSED");
    const accepted = await tx.collabAcceptance.create({ data: { agreementId, acceptedById: userId, termsHash } });
    await tx.auditLog.create({ data: { actorUserId: userId, action: "ADMIN_ACTION", entityType: "CollabWorkspace", entityId: projectId, summary: "Independent partner accepted exact terms", metadata: { agreementId, termsHash, communityId: community.id } } });
    return accepted;
  });
}
