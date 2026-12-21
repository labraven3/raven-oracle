import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { CollabError } from "./workspace.service.js";
import { MAX_CANDIDATES } from "./snapshot-policy.js";

const ids = z.array(z.string().uuid()).max(MAX_CANDIDATES);

// Only the server can compare the three private identity fields. Reconstruct
// prior project awards using settlement's strict (close, campaign ID) order.
// Expose neither matching identity fields nor links to the earlier entries.
export async function assertPriorWinnerExclusions(campaignId: string, candidateIds: string[], recorded: unknown) {
  const supplied = ids.safeParse(recorded);
  if (!supplied.success) throw new CollabError(409,"INVALID_SETTLEMENT_EXCLUSIONS");
  const prior = await prisma.$queryRaw<Array<{id:string}>>`
    SELECT e.id FROM "ProtectedCollabEntry" e
    JOIN "ProtectedWalletProof" p ON p."entryId"=e.id AND p."campaignId"=e."campaignId"
    JOIN "ProtectedCollabCampaign" c ON c.id=e."campaignId"
    JOIN "CollabAgreement" a ON a.id=c."agreementId"
    WHERE c.id=${campaignId}::uuid AND EXISTS (
      SELECT 1 FROM "ProtectedCollabAward" w
      JOIN "ProtectedCollabCampaign" earlier ON earlier.id=w."campaignId"
      WHERE w."projectId"=a."projectId" AND (earlier."closesAt",earlier.id)<(c."closesAt",c.id)
      AND (w."userId"=e."userId" OR w."discordAccountId"=e."discordAccountId" OR w.address=p.address)
    )`;
  const previous = new Set(prior.map(row=>row.id));
  const expected = candidateIds.filter(id=>previous.has(id)).sort();
  if (expected.length!==supplied.data.length || expected.some((id,i)=>supplied.data[i]!==id))
    throw new CollabError(409,"INVALID_SETTLEMENT_EXCLUSIONS");
}
