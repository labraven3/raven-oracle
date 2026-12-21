import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { requireActiveAccount, requireAdminAuth, requireUserAuth } from "../middleware/auth.js";
import { CollabError, provisionWorkspace, listWorkspaces, readWorkspace, initializePools, changeMember, propose, decide } from "../services/collabs/workspace.service.js";
import { env } from "../config/env.js";
import { verifyCommunity, revokeCommunity, directory, partnerInbox, acceptProposal } from "../services/collabs/community.service.js";
import { listProtectedCampaigns, protectedCampaign, registerProtectedInterest, myProtectedRegistrations } from "../services/collabs/protected-campaign.service.js";

import { issueWalletChallenge, confirmWalletProof } from "../services/collabs/wallet-proof.service.js";

import { readPublicDrawReceipt,pendingWitnessReceipts } from "../services/collabs/snapshot.service.js";

import { reviewMintTarget } from "../services/collabs/mint-target.service.js";

import { founderAllowlist, founderCampaignWinners } from "../services/collabs/settlement.service.js";

import { publishOffer,closeOffer,browseOffers,applyOffer } from "../services/collabs/marketplace.service.js";

import { sealAllowlist,myMintProof } from "../services/collabs/mint-manifest.service.js";

import { inspectMintRoot } from "../services/collabs/mint-root.service.js";

import { discoverCommunities,prepareCollabDraft } from "../services/collabs/intelligence.service.js";

import { collabReadiness } from "../services/collabs/readiness.service.js";
import { getCollectorEligibilityPolicy, upsertCollectorEligibilityPolicy, lockCollectorEligibilityPolicy } from "../services/collabs/collector-eligibility.service.js";

import { getMyCollectorEvidence, refreshMyCollectorEvidence, submitCollectorAppeal, listCollectorAppeals, listAppealCampaigns, resolveCollectorAppeal } from "../services/collabs/collector-evidence.service.js";

const router = Router();
const adminRouter = Router();
// Prevent caching private workspace records or stale public draw receipts.
for(const r of [router,adminRouter])r.use((_req,res,next)=>{res.setHeader("Cache-Control","no-store");next();});
const uuid = z.string().uuid();
const amount = z.number().int().min(0).max(1000000);
const amounts = z.object({ gtd: amount, fcfs: amount }).strict().refine(v => v.gtd + v.fcfs > 0);
const proposal = z.object({
  requestId: uuid,
  communityId: uuid,
  gtd: amount, fcfs: amount,
  collector: z.object({opensAt:z.iso.datetime(),config:z.unknown()}).strict().optional(),
}).strict().refine(v => v.gtd + v.fcfs > 0);
function enabled(_req: Request, res: Response, next: NextFunction) {
  if (env.COLLAB_PLANNING_ENABLED !== "true") return res.status(404).json({ success: false, code: "COLLAB_NOT_AVAILABLE" });
  next();
}
function actor(req: Request): string {
  if (!req.userId) throw new CollabError(401, "AUTH_REQUIRED");
  return uuid.parse(req.userId);
}
const wrap = (handler: (req: Request) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try { res.json({ success: true, data: await handler(req) }); }
  catch (error) {
    if (error instanceof CollabError) { res.status(error.status).json({ success: false, code: error.code }); return; }
    if (error instanceof z.ZodError) { res.status(400).json({ success: false, code: "INVALID_INPUT" }); return; }
    next(error);
  }
};
// Public receipt: pseudonymous candidate IDs and salted commitments only.
router.get("/witness/pending",enabled,wrap(()=>pendingWitnessReceipts()));
router.get("/proofs/:campaignId", enabled, wrap(req => readPublicDrawReceipt(uuid.parse(req.params.campaignId))));
router.use(enabled, requireUserAuth, requireActiveAccount);
router.get("/my-registrations", wrap(req => myProtectedRegistrations(actor(req), uuid.optional().parse(req.query.cursor))));
router.get("/campaigns", wrap(() => listProtectedCampaigns()));
router.get("/campaigns/:campaignId", wrap(req => protectedCampaign(uuid.parse(req.params.campaignId), actor(req))));
router.post("/campaigns/:campaignId/register", wrap(req => {
  z.object({}).strict().parse(req.body ?? {});
  return registerProtectedInterest(uuid.parse(req.params.campaignId), actor(req));
}));
router.post("/campaigns/:campaignId/wallet/challenge", wrap(req => issueWalletChallenge(uuid.parse(req.params.campaignId), actor(req), z.object({address:z.string().trim().min(32).max(44)}).strict().parse(req.body).address)));
router.post("/campaigns/:campaignId/wallet/confirm", wrap(req => {
  const body=z.object({challengeId:uuid,signature:z.string().regex(/^(?:[a-f0-9]{128}|0x[a-f0-9]{130})$/)}).strict().parse(req.body);
  return confirmWalletProof(uuid.parse(req.params.campaignId),actor(req),body.challengeId,body.signature);
}));
// Advisory only; no changes to registration, wallet proof, draw or settlement.
router.get("/campaigns/:campaignId/collector-policy", wrap(req => getCollectorEligibilityPolicy(actor(req), uuid.parse(req.params.campaignId))));
router.put("/campaigns/:campaignId/collector-policy", wrap(req => upsertCollectorEligibilityPolicy(actor(req), uuid.parse(req.params.campaignId), req.body)));
router.post("/campaigns/:campaignId/collector-policy/lock", wrap(req => {
  z.object({}).strict().parse(req.body ?? {});
  return lockCollectorEligibilityPolicy(actor(req), uuid.parse(req.params.campaignId));
}));
router.get("/campaigns/:campaignId/collector-evidence", wrap(req => getMyCollectorEvidence(uuid.parse(req.params.campaignId), actor(req))));
router.post("/campaigns/:campaignId/collector-evidence/refresh", wrap(req => {
  z.object({}).strict().parse(req.body ?? {});
  return refreshMyCollectorEvidence(uuid.parse(req.params.campaignId), actor(req));
}));
router.post("/campaigns/:campaignId/collector-appeal", wrap(req => submitCollectorAppeal(uuid.parse(req.params.campaignId), actor(req), req.body)));
router.get("/communities", wrap(req => directory(z.string().trim().max(120).parse(req.query.q ?? ""))));
router.get("/partner/inbox", wrap(req => partnerInbox(actor(req))));
router.post("/partner/:projectId/:agreementId/accept", wrap(req => {
  const { termsHash } = z.object({ termsHash: z.string().regex(/^[0-9a-f]{64}$/) }).strict().parse(req.body);
  return acceptProposal(actor(req), uuid.parse(req.params.projectId), uuid.parse(req.params.agreementId), termsHash);
}));
router.get("/marketplace",wrap(req=>browseOffers(actor(req),z.string().trim().max(120).parse(req.query.q??""))));
router.post("/marketplace/:offerId/apply",wrap(req=>applyOffer(actor(req),uuid.parse(req.params.offerId),z.object({communityId:uuid}).strict().parse(req.body).communityId)));
router.post("/workspaces/:projectId/offers",wrap(req=>{const body=z.object({gtd:amount,fcfs:amount,maxAutoCampaigns:z.number().int().min(0).max(100).default(0)}).strict().refine(v=>v.gtd+v.fcfs>0).parse(req.body);return publishOffer(uuid.parse(req.params.projectId),actor(req),body.gtd,body.fcfs,body.maxAutoCampaigns);}));
router.post("/workspaces/:projectId/offers/:offerId/close",wrap(req=>{z.object({}).strict().parse(req.body??{});return closeOffer(uuid.parse(req.params.projectId),actor(req),uuid.parse(req.params.offerId));}));
router.get("/workspaces", wrap(req => listWorkspaces(actor(req))));
router.get("/awards/:projectId/proof",wrap(req=>myMintProof(uuid.parse(req.params.projectId),actor(req))));
router.post("/workspaces/:projectId/allowlist/seal",wrap(req=>{z.object({}).strict().parse(req.body??{});return sealAllowlist(uuid.parse(req.params.projectId),actor(req));}));
router.get("/workspaces/:projectId/intelligence",wrap(req=>{const q=z.object({q:z.string().trim().max(120).default(""),mode:z.enum(["new","returning","all"]).default("all"),gtd:z.coerce.number().int().min(0).max(1000000),fcfs:z.coerce.number().int().min(0).max(1000000)}).strict().refine(v=>v.gtd+v.fcfs>0).parse(req.query);return discoverCommunities(uuid.parse(req.params.projectId),actor(req),q);}));
router.post("/workspaces/:projectId/intelligence/draft",wrap(req=>{const body=z.object({communityId:uuid,gtd:amount,fcfs:amount,ai:z.boolean().default(false)}).strict().refine(v=>v.gtd+v.fcfs>0).parse(req.body);return prepareCollabDraft(uuid.parse(req.params.projectId),actor(req),body);}));
router.get("/workspaces/:projectId/mint-root",wrap(req=>inspectMintRoot(uuid.parse(req.params.projectId),actor(req))));
router.get("/workspaces/:projectId/campaigns/:campaignId/winners", wrap(req =>
  founderCampaignWinners(uuid.parse(req.params.projectId), uuid.parse(req.params.campaignId), actor(req),
    z.object({ cursor: uuid.optional() }).strict().parse(req.query).cursor)));
router.get("/workspaces/:projectId/allowlist",wrap(req=>founderAllowlist(uuid.parse(req.params.projectId),actor(req))));
router.get("/workspaces/:projectId", wrap(req => readWorkspace(uuid.parse(req.params.projectId), actor(req))));
router.post("/workspaces/:projectId/budget", wrap(req => {
  const { gtd, fcfs } = amounts.parse(req.body);
  return initializePools(uuid.parse(req.params.projectId), actor(req), gtd, fcfs);
}));
router.post("/workspaces/:projectId/members", wrap(req => {
  const data = z.object({ userId: uuid, role: z.enum(["CM", "AUDITOR"]) }).strict().parse(req.body);
  return changeMember(uuid.parse(req.params.projectId), actor(req), data.userId, data.role);
}));
router.delete("/workspaces/:projectId/members/:userId", wrap(req => changeMember(uuid.parse(req.params.projectId), actor(req), uuid.parse(req.params.userId), null)));
router.post("/workspaces/:projectId/proposals", wrap(req => propose(uuid.parse(req.params.projectId), actor(req), proposal.parse(req.body))));
router.post("/workspaces/:projectId/proposals/:agreementId/decision", wrap(req => {
  const { decision } = z.object({ decision: z.enum(["RESERVE", "CANCEL"]) }).strict().parse(req.body);
  return decide(uuid.parse(req.params.projectId), uuid.parse(req.params.agreementId), actor(req), decision);
}));
// The diagnostic endpoint remains available when planning is disabled.
adminRouter.get("/readiness",requireAdminAuth,wrap(req=>collabReadiness(actor(req))));
adminRouter.use(enabled, requireAdminAuth);
adminRouter.get("/collector-appeals", wrap(req => listAppealCampaigns(actor(req))));
adminRouter.get("/campaigns/:campaignId/collector-appeals", wrap(req => listCollectorAppeals(uuid.parse(req.params.campaignId), actor(req))));
adminRouter.post("/campaigns/:campaignId/collector-appeals/:entryId/review", wrap(req => resolveCollectorAppeal(uuid.parse(req.params.campaignId), uuid.parse(req.params.entryId), actor(req), req.body)));
adminRouter.post("/workspaces/:projectId/mint-target",wrap(req=>reviewMintTarget(uuid.parse(req.params.projectId),actor(req),z.object({chain:z.string().regex(/^(?:solana:(?:mainnet|devnet)|eip155:[1-9][0-9]{0,14})$/),address:z.string().trim().min(32).max(44),verificationNote:z.string().trim().min(20).max(1000)}).strict().parse(req.body))));
adminRouter.post("/communities", wrap(req => verifyCommunity(actor(req), z.object({ name: z.string().trim().min(1).max(120), officialUrl: z.string().url().max(500).refine(value => { try { const u = new URL(value); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; } }), discordGuildId: z.string().regex(/^[0-9]{17,20}$/), representativeId: uuid, verificationNote: z.string().trim().min(20).max(1000) }).strict().parse(req.body))));
adminRouter.post("/communities/:communityId/revoke", wrap(req => revokeCommunity(actor(req), uuid.parse(req.params.communityId), z.object({ reason: z.string().trim().min(10).max(1000) }).strict().parse(req.body).reason)));
adminRouter.post("/workspaces/:projectId/provision", wrap(req => {
  const { founderId, verificationNote } = z.object({ founderId: uuid, verificationNote: z.string().trim().min(20).max(1000) }).strict().parse(req.body);
  return provisionWorkspace(uuid.parse(req.params.projectId), founderId, actor(req), verificationNote);
}));
export { adminRouter as adminCollabRouter };
export default router;
