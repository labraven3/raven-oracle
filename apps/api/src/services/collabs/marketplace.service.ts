import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { CollabError,lockProject,lockCommunity,ensureIndependentPartner,membership,activeUser } from "./workspace.service.js";
import { collabTermsHash } from "./partner-policy.js";
import { PROTECTED_POLICY } from "./protected-policy.js";
function fail(status:number,code:string):never{throw new CollabError(status,code);}
export async function publishOffer(projectId:string,actorId:string,gtd:number,fcfs:number,maxAutoCampaigns=0){
  if(!Number.isSafeInteger(maxAutoCampaigns)||maxAutoCampaigns<0||maxAutoCampaigns>100)fail(400,"INVALID_AUTO_CAP");
  return prisma.$transaction(async tx=>{
    await lockProject(tx,projectId);
    await membership(tx,projectId,actorId,["FOUNDER"]);
    if(await tx.collabSealedAllowlist.findUnique({where:{projectId}}))fail(409,"ALLOWLIST_SEALED");
    const target=await tx.collabMintTarget.findUnique({where:{projectId}});
    if(!target)fail(409,"MINT_TARGET_REQUIRED");
    if(await tx.collabOffer.findFirst({where:{projectId,closedAt:null}}))fail(409,"OFFER_ALREADY_OPEN");
    const pools=await tx.collabPool.findMany({where:{projectId}});
    const available=(tier:string)=>{const p=pools.find(x=>x.tier===tier);return p?p.total-p.reserved-p.distributed:0;};
    if(gtd*Math.max(1,maxAutoCampaigns)>available("GTD")||fcfs*Math.max(1,maxAutoCampaigns)>available("FCFS"))fail(409,"INSUFFICIENT_AVAILABLE_SPOTS");
    const offer=await tx.collabOffer.create({data:{projectId,founderId:actorId,gtd,fcfs,maxAutoCampaigns,mintChain:target.chain,mintAddress:target.address}});
    await tx.auditLog.create({data:{actorUserId:actorId,action:"ADMIN_ACTION",entityType:"CollabWorkspace",entityId:projectId,summary:"Founder published direct collaboration offer",metadata:{offerId:offer.id,gtd,fcfs,maxAutoCampaigns}}});
    return offer;
  });
}
export async function closeOffer(projectId:string,actorId:string,offerId:string){
  return prisma.$transaction(async tx=>{
    await lockProject(tx,projectId);await membership(tx,projectId,actorId,["FOUNDER"]);
    const offer=await tx.collabOffer.findFirst({where:{id:offerId,projectId}});
    if(!offer)fail(404,"OFFER_NOT_FOUND");
    if(offer.closedAt)return offer;
    const updated=await tx.collabOffer.update({where:{id:offer.id},data:{closedAt:new Date()}});
    await tx.auditLog.create({data:{actorUserId:actorId,action:"ADMIN_ACTION",entityType:"CollabWorkspace",entityId:projectId,summary:"Founder closed direct offer",metadata:{offerId}}});
    return updated;
  });
}
export async function browseOffers(actorId:string,query:string){
  const [rows,communities]=await Promise.all([
    prisma.collabOffer.findMany({where:{closedAt:null,workspace:{project:{status:"APPROVED",category:"NFT",deletedAt:null,...(query?{name:{contains:query,mode:"insensitive"}}:{})}}},select:{id:true,projectId:true,gtd:true,fcfs:true,mintChain:true,mintAddress:true,createdAt:true,maxAutoCampaigns:true,workspace:{select:{project:{select:{name:true}},pools:{select:{tier:true,total:true,reserved:true,distributed:true}}}}},orderBy:[{createdAt:"desc"},{id:"asc"}],take:100}),
    prisma.collabCommunity.findMany({where:{representativeId:actorId,revokedAt:null},select:{id:true,name:true},orderBy:{name:"asc"},take:100})
  ]);
  const offers=rows.map(({workspace,...offer})=>{
    const available=(tier:string)=>{const p=workspace.pools.find(x=>x.tier===tier);return p?p.total-p.reserved-p.distributed:0;};
    return {...offer,projectName:workspace.project.name,budgetFits:offer.gtd<=available("GTD")&&offer.fcfs<=available("FCFS")};
  });
  return {offers,communities};
}
export async function applyOffer(actorId:string,offerId:string,communityId:string){
  const pre=await prisma.collabOffer.findUnique({where:{id:offerId},select:{projectId:true}});
  if(!pre)fail(404,"OFFER_NOT_FOUND");
  return prisma.$transaction(async tx=>{
    await lockProject(tx,pre.projectId);await activeUser(tx,actorId);
    const offer=await tx.collabOffer.findUnique({where:{id:offerId}});
    if(!offer)fail(404,"OFFER_NOT_FOUND");
    const community=await lockCommunity(tx,communityId);
    if(community.representativeId!==actorId)fail(403,"PARTNER_REQUIRED");
    await membership(tx,offer.projectId,offer.founderId,["FOUNDER"]);
    await ensureIndependentPartner(tx,offer.projectId,offer.founderId,actorId);
    const old=await tx.collabAgreement.findUnique({where:{offerId_communityId:{offerId,communityId}}});
    if(old)return {agreementId:old.id,state:old.state};
    if(offer.closedAt)fail(409,"OFFER_CLOSED");
    if(await tx.collabSealedAllowlist.findUnique({where:{projectId:offer.projectId}}))fail(409,"ALLOWLIST_SEALED");
    const pools=await tx.collabPool.findMany({where:{projectId:offer.projectId}});
    const available=(tier:string)=>{const p=pools.find(x=>x.tier===tier);return p?p.total-p.reserved-p.distributed:0;};
    if(offer.gtd>available("GTD")||offer.fcfs>available("FCFS"))fail(409,"INSUFFICIENT_AVAILABLE_SPOTS");
    const created=await tx.collabAgreement.create({data:{projectId:offer.projectId,proposedById:offer.founderId,requestId:randomUUID(),offerId,communityId,gtd:offer.gtd,fcfs:offer.fcfs,communityName:community.name,communityUrl:community.officialUrl,campaignPolicy:PROTECTED_POLICY,mintChain:offer.mintChain,mintAddress:offer.mintAddress}});
    await tx.auditLog.create({data:{actorUserId:actorId,action:"ADMIN_ACTION",entityType:"CollabWorkspace",entityId:offer.projectId,summary:"Verified community applied to founder offer",metadata:{offerId,agreementId:created.id,communityId,termsHash:collabTermsHash(created)}}});
    // The representative still explicitly accepts the full agreement in the inbox.
    // No budget is reserved until the founder separately approves.
    return {agreementId:created.id,state:created.state};
  });
}
