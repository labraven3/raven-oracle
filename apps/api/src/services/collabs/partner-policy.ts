import { createHash } from "node:crypto";
import { scheduledTerms } from "./collector-schedule-policy.js";

type Terms = { id: string; projectId: string; proposedById: string; communityId: string | null; communityName: string; communityUrl: string; gtd: number; fcfs: number; campaignPolicy?: string | null; mintChain?: string | null; mintAddress?: string | null; offerId?:string|null; collectorTerms?: unknown };
export function collabTermsHash(t: Terms): string {
  const terms = [t.id, t.projectId, t.proposedById, t.communityId, t.communityName, t.communityUrl, t.gtd, t.fcfs];
  if (Boolean(t.mintChain) !== Boolean(t.mintAddress)) throw new Error("INVALID_MINT_TARGET");
  const payload = t.offerId ? ["raven-collab-terms-v4",...terms,t.campaignPolicy,t.mintChain,t.mintAddress,t.offerId] : t.mintChain ? ["raven-collab-terms-v3", ...terms, t.campaignPolicy, t.mintChain, t.mintAddress] : t.campaignPolicy ? ["raven-collab-terms-v2", ...terms, t.campaignPolicy] : ["raven-collab-terms-v1", ...terms];
  const schedule = scheduledTerms(t.collectorTerms);
  if (schedule && (!t.campaignPolicy || t.offerId)) throw new Error("INVALID_COLLECTOR_SCHEDULE");
  return createHash("sha256").update(JSON.stringify(schedule ? ["raven-collab-terms-v5", payload, schedule.opensAt, schedule.policyHash, schedule.mode] : payload)).digest("hex");
}
export function independentPartner(proposerId: string, representativeId: string, hasProjectRole: boolean): boolean {
  return proposerId !== representativeId && !hasProjectRole;
}
