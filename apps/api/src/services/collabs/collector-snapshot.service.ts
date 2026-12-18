import type { Prisma } from "@prisma/client";
import { assertScheduledPolicy } from "./collector-schedule-policy.js";
import { buildCollectorCommitment, canonicalCollectorJson, type CollectorCommitment } from "./collector-snapshot-policy.js";
import { CollabError } from "./workspace.service.js";
import type { PublicCandidate } from "./snapshot-policy.js";

export async function frozenCollectorCommitment(tx: Prisma.TransactionClient,campaign: Parameters<typeof assertScheduledPolicy>[0] & {id:string},candidates:readonly PublicCandidate[],stored?:unknown):Promise<CollectorCommitment|null> {
  let schedule;
  try { schedule=assertScheduledPolicy(campaign); } catch { throw new CollabError(409,"INVALID_SCHEDULED_COLLECTOR_POLICY"); }
  if (!schedule) {
    if (stored != null) throw new CollabError(409,"COLLECTOR_COMMITMENT_MISMATCH");
    return null;
  }
  const rows=await tx.protectedCollabEntry.findMany({
    where:{campaignId:campaign.id,id:{in:candidates.map(c=>c.id)}},
    select:{id:true,collectorAssessments:{where:{observedAt:{lt:campaign.closesAt}},orderBy:[{observedAt:"desc"},{id:"asc"}],take:1},
      collectorAppeal:{select:{createdAt:true,resolvedAt:true,resolutionAssessmentId:true}}}
  });
  if (rows.length!==candidates.length) throw new CollabError(409,"COLLECTOR_CANDIDATE_MISMATCH");
  const commitment=buildCollectorCommitment({config:schedule.config,policyHash:schedule.policyHash,opensAt:campaign.opensAt,closesAt:campaign.closesAt,entries:rows});
  // During draw/settlement independently reconstruct the exact frozen commitment.
  if (stored!==undefined && canonicalCollectorJson(commitment)!==canonicalCollectorJson(stored)) throw new CollabError(409,"COLLECTOR_COMMITMENT_MISMATCH");
  return commitment;
}
