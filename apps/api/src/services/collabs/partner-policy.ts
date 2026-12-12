import { createHash } from "node:crypto";

type Terms = { id: string; projectId: string; proposedById: string; communityId: string | null; communityName: string; communityUrl: string; gtd: number; fcfs: number; campaignPolicy?: string | null };
export function collabTermsHash(t: Terms): string {
  const terms = [t.id, t.projectId, t.proposedById, t.communityId, t.communityName, t.communityUrl, t.gtd, t.fcfs];
  const payload = t.campaignPolicy ? ["raven-collab-terms-v2", ...terms, t.campaignPolicy] : ["raven-collab-terms-v1", ...terms];
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
export function independentPartner(proposerId: string, representativeId: string, hasProjectRole: boolean): boolean {
  return proposerId !== representativeId && !hasProjectRole;
}
