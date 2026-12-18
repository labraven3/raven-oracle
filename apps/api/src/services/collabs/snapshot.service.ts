import { z } from "zod";
import { Prisma } from "@prisma/client";
import { assertPriorWinnerExclusions } from "./receipt-audit.service.js";
import { prisma } from "../../lib/prisma.js";
import { frozenCollectorCommitment } from "./collector-snapshot.service.js";
import { CollabError,lockProject,lockCommunity,ensureIndependentPartner,collectorSchedulePreviewEnabled } from "./workspace.service.js";
import { collabTermsHash } from "./partner-policy.js";
import { PROTECTED_POLICY,joinedBeforeCutoff,participantAllowed } from "./protected-policy.js";
import { verifyBoundWalletProof,walletChallengeMessage } from "./wallet-proof-policy.js";
import { env } from "../../config/env.js";
import { buildSnapshot,canFreeze,fixedBeaconPlan,MAX_CANDIDATES,walletCommitment,QUICKNET } from "./snapshot-policy.js";

function fail(status:number,code:string):never{throw new CollabError(status,code);}

// Server worker only; never accept candidate lists, timestamps, rounds or seeds
// from a browser. No live draw or allocation settlement is enabled here.
export async function freezeProtectedSnapshot(campaignId:string){
  const pre=await prisma.protectedCollabCampaign.findUnique({where:{id:campaignId},select:{agreement:{select:{projectId:true}}}});
  if(!pre)fail(404,"CAMPAIGN_NOT_AVAILABLE");
  return prisma.$transaction(async tx=>{
    await lockProject(tx,pre.agreement.projectId);
    await tx.$queryRaw`SELECT id FROM "ProtectedCollabCampaign" WHERE id = ${campaignId}::uuid FOR UPDATE`;
    const c=await tx.protectedCollabCampaign.findUnique({where:{id:campaignId},include:{agreement:{include:{acceptance:true}},drawSnapshot:true,collectorEligibilityPolicy:true}});
    if(!c||c.status!=="OPEN"||!["RESERVED","SETTLED"].includes(c.agreement.state)||!c.agreement.communityId)fail(409,"CAMPAIGN_NOT_AVAILABLE");
    if(c.drawSnapshot)return c.drawSnapshot;
    if(c.agreement.collectorTerms!==null&&!collectorSchedulePreviewEnabled())fail(503,"COLLECTOR_SCHEDULE_PREVIEW_DISABLED");
    const a=c.agreement;
    const community=await lockCommunity(tx,c.agreement.communityId);
    await ensureIndependentPartner(tx,a.projectId,a.proposedById,community.representativeId);
    if(c.policyVersion!==PROTECTED_POLICY||a.campaignPolicy!==PROTECTED_POLICY||c.termsHash!==collabTermsHash(a)||a.acceptance?.termsHash!==c.termsHash||a.acceptance.acceptedById!==community.representativeId)fail(409,"INVALID_CAMPAIGN_TERMS");
    if(!canFreeze(c.closesAt,new Date()))fail(409,"FREEZE_WINDOW_MISSED");
    const rows=await tx.protectedCollabEntry.findMany({
      where:{campaignId,walletProof:{isNot:null}},
      include:{walletProof:{include:{challenge:true}},user:{select:{status:true,deletedAt:true,socialAccounts:{where:{provider:"DISCORD",isActive:true,disconnectedAt:null},select:{providerAccountId:true}}}}},
      orderBy:{id:"asc"},take:MAX_CANDIDATES+1
    });
    if(rows.length>MAX_CANDIDATES)fail(409,"SNAPSHOT_CAPACITY_EXCEEDED");
    const members=await tx.collabInsider.findMany({where:{projectId:a.projectId},select:{userId:true}});
    const team=new Set(members.map(m=>m.userId));
    const candidates: Array<{id:string;wallet:string}>=[];
    for(const row of rows){
      const proof=row.walletProof;
      if(!proof)continue;
      const ch=proof.challenge;
      if(row.user.status!=="ACTIVE"||row.user.deletedAt||!participantAllowed(row.userId,a.proposedById,community.representativeId,team.has(row.userId)))continue;
      if(row.user.socialAccounts.length!==1||row.user.socialAccounts[0]?.providerAccountId!==row.discordAccountId)continue;
      if(row.verifiedAt<c.opensAt||row.verifiedAt>=c.closesAt||!joinedBeforeCutoff(row.guildJoinedAt,c.opensAt))continue;
      if(proof.verifiedAt<row.createdAt||proof.verifiedAt>=c.closesAt||proof.verifiedAt<ch.createdAt||proof.verifiedAt>=ch.expiresAt||ch.entryId!==row.id||ch.address!==proof.address)fail(409,"INCONSISTENT_WALLET_PROOF");
      const expected=walletChallengeMessage({origin:new URL(env.WEB_ORIGIN).origin,campaignId,entryId:row.id,userId:row.userId,termsHash:c.termsHash,address:proof.address,nonce:ch.nonce,expiresAt:ch.expiresAt,mintChain:a.mintChain,mintAddress:a.mintAddress});
      if(ch.message!==expected||!verifyBoundWalletProof(a.mintChain,proof.address,expected,proof.signature))fail(409,"INCONSISTENT_WALLET_PROOF");
      candidates.push({id:row.id,wallet:walletCommitment(campaignId,row.id,proof.address,ch.nonce)});
    }
    const collectorCommitment=await frozenCollectorCommitment(tx,c,candidates);
    const frozenAt=new Date();
    if(!canFreeze(c.closesAt,frozenAt))fail(409,"FREEZE_WINDOW_MISSED");
    const snapshot=buildSnapshot({campaignId,termsHash:c.termsHash,closesAt:c.closesAt,frozenAt,gtd:a.gtd,fcfs:a.fcfs,candidates,collectorCommitment});
    return tx.protectedDrawSnapshot.create({data:{campaignId,...snapshot,...(collectorCommitment?{collectorCommitment}:{})}});
  },{isolationLevel:"Serializable",maxWait:10000,timeout:30000});
}
export async function pendingWitnessReceipts(){
  const now=new Date();
  const rows=await prisma.protectedDrawSnapshot.findMany({where:{...(collectorSchedulePreviewEnabled()?{}:{collectorCommitment:{equals:Prisma.DbNull}}),beaconAt:{gte:new Date(now.getTime()+300000)},campaign:{status:"OPEN",agreement:{state:"RESERVED",community:{revokedAt:null},workspace:{project:{status:"APPROVED",deletedAt:null}}}}},select:{campaignId:true,receiptHash:true,beaconRound:true,beaconAt:true,frozenAt:true,campaign:{select:{agreement:{select:{collectorTerms:true}},collectorEligibilityPolicy:{select:{policyHash:true}}}}},orderBy:{beaconAt:"asc"},take:100});
  return rows.flatMap(({campaign,...row}) => {
    const scheduled=campaign.agreement.collectorTerms!==null;
    if (scheduled && (!collectorSchedulePreviewEnabled() || !campaign.collectorEligibilityPolicy)) return [];
    return [{...row,collectorPolicyHash:scheduled ? campaign.collectorEligibilityPolicy?.policyHash ?? null : null}];
  });
}
export async function readPublicDrawReceipt(campaignId:string){
  const c=await prisma.protectedCollabCampaign.findUnique({
    where:{id:campaignId},
    select:{id:true,status:true,opensAt:true,closesAt:true,termsHash:true,drawSnapshot:true,drawEvidence:true,collectorEligibilityPolicy:true,recovery:true,settlement:{select:{receiptHash:true,evidenceHash:true,algorithmVersion:true,excludedEntryIds:true,gtdCount:true,fcfsCount:true,releasedGtd:true,releasedFcfs:true,settledAt:true,awards:{select:{entryId:true,tier:true}}}},agreement:{include:{acceptance:true,community:{select:{revokedAt:true,representativeId:true}},workspace:{select:{project:{select:{status:true,deletedAt:true}}}}}}}
  });
  if(!c)fail(404,"CAMPAIGN_NOT_AVAILABLE");
  const scheduled=c.agreement.collectorTerms!==null;
  if (c.drawSnapshot) {
    const s=c.drawSnapshot;
    const parsed=z.array(z.object({id:z.string().uuid(),wallet:z.string().regex(/^[0-9a-f]{64}$/)}).strict()).max(MAX_CANDIDATES).safeParse(s.candidates);
    if(!parsed.success) fail(409,"INVALID_PUBLIC_SNAPSHOT");
    if (scheduled && (c.termsHash!==collabTermsHash(c.agreement) || c.agreement.acceptance?.termsHash!==c.termsHash ||
        c.agreement.acceptance.acceptedById!==c.agreement.community?.representativeId ||
        c.agreement.acceptance.acceptedAt>=c.opensAt)) fail(409,"INVALID_CAMPAIGN_TERMS");
    const collectorCommitment=await frozenCollectorCommitment(prisma,c,parsed.data,s.collectorCommitment);
    const rebuilt=buildSnapshot({campaignId:c.id,termsHash:c.termsHash,closesAt:c.closesAt,frozenAt:s.frozenAt,
      gtd:c.agreement.gtd,fcfs:c.agreement.fcfs,candidates:parsed.data,collectorCommitment});
    if(s.receiptHash!==rebuilt.receiptHash || s.snapshotHash!==rebuilt.snapshotHash || s.candidateCount!==rebuilt.candidateCount ||
       s.algorithmVersion!==rebuilt.algorithmVersion || s.gtd!==rebuilt.gtd || s.fcfs!==rebuilt.fcfs ||
       s.beaconAt.getTime()!==rebuilt.beaconAt.getTime() || s.beaconRound!==rebuilt.beaconRound ||
       s.beaconChainHash!==rebuilt.beaconChainHash) fail(409,"INVALID_PUBLIC_SNAPSHOT");
    if(c.settlement) await assertPriorWinnerExclusions(c.id,parsed.data.map(x=>x.id),c.settlement.excludedEntryIds);
  }
  const plan=fixedBeaconPlan(c.closesAt);
  const now=new Date();
  const blocked=c.status==="CANCELLED"||!["RESERVED","SETTLED"].includes(c.agreement.state)||!c.agreement.community||!!c.agreement.community.revokedAt||c.agreement.workspace.project.status!=="APPROVED"||!!c.agreement.workspace.project.deletedAt;
  const stage=c.recovery?"EXPIRED_NO_SNAPSHOT":blocked?"UNAVAILABLE":c.settlement?"SETTLED":c.drawSnapshot?"SNAPSHOT_FROZEN":now<c.opensAt?"SCHEDULED":now<c.closesAt?"REGISTRATION_OPEN":now>plan.freezeBy?"FREEZE_WINDOW_MISSED":"AWAITING_SNAPSHOT";
  return {campaignId:c.id,stage,collectorPolicyHash:scheduled?c.collectorEligibilityPolicy?.policyHash??null:null,termsHash:c.termsHash,opensAt:c.opensAt,closesAt:c.closesAt,gtd:c.agreement.gtd,fcfs:c.agreement.fcfs,plan,beaconPublicKey:QUICKNET.publicKey,beaconScheme:QUICKNET.scheme,snapshot:c.drawSnapshot,evidence:c.drawEvidence,settlement:c.settlement,recovery:c.recovery,externalAnchorVerified:Boolean(c.drawEvidence),beaconSignatureVerified:Boolean(c.drawEvidence),internalAwardsIssued:Boolean(c.settlement),awardsEnabled:false};
}
