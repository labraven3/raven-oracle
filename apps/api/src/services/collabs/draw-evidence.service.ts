import { z } from "zod";
import { frozenCollectorCommitment } from "./collector-snapshot.service.js";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { CollabError,lockProject,lockCommunity,ensureIndependentPartner } from "./workspace.service.js";
import { buildSnapshot,fixedBeaconPlan } from "./snapshot-policy.js";
import { collabTermsHash } from "./partner-policy.js";
import { selectProtectedWinners } from "./draw-policy.js";
import { fetchVerifiedQuicknet,verifyWitness } from "./draw-evidence-policy.js";

const candidateSchema=z.array(z.object({id:z.string().uuid(),wallet:z.string().regex(/^[a-f0-9]{64}$/)}).strict()).max(10000);
const witnessSchema=z.object({campaignId:z.string().uuid(),receiptHash:z.string().regex(/^[a-f0-9]{64}$/),beaconRound:z.number().int().positive(),witnessedAt:z.string(),signature:z.string().regex(/^[a-f0-9]{128}$/)}).strict();
function fail(status:number,code:string):never{throw new CollabError(status,code);}
export async function buildDrawEvidence(campaignId:string){
  if(env.COLLAB_EVIDENCE_ENABLED!=="true"||env.COLLAB_SNAPSHOT_ENABLED!=="true"||env.COLLAB_PLANNING_ENABLED!=="true"||!env.COLLAB_WITNESS_URL||!env.COLLAB_WITNESS_PUBLIC_KEY)fail(503,"INDEPENDENT_WITNESS_NOT_CONFIGURED");
  const url=new URL(env.COLLAB_WITNESS_URL);
  if(url.protocol!=="https:"||url.username||url.password)fail(503,"INVALID_WITNESS_CONFIGURATION");
  const pre=await prisma.protectedDrawSnapshot.findUnique({where:{campaignId},include:{campaign:{include:{agreement:true,drawEvidence:true}}}});
  if(!pre)fail(404,"SNAPSHOT_NOT_FOUND");
  if(pre.campaign.drawEvidence)return pre.campaign.drawEvidence;
  // A previously frozen preview must never be advanced by enabling legacy workers.
  if(pre.campaign.agreement.collectorTerms!==null)fail(503,"COLLECTOR_LIVE_DRAW_DISABLED");
  if(pre.campaign.status!=="OPEN"||pre.campaign.agreement.state!=="RESERVED")fail(409,"CAMPAIGN_NOT_AVAILABLE");
  // The witness endpoint must have recorded and signed this exact commitment
  // before the round. A post-round self-reported time is not sufficient.
  const witnessUrl=new URL(url);
  witnessUrl.searchParams.set("campaignId",campaignId);
  witnessUrl.searchParams.set("receiptHash",pre.receiptHash);
  const witnessResponse=await fetch(witnessUrl,{signal:AbortSignal.timeout(8000),redirect:"error",cache:"no-store"});
  if(!witnessResponse.ok)fail(503,"WITNESS_RECEIPT_UNAVAILABLE");
  const witness=witnessSchema.parse(await witnessResponse.json());
  const key=env.COLLAB_WITNESS_PUBLIC_KEY;
  if(!verifyWitness(pre,witness,key))fail(409,"WITNESS_SIGNATURE_OR_TIME_INVALID");
  const planned=fixedBeaconPlan(pre.campaign.closesAt);
  if(pre.beaconRound!==planned.beaconRound||pre.beaconAt.getTime()!==planned.beaconAt.getTime()||Date.now()<pre.beaconAt.getTime())fail(409,"BEACON_NOT_READY_OR_MISMATCH");
  const beacon=await fetchVerifiedQuicknet(pre.beaconRound);
  return prisma.$transaction(async tx=>{
    await lockProject(tx,pre.campaign.agreement.projectId);
    const c=await tx.protectedCollabCampaign.findUnique({where:{id:campaignId},include:{agreement:{include:{acceptance:true}},collectorEligibilityPolicy:true,drawSnapshot:true,drawEvidence:true}});
    if(!c||c.status!=="OPEN"||c.agreement.state!=="RESERVED"||!c.agreement.communityId||!c.drawSnapshot)fail(409,"CAMPAIGN_NOT_AVAILABLE");
    if(c.drawEvidence)return c.drawEvidence;
    const a=c.agreement,s=c.drawSnapshot;
    const community=await lockCommunity(tx,c.agreement.communityId);
    await ensureIndependentPartner(tx,a.projectId,a.proposedById,community.representativeId);
    if(c.termsHash!==collabTermsHash(a)||a.acceptance?.termsHash!==c.termsHash||a.acceptance?.acceptedById!==community.representativeId)fail(409,"INVALID_CAMPAIGN_TERMS");
    const candidates=candidateSchema.parse(s.candidates);
    const collectorCommitment=await frozenCollectorCommitment(tx,c,candidates,s.collectorCommitment);
    const rebuilt=buildSnapshot({campaignId,termsHash:c.termsHash,closesAt:c.closesAt,frozenAt:s.frozenAt,gtd:a.gtd,fcfs:a.fcfs,candidates,collectorCommitment});
    if(s.receiptHash!==rebuilt.receiptHash||s.snapshotHash!==rebuilt.snapshotHash||s.beaconChainHash!==rebuilt.beaconChainHash||s.beaconRound!==rebuilt.beaconRound||s.beaconAt.getTime()!==rebuilt.beaconAt.getTime()||s.gtd!==a.gtd||s.fcfs!==a.fcfs||s.candidateCount!==candidates.length||s.receiptHash!==pre.receiptHash||beacon.round!==s.beaconRound||!verifyWitness(s,witness,key))fail(409,"SNAPSHOT_EVIDENCE_MISMATCH");
    const result=selectProtectedWinners(candidates,s.snapshotHash,beacon.randomness,a.gtd,a.fcfs);
    return tx.protectedDrawEvidence.create({data:{campaignId,receiptHash:s.receiptHash,beaconRound:beacon.round,beaconSignature:beacon.signature,randomness:beacon.randomness,witnessKey:key,witnessSignature:witness.signature,witnessedAt:new Date(witness.witnessedAt),result}});
  },{isolationLevel:"Serializable",maxWait:10000,timeout:30000});
}
