import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { requireCollectorPreview, CollabError, lockProject, activeUser, lockCommunity, ensureIndependentPartner } from "./workspace.service.js";
import { campaignIsOpen, participantAllowed } from "./protected-policy.js";
import { collabTermsHash } from "./partner-policy.js";
import { assertScheduledPolicy } from "./collector-schedule-policy.js";
import { normalizeProofAddress, verifyBoundWalletProof, walletChallengeMessage } from "./wallet-proof-policy.js";
type Tx=Prisma.TransactionClient;
function fail(status:number,code:string):never {throw new CollabError(status,code);}
async function context(tx:Tx,campaignId:string,userId:string,projectId:string) {
  await lockProject(tx,projectId);
  await activeUser(tx,userId);
  const entry=await tx.protectedCollabEntry.findUnique({where:{campaignId_userId:{campaignId,userId}},include:{campaign:{include:{agreement:{include:{acceptance:true}},collectorEligibilityPolicy:true}},walletProof:true}});
  if(!entry)fail(403,"REGISTER_FIRST");
  const c=entry.campaign, a=c.agreement;
  requireCollectorPreview(a);
  if(a.projectId!==projectId||!a.communityId||a.state!=="RESERVED"||c.status!=="OPEN"||!campaignIsOpen(c.opensAt,c.closesAt,new Date()))fail(409,"CAMPAIGN_NOT_OPEN");
  const community=await lockCommunity(tx,a.communityId);
  await ensureIndependentPartner(tx,projectId,a.proposedById,community.representativeId);
  if(c.termsHash!==collabTermsHash(a)||a.acceptance?.termsHash!==c.termsHash||a.acceptance?.acceptedById!==community.representativeId)fail(409,"INVALID_CAMPAIGN_TERMS");
  try { assertScheduledPolicy(c); } catch { fail(409,"INVALID_SCHEDULED_COLLECTOR_POLICY"); }
  const role=await tx.collabInsider.findUnique({where:{projectId_userId:{projectId,userId}}});
  if(!participantAllowed(userId,a.proposedById,community.representativeId,Boolean(role)))fail(403,"PROJECT_OR_PARTNER_INELIGIBLE");
  const social=await tx.socialAccount.findMany({where:{userId,provider:"DISCORD",isActive:true,disconnectedAt:null},select:{providerAccountId:true},take:2});
  if(social.length!==1||social[0]?.providerAccountId!==entry.discordAccountId)fail(409,"DISCORD_IDENTITY_CHANGED");
  return entry;
}
async function projectFor(campaignId:string) {
  const c=await prisma.protectedCollabCampaign.findUnique({where:{id:campaignId},select:{agreement:{select:{projectId:true}}}});
  if(!c)fail(404,"CAMPAIGN_NOT_AVAILABLE");
  return c.agreement.projectId;
}
export async function issueWalletChallenge(campaignId:string,userId:string,address:string) {
  const projectId=await projectFor(campaignId);
  return prisma.$transaction(async tx=>{
    const entry=await context(tx,campaignId,userId,projectId);
    const {mintChain,mintAddress}=entry.campaign.agreement;
    try{address=normalizeProofAddress(mintChain,address);}catch{fail(400,"INVALID_WALLET_ADDRESS_FOR_MINT_CHAIN");}
    if(entry.walletProof)fail(409,"WALLET_ALREADY_LOCKED");
    const now=new Date(), expiresAt=new Date(Math.min(now.getTime()+300000,entry.campaign.closesAt.getTime()));
    if(expiresAt<=now)fail(409,"CAMPAIGN_NOT_OPEN");
    const recent=await tx.protectedWalletChallenge.count({where:{entryId:entry.id,createdAt:{gte:new Date(now.getTime()-300000)}}});
    if(recent>=5)fail(429,"TOO_MANY_WALLET_CHALLENGES");
    const nonce=randomBytes(32).toString("hex");
    const message=walletChallengeMessage({origin:new URL(env.WEB_ORIGIN).origin,campaignId,entryId:entry.id,userId,termsHash:entry.campaign.termsHash,address,nonce,expiresAt,mintChain,mintAddress});
    const c=await tx.protectedWalletChallenge.create({data:{entryId:entry.id,address,message,nonce,createdAt:now,expiresAt}});
    return {id:c.id,address:c.address,message:c.message,expiresAt:c.expiresAt};
  });
}
export async function confirmWalletProof(campaignId:string,userId:string,challengeId:string,signature:string) {
  const projectId=await projectFor(campaignId);
  return prisma.$transaction(async tx=>{
    const entry=await context(tx,campaignId,userId,projectId);
    if(entry.walletProof){
      if(entry.walletProof.challengeId===challengeId&&entry.walletProof.signature===signature)return {address:entry.walletProof.address,verifiedAt:entry.walletProof.verifiedAt};
      fail(409,"WALLET_ALREADY_LOCKED");
    }
    const c=await tx.protectedWalletChallenge.findFirst({where:{id:challengeId,entryId:entry.id}});
    if(!c)fail(404,"CHALLENGE_NOT_FOUND");
    if(c.expiresAt<=new Date())fail(409,"CHALLENGE_EXPIRED");
    if(!verifyBoundWalletProof(entry.campaign.agreement.mintChain,c.address,c.message,signature))fail(403,"INVALID_WALLET_SIGNATURE");
    if(await tx.protectedWalletProof.findUnique({where:{campaignId_address:{campaignId,address:c.address}}}))fail(409,"WALLET_ALREADY_ENTERED");
    const verifiedAt=new Date();
    if(c.expiresAt<=verifiedAt||entry.campaign.closesAt<=verifiedAt)fail(409,"CHALLENGE_EXPIRED");
    const proof=await tx.protectedWalletProof.create({data:{entryId:entry.id,campaignId,challengeId,address:c.address,signature,verifiedAt}});
    return {address:proof.address,verifiedAt:proof.verifiedAt};
  });
}
