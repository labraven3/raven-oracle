import { createHash } from "node:crypto";

type Terms = { id: string; projectId: string; proposedById: string; communityId: string | null; communityName: string; communityUrl: string; gtd: number; fcfs: number };
export function collabTermsHash(t: Terms): string {
  return createHash("sha256").update(JSON.stringify(["raven-collab-terms-v1", t.id, t.projectId, t.proposedById, t.communityId, t.communityName, t.communityUrl, t.gtd, t.fcfs])).digest("hex");
}
export function independentPartner(proposerId: string, representativeId: string, hasProjectRole: boolean): boolean {
  return proposerId !== representativeId && !hasProjectRole;
}
