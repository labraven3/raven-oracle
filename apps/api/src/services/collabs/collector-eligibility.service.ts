import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import {
  assertCollectorEligibilityPolicyMutable,
  collectorEligibilityEnforcementActive,
  hashCollectorEligibilityConfig,
  parseCollectorEligibilityConfig,
} from "./collector-eligibility-policy.js";
import { CollabError } from "./workspace.service.js";

type Tx = Prisma.TransactionClient;

async function campaignContext(tx: Tx, campaignId: string) {
  const campaign = await tx.protectedCollabCampaign.findUnique({
    where: { id: campaignId },
    select: {
      id: true,
      opensAt: true,
      closesAt: true,
      status: true,
      agreement: { select: { projectId: true } },
      collectorEligibilityPolicy: true,
    },
  });
  if (!campaign) throw new CollabError(404, "Protected campaign not found");
  return campaign;
}

async function requireMembership(
  tx: Tx,
  projectId: string,
  userId: string,
  roles?: readonly string[],
) {
  const member = await tx.collabProjectMember.findUnique({
    where: { projectId_userId: { projectId, userId } },
    select: { role: true },
  });
  if (!member || (roles && !roles.includes(member.role))) {
    throw new CollabError(403, "You do not have access to this campaign");
  }
  return member;
}

function present(policy: {
  id: string;
  campaignId: string;
  enabled: boolean;
  allocationMode: string;
  policyVersion: string;
  policy: unknown;
  policyHash: string;
  lockedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
} | null) {
  if (!policy) return null;
  return {
    ...policy,
    enforcementActive: collectorEligibilityEnforcementActive(policy),
  };
}

export async function getCollectorEligibilityPolicy(
  userId: string,
  campaignId: string,
) {
  return prisma.$transaction(async (tx) => {
    const campaign = await campaignContext(tx, campaignId);
    await requireMembership(tx, campaign.agreement.projectId, userId);
    return present(campaign.collectorEligibilityPolicy);
  });
}

export async function upsertCollectorEligibilityPolicy(
  userId: string,
  campaignId: string,
  input: unknown,
) {
  const config = parseCollectorEligibilityConfig(input);
  const policyHash = hashCollectorEligibilityConfig(config);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ProtectedCollabCampaign" WHERE id = ${campaignId}::uuid FOR UPDATE`;
    const campaign = await campaignContext(tx, campaignId);
    await requireMembership(tx, campaign.agreement.projectId, userId, [
      "FOUNDER",
    ]);
    const existing = campaign.collectorEligibilityPolicy;
    try {
      assertCollectorEligibilityPolicyMutable({
        lockedAt: existing?.lockedAt ?? null,
        campaignOpensAt: campaign.opensAt,
      });
    } catch (error) {
      throw new CollabError(
        409,
        error instanceof Error ? error.message : "Policy is immutable",
      );
    }
    const policy = await tx.collectorEligibilityPolicy.upsert({
      where: { campaignId },
      create: {
        campaignId,
        enabled: config.enabled,
        allocationMode: config.allocationMode,
        policyVersion: config.policyVersion,
        policy: config.policy,
        policyHash,
      },
      update: {
        enabled: config.enabled,
        allocationMode: config.allocationMode,
        policyVersion: config.policyVersion,
        policy: config.policy,
        policyHash,
      },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action: "ADMIN_ACTION",
        entityType: "CollectorEligibilityPolicy",
        entityId: policy.id,
        summary: existing
          ? "Collector eligibility policy updated"
          : "Collector eligibility policy created",
        before: existing
          ? {
              enabled: existing.enabled,
              allocationMode: existing.allocationMode,
              policyVersion: existing.policyVersion,
              policyHash: existing.policyHash,
            }
          : undefined,
        after: {
          enabled: policy.enabled,
          allocationMode: policy.allocationMode,
          policyVersion: policy.policyVersion,
          policyHash: policy.policyHash,
        },
        metadata: { campaignId },
      },
    });
    return present(policy);
  });
}

export async function lockCollectorEligibilityPolicy(
  userId: string,
  campaignId: string,
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "ProtectedCollabCampaign" WHERE id = ${campaignId}::uuid FOR UPDATE`;
    const campaign = await campaignContext(tx, campaignId);
    await requireMembership(tx, campaign.agreement.projectId, userId, [
      "FOUNDER",
    ]);
    const existing = campaign.collectorEligibilityPolicy;
    if (!existing) {
      throw new CollabError(404, "Collector eligibility policy not found");
    }
    if (existing.lockedAt) return present(existing);
    const policy = await tx.collectorEligibilityPolicy.update({
      where: { id: existing.id },
      data: { lockedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        actorUserId: userId,
        action: "ADMIN_ACTION",
        entityType: "CollectorEligibilityPolicy",
        entityId: policy.id,
        summary: "Collector eligibility policy locked",
        after: { policyHash: policy.policyHash, lockedAt: policy.lockedAt },
        metadata: { campaignId },
      },
    });
    return present(policy);
  });
}
