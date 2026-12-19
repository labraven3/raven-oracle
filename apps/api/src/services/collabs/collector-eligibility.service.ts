import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import {
  assertCollectorEligibilityPolicyMutable,
  collectorEligibilityEnforcementActive,
  collectorEligibilityPolicyReady,
  hashCollectorEligibilityConfig,
  parseCollectorEligibilityConfig,
} from "./collector-eligibility-policy.js";
import { CollabError, lockProject, membership } from "./workspace.service.js";

type Tx = Prisma.TransactionClient;

async function campaignContext(tx: Tx, campaignId: string) {
  const campaign = await tx.protectedCollabCampaign.findUnique({
    where: { id: campaignId },
    select: {
      id: true,
      opensAt: true,
      closesAt: true,
      status: true,
      agreement: { select: { projectId: true, collectorTerms:true } },
      collectorEligibilityPolicy: true,
    },
  });
  if (!campaign) throw new CollabError(404, "CAMPAIGN_NOT_FOUND");
  return campaign;
}

function present(
  policy: {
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
  } | null,
) {
  if (!policy) return null;
  return {
    ...policy,
    policyReady: collectorEligibilityPolicyReady(policy),
    enforcementActive: collectorEligibilityEnforcementActive(policy),
  };
}

export async function getCollectorEligibilityPolicy(
  userId: string,
  campaignId: string,
) {
  return prisma.$transaction(async (tx) => {
    const initial = await campaignContext(tx, campaignId);
    await lockProject(tx, initial.agreement.projectId);
    const campaign = await campaignContext(tx, campaignId);
    await membership(tx, campaign.agreement.projectId, userId, ["FOUNDER", "CM", "AUDITOR"]);
    return present(campaign.collectorEligibilityPolicy);
  });
}

export async function upsertCollectorEligibilityPolicy(
  userId: string,
  campaignId: string,
  input: unknown,
) {
  let config;
  try { config = parseCollectorEligibilityConfig(input); }
  catch { throw new CollabError(400, "INVALID_COLLECTOR_POLICY"); }
  const policyHash = hashCollectorEligibilityConfig(config);
  return prisma.$transaction(async (tx) => {
    const initial = await campaignContext(tx, campaignId);
    await lockProject(tx, initial.agreement.projectId);
    await tx.$queryRaw`SELECT id FROM "ProtectedCollabCampaign" WHERE id = ${campaignId}::uuid FOR UPDATE`;
    const campaign = await campaignContext(tx, campaignId);
    await membership(tx, campaign.agreement.projectId, userId, ["FOUNDER"]);
    const existing = campaign.collectorEligibilityPolicy;
    if (campaign.agreement.collectorTerms !== null || campaign.status !== "OPEN") throw new CollabError(409, "COLLECTOR_POLICY_IMMUTABLE");
    try {
      assertCollectorEligibilityPolicyMutable({
        lockedAt: existing?.lockedAt ?? null,
        campaignOpensAt: campaign.opensAt,
      });
    } catch {
      throw new CollabError(409, "COLLECTOR_POLICY_IMMUTABLE");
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
        ...(existing
          ? {
              before: {
                enabled: existing.enabled,
                allocationMode: existing.allocationMode,
                policyVersion: existing.policyVersion,
                policyHash: existing.policyHash,
              },
            }
          : {}),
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
    const initial = await campaignContext(tx, campaignId);
    await lockProject(tx, initial.agreement.projectId);
    await tx.$queryRaw`SELECT id FROM "ProtectedCollabCampaign" WHERE id = ${campaignId}::uuid FOR UPDATE`;
    const campaign = await campaignContext(tx, campaignId);
    await membership(tx, campaign.agreement.projectId, userId, ["FOUNDER"]);
    const existing = campaign.collectorEligibilityPolicy;
    if (!existing) throw new CollabError(404, "COLLECTOR_POLICY_NOT_FOUND");
    if (existing.lockedAt) return present(existing);
    if (campaign.agreement.collectorTerms !== null || campaign.status !== "OPEN" || new Date() >= campaign.opensAt) throw new CollabError(409, "COLLECTOR_POLICY_IMMUTABLE");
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
        after: {
          policyHash: policy.policyHash,
          lockedAt: policy.lockedAt?.toISOString() ?? null,
        },
        metadata: { campaignId },
      },
    });
    return present(policy);
  });
}
