import { prisma } from "../../lib/prisma.js";
import { CollabError,lockProject,membership,activeUser } from "./workspace.service.js";
import { buildMintManifest } from "./mint-manifest-policy.js";
function fail(status:number,code:string):never{throw new CollabError(status,code);}
export async function sealAllowlist(projectId:string,userId:string){
 return prisma.$transaction(async tx=>{
  await lockProject(tx,projectId);await membership(tx,projectId,userId,["FOUNDER"]);
  const old=await tx.collabSealedAllowlist.findUnique({where:{projectId}});
  if(old)return old;
  if(await tx.collabOffer.findFirst({where:{projectId,closedAt:null}}))fail(409,"CLOSE_MARKETPLACE_FIRST");
  if(await tx.collabAgreement.findFirst({where:{projectId,state:{in:["PROPOSED","RESERVED"]}}}))fail(409,"UNRESOLVED_COLLABORATIONS");
  if(await tx.collabPool.findFirst({where:{projectId,reserved:{gt:0}}}))fail(409,"UNRESOLVED_RESERVATIONS");
  const target=await tx.collabMintTarget.findUnique({where:{projectId}});
  if(!target)fail(409,"MINT_TARGET_REQUIRED");
  const rows=await tx.protectedCollabAward.findMany({where:{projectId},select:{address:true,tier:true}});
  if(!rows.length)fail(409,"NO_INTERNAL_AWARDS");
  const pools=await tx.collabPool.findMany({where:{projectId}});
  if(pools.length!==2||pools.some(p=>p.distributed!==rows.filter(r=>r.tier===p.tier).length))fail(409,"AWARD_LEDGER_MISMATCH");
  const m=buildMintManifest(projectId,target.chain,target.address,rows);
  const sealed=await tx.collabSealedAllowlist.create({data:{projectId,chain:target.chain,address:target.address,commitment:m.commitment,merkleRoot:m.merkleRoot,entryCount:rows.length,sealedById:userId}});
  await tx.auditLog.create({data:{actorUserId:userId,action:"ADMIN_ACTION",entityType:"CollabWorkspace",entityId:projectId,summary:"Final internal allowlist sealed",metadata:{commitment:m.commitment,merkleRoot:m.merkleRoot,entryCount:rows.length}}});
  return sealed;
 });
}
export async function myMintProof(projectId:string,userId:string){
 return prisma.$transaction(async tx=>{
  await lockProject(tx,projectId);await activeUser(tx,userId);
  const award=await tx.protectedCollabAward.findUnique({where:{projectId_userId:{projectId,userId}},select:{address:true,tier:true}});
  if(!award)fail(404,"AWARD_NOT_FOUND");
  const seal=await tx.collabSealedAllowlist.findUnique({where:{projectId}});
  if(!seal)fail(409,"ALLOWLIST_NOT_SEALED");
  const rows=await tx.protectedCollabAward.findMany({where:{projectId},select:{address:true,tier:true}});
  const m=buildMintManifest(projectId,seal.chain,seal.address,rows);
  if(m.commitment!==seal.commitment||m.merkleRoot!==seal.merkleRoot||m.entries.length!==seal.entryCount)fail(409,"SEALED_ALLOWLIST_MISMATCH");
  const tier=m.metaplexCore?.tiers.find(t=>t.tier===award.tier);
  const solanaProof=tier?.entries.find(p=>p.address===award.address);
  return {projectId,chain:seal.chain,target:seal.address,commitment:seal.commitment,merkleRoot:seal.merkleRoot,leafEncoding:m.leafEncoding,award,proof:m.proofs.find(p=>p.address===award.address)??null,metaplexCore:tier&&solanaProof?{version:m.metaplexCore!.version,tier:tier.tier,root:tier.root,leafEncoding:m.metaplexCore!.leafEncoding,proof:solanaProof}:null,onChainEnforced:false};
 });
}
