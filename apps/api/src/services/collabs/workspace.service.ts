import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { applyAllocationAction } from "./allocation-policy.js";

type Tx = Prisma.TransactionClient;
type Role = "FOUNDER" | "CM" | "AUDITOR";
type Tier = "GTD" | "FCFS";
export class CollabError extends Error {
  constructor(public readonly status: number, public readonly code: string) { super(code); }
}
function fail(status: number, code: string): never { throw new CollabError(status, code); }

// One lock order for every write, including membership changes and reservations.
// Postgres READ COMMITTED re-reads the current state after the lock is acquired.
async function lockProject(tx: Tx, projectId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Project" WHERE "id" = ${projectId}::uuid FOR UPDATE`;
  if (!rows.length) fail(404, "PROJECT_NOT_FOUND");
  const project = await tx.project.findUnique({ where: { id: projectId }, select: { status: true, category: true, deletedAt: true } });
  if (!project || project.deletedAt || project.status !== "APPROVED" || project.category !== "NFT") fail(409, "PROJECT_NOT_ELIGIBLE");
}
async function activeUser(tx: Tx, userId: string) {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true, deletedAt: true } });
  if (!user || user.deletedAt || user.status !== "ACTIVE") fail(403, "ACCOUNT_NOT_ACTIVE");
  return user;
}
async function membership(tx: Tx, projectId: string, userId: string, allowed: readonly Role[]) {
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
    const [pools, agreements, members] = await Promise.all([
      tx.collabPool.findMany({ where: { projectId }, orderBy: { tier: "asc" } }),
      tx.collabAgreement.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, take: 100, include: { events: { orderBy: { createdAt: "asc" } } } }),
      member.role === "FOUNDER" ? tx.collabMembership.findMany({ where: { projectId }, select: { userId: true, role: true, createdAt: true } }) : Promise.resolve([]),
    ]);
    return { role: member.role, pools, agreements, members };
  });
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
      await tx.collabMembership.upsert({ where: key, create: { projectId, userId, role }, update: { role } });
    } else if (existing) {
      await tx.collabMembership.delete({ where: key });
    }
    await audit(tx, projectId, actorId, "Collaboration membership changed", { userId, previousRole: existing?.role ?? null, role });
    return { userId, role };
  });
}

type Proposal = { requestId: string; communityName: string; communityUrl: string; gtd: number; fcfs: number };
export async function propose(projectId: string, actorId: string, input: Proposal) {
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    await membership(tx, projectId, actorId, ["FOUNDER", "CM"]);
    const old = await tx.collabAgreement.findUnique({ where: { projectId_requestId: { projectId, requestId: input.requestId } } });
    if (old) {
      if (old.proposedById !== actorId || old.communityName !== input.communityName || old.communityUrl !== input.communityUrl || old.gtd !== input.gtd || old.fcfs !== input.fcfs) fail(409, "REQUEST_ID_CONFLICT");
      return old;
    }
    return tx.collabAgreement.create({ data: { projectId, proposedById: actorId, ...input } });
  });
}

export async function decide(projectId: string, agreementId: string, actorId: string, decision: "RESERVE" | "CANCEL") {
  return prisma.$transaction(async tx => {
    await lockProject(tx, projectId);
    await membership(tx, projectId, actorId, ["FOUNDER"]);
    const agreement = await tx.collabAgreement.findFirst({ where: { id: agreementId, projectId } });
    if (!agreement) fail(404, "AGREEMENT_NOT_FOUND");
    if (decision === "RESERVE" && agreement.state === "RESERVED") return agreement;
    if (decision === "CANCEL" && agreement.state === "CANCELLED") return agreement;
    if (agreement.state === "CANCELLED") fail(409, "AGREEMENT_CANCELLED");
    // These are internal budget reservations, not partner acceptance or grants.
    if (decision === "RESERVE" || agreement.state === "RESERVED") {
      const action = decision === "RESERVE" ? "RESERVE" : "RELEASE";
      const quantities: Array<[Tier, number]> = [["GTD", agreement.gtd], ["FCFS", agreement.fcfs]];
      for (const [tier, count] of quantities) {
        if (!count) continue;
        const where = { projectId_tier: { projectId, tier } };
        const pool = await tx.collabPool.findUnique({ where });
        if (!pool) fail(409, "BUDGET_NOT_INITIALIZED");
        let next;
        try {
          next = applyAllocationAction({ kind: tier, total: pool.total, reserved: pool.reserved, distributed: pool.distributed }, action, count, action === "RESERVE" ? "FOUNDER" : "SYSTEM");
        } catch (error) {
          if (error instanceof Error && error.message === "INSUFFICIENT_AVAILABLE_SPOTS") fail(409, error.message);
          throw error;
        }
        await tx.collabPool.update({ where, data: { reserved: next.reserved } });
        await tx.collabLedgerEvent.create({ data: { agreementId, tier, action, count, actorUserId: actorId } });
      }
    }
    const state = decision === "RESERVE" ? "RESERVED" : "CANCELLED";
    const updated = await tx.collabAgreement.update({ where: { id: agreementId }, data: { state } });
    await audit(tx, projectId, actorId, "Collaboration planning state changed", { agreementId, before: agreement.state, after: state });
    return updated;
  }, { maxWait: 10000, timeout: 20000 });
}
