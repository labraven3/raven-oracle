import { buildMintManifest } from "./mint-manifest-policy.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import { frozenCollectorCommitment } from "./collector-snapshot.service.js";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { CollabError,lockProject,lockCommunity,ensureIndependentPartner,activeUser } from "./workspace.service.js";
import { collabTermsHash } from "./partner-policy.js";
import { buildSnapshot,walletCommitment } from "./snapshot-policy.js";
import { fetchVerifiedQuicknet,verifyWitness } from "./draw-evidence-policy.js";
import { settlementSelection,settleBalance,canonicalAllowlist,SETTLEMENT_VERSION } from "./settlement-policy.js";
const candidatesSchema=z.array(z.object({id:z.string().uuid(),wallet:z.string().regex(/^[a-f0-9]{64}$/)}).strict()).max(10000);
function fail(status:number,code:string):never{throw new CollabError(status,code);}
export async function settleProtectedCampaign(campaignId:string){
  // Internal allowlist awards only. A separate flag prevents accidental activation.
  if(env.COLLAB_SETTLEMENT_ENABLED!=="true"||env.COLLAB_EVIDENCE_ENABLED!=="true"||env.COLLAB_SNAPSHOT_ENABLED!=="true"||env.COLLAB_PLANNING_ENABLED!=="true"||!env.COLLAB_WITNESS_PUBLIC_KEY)fail(503,"SETTLEMENT_DISABLED");
  const pre=await prisma.protectedCollabCampaign.findUnique({where:{id:campaignId},include:{agreement:true,drawSnapshot:true,drawEvidence:true,settlement:true}});
  if(!pre||!pre.drawEvidence||!pre.drawSnapshot||!pre.agreement.mintChain||!pre.agreement.mintAddress)fail(409,"BOUND_VERIFIED_DRAW_REQUIRED");
  if(pre.settlement)return pre.settlement;
  // A previously frozen preview must never be advanced by enabling legacy workers.
  if(pre.agreement.collectorTerms!==null)fail(503,"COLLECTOR_LIVE_DRAW_DISABLED");
  const beacon=await fetchVerifiedQuicknet(pre.drawSnapshot.beaconRound);
  if(beacon.signature!==pre.drawEvidence.beaconSignature||beacon.randomness!==pre.drawEvidence.randomness)fail(409,"BEACON_EVIDENCE_MISMATCH");
  return prisma.$transaction(async tx=>{
    await lockProject(tx,pre.agreement.projectId);
    const c=await tx.protectedCollabCampaign.findUnique({where:{id:campaignId},include:{agreement:{include:{acceptance:true}},collectorEligibilityPolicy:true,drawSnapshot:true,drawEvidence:true,settlement:true}});
    if(!c)fail(404,"CAMPAIGN_NOT_AVAILABLE");
    if(c.settlement)return c.settlement;
    if(await tx.collabSealedAllowlist.findUnique({where:{projectId:c.agreement.projectId}}))fail(409,"ALLOWLIST_SEALED");
    const a=c.agreement,s=c.drawSnapshot,e=c.drawEvidence;
    if(c.status!=="OPEN"||a.state!=="RESERVED"||!a.communityId||!a.mintChain||!a.mintAddress||!s||!e)fail(409,"BOUND_VERIFIED_DRAW_REQUIRED");
    const community=await lockCommunity(tx,a.communityId);
    await ensureIndependentPartner(tx,a.projectId,a.proposedById,community.representativeId);
    const target=await tx.collabMintTarget.findUnique({where:{projectId:a.projectId}});
    if(!target||target.chain!==a.mintChain||target.address!==a.mintAddress||c.termsHash!==collabTermsHash(a)||a.acceptance?.termsHash!==c.termsHash||a.acceptance?.acceptedById!==community.representativeId)fail(409,"INVALID_MINT_TERMS");
    const candidates=candidatesSchema.parse(s.candidates);
    const collectorCommitment=await frozenCollectorCommitment(tx,c,candidates,s.collectorCommitment);
    const rebuilt=buildSnapshot({campaignId,termsHash:c.termsHash,closesAt:c.closesAt,frozenAt:s.frozenAt,gtd:a.gtd,fcfs:a.fcfs,candidates,collectorCommitment});
    if(s.snapshotHash!==rebuilt.snapshotHash||s.receiptHash!==rebuilt.receiptHash||e.receiptHash!==s.receiptHash||e.beaconRound!==s.beaconRound||e.beaconRound!==beacon.round||s.beaconAt.getTime()!==rebuilt.beaconAt.getTime()||Date.now()<s.beaconAt.getTime()||e.randomness!==beacon.randomness||e.beaconSignature!==beacon.signature||e.witnessKey!==env.COLLAB_WITNESS_PUBLIC_KEY||!verifyWitness(s,{campaignId,receiptHash:e.receiptHash,beaconRound:e.beaconRound,witnessedAt:e.witnessedAt.toISOString(),signature:e.witnessSignature},e.witnessKey))fail(409,"DRAW_EVIDENCE_MISMATCH");
    // Strict chronological order makes duplicate-award precedence independent of worker arrival order.
    const earlier=await tx.protectedCollabCampaign.findFirst({where:{id:{not:campaignId},status:"OPEN",settlement:{is:null},agreement:{projectId:a.projectId,state:"RESERVED",mintChain:a.mintChain,mintAddress:a.mintAddress},OR:[{closesAt:{lt:c.closesAt}},{closesAt:c.closesAt,id:{lt:c.id}}]},select:{id:true}});
    if(earlier)fail(409,"EARLIER_CAMPAIGN_UNSETTLED");
    const rows=await tx.protectedCollabEntry.findMany({where:{campaignId,id:{in:candidates.map(x=>x.id)}},include:{walletProof:{include:{challenge:true}}}});
    if(rows.length!==candidates.length)fail(409,"CANDIDATE_ENTRY_MISMATCH");
    const map=new Map(rows.map(r=>[r.id,r]));
    const previous=await tx.protectedCollabAward.findMany({where:{projectId:a.projectId},select:{userId:true,discordAccountId:true,address:true}});
    const users=new Set(previous.map(x=>x.userId)),discord=new Set(previous.map(x=>x.discordAccountId)),addresses=new Set(previous.map(x=>x.address));
    const excluded:string[]=[];
    for(const candidate of candidates){
      const row=map.get(candidate.id),proof=row?.walletProof;
      if(!row||!proof||walletCommitment(campaignId,row.id,proof.address,proof.challenge.nonce)!==candidate.wallet)fail(409,"CANDIDATE_WALLET_MISMATCH");
      if(users.has(row.userId)||discord.has(row.discordAccountId)||addresses.has(proof.address))excluded.push(row.id);
    }
    const result=settlementSelection(candidates,s.snapshotHash,beacon.randomness,a.gtd,a.fcfs,excluded);
    const evidenceHash=createHash("sha256").update(JSON.stringify([s.receiptHash,e.beaconRound,e.beaconSignature,e.randomness,e.witnessKey,e.witnessedAt.toISOString(),e.witnessSignature])).digest("hex");
    const settlement=await tx.protectedCollabSettlement.create({data:{campaignId,receiptHash:s.receiptHash,evidenceHash,algorithmVersion:SETTLEMENT_VERSION,excludedEntryIds:excluded.sort(),gtdCount:result.gtd.length,fcfsCount:result.fcfs.length,releasedGtd:result.unfilledGtd,releasedFcfs:result.unfilledFcfs}});
    for(const [tier,ids,reserved] of [["GTD",result.gtd,a.gtd],["FCFS",result.fcfs,a.fcfs]] as const){
      if(!reserved)continue;
      const pool=await tx.collabPool.findUnique({where:{projectId_tier:{projectId:a.projectId,tier}}});
      const reservation=await tx.collabLedgerEvent.findUnique({where:{agreementId_tier_action:{agreementId:a.id,tier,action:"RESERVE"}}});
      if(!pool||reservation?.count!==reserved)fail(409,"RESERVATION_MISMATCH");
      const next=settleBalance({kind:tier,total:pool.total,reserved:pool.reserved,distributed:pool.distributed},reserved,ids.length);
      if(ids.length)await tx.protectedCollabAward.createMany({data:ids.map(id=>{const r=map.get(id)!;return {entryId:id,campaignId,projectId:a.projectId,userId:r.userId,discordAccountId:r.discordAccountId,address:r.walletProof!.address,tier};})});
      await tx.collabPool.update({where:{projectId_tier:{projectId:a.projectId,tier}},data:{reserved:next.balance.reserved,distributed:next.balance.distributed}});
      if(ids.length)await tx.collabLedgerEvent.create({data:{agreementId:a.id,tier,action:"DISTRIBUTE",count:ids.length,actorUserId:null}});
      if(next.released)await tx.collabLedgerEvent.create({data:{agreementId:a.id,tier,action:"RELEASE",count:next.released,actorUserId:null}});
    }
    await tx.collabAgreement.update({where:{id:a.id},data:{state:"SETTLED"}});
    await tx.protectedCollabCampaign.update({where:{id:campaignId},data:{status:"SETTLED"}});
    return settlement;
  },{isolationLevel:"Serializable",maxWait:10000,timeout:30000});
}
export async function founderAllowlist(projectId:string,userId:string){
  return prisma.$transaction(async tx=>{
    await lockProject(tx,projectId);await activeUser(tx,userId);
    const membership=await tx.collabMembership.findUnique({where:{projectId_userId:{projectId,userId}}});
    if(membership?.role!=="FOUNDER")fail(403,"FOUNDER_REQUIRED");
    const target=await tx.collabMintTarget.findUnique({where:{projectId}});
    if(!target)fail(409,"MINT_TARGET_REQUIRED");
    const awards=await tx.protectedCollabAward.findMany({where:{projectId},select:{address:true,tier:true}});
    const sealed=await tx.collabSealedAllowlist.findUnique({where:{projectId}});
    if(!sealed)return {...canonicalAllowlist(projectId,target.chain,target.address,awards),onChainEnforced:false,final:false};
    const m=buildMintManifest(projectId,target.chain,target.address,awards);
    if(m.commitment!==sealed.commitment||m.merkleRoot!==sealed.merkleRoot||m.entries.length!==sealed.entryCount)fail(409,"SEALED_ALLOWLIST_MISMATCH");
    return {...m,sealedAt:sealed.sealedAt,onChainEnforced:false,final:true};
  });
}
