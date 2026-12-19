import { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { CollabError,lockProject,activeUser } from "./workspace.service.js";
import { normalizeMintAddress } from "./wallet-proof-policy.js";

export async function reviewMintTarget(projectId:string,adminId:string,input:{chain:string;address:string;verificationNote:string}) {
  if(env.RAVEN_STAGING_MODE==="true"&&!["eip155:11155111","eip155:84532","solana:devnet"].includes(input.chain))throw new CollabError(400,"STAGING_TESTNET_REQUIRED");
  let address:string;
  try{address=normalizeMintAddress(input.chain,input.address);}catch{throw new CollabError(400,"INVALID_MINT_TARGET");}
  return prisma.$transaction(async tx=>{
    await lockProject(tx,projectId);
    const admin=await activeUser(tx,adminId);
    if(admin.role!=="ADMIN")throw new CollabError(403,"ADMIN_REQUIRED");
    const founder=await tx.collabMembership.findFirst({where:{projectId,role:"FOUNDER"}});
    if(!founder)throw new CollabError(409,"VERIFIED_FOUNDER_REQUIRED");
    if(founder.userId===adminId)throw new CollabError(403,"SELF_VERIFICATION_FORBIDDEN");
    await activeUser(tx,founder.userId);
    const old=await tx.collabMintTarget.findUnique({where:{projectId}});
    if(old){
      if(old.chain!==input.chain||old.address!==address)throw new CollabError(409,"MINT_TARGET_LOCKED");
      return {chain:old.chain,address:old.address,reviewedAt:old.reviewedAt};
    }
    // The project lock serializes this check with preview proposal and reservation.
    if(await tx.collabAgreement.findFirst({where:{projectId,state:{in:["PROPOSED","RESERVED"]},NOT:{collectorTerms:{equals:Prisma.DbNull}}},select:{id:true}}))
      throw new CollabError(409,"RESOLVE_COLLECTOR_PREVIEWS_FIRST");
    if(await tx.collabMintTarget.findUnique({where:{chain_address:{chain:input.chain,address}}}))throw new CollabError(409,"MINT_TARGET_ALREADY_BOUND");
    const target=await tx.collabMintTarget.create({data:{projectId,chain:input.chain,address,reviewedById:adminId}});
    await tx.auditLog.create({data:{actorUserId:adminId,action:"ADMIN_ACTION",entityType:"CollabWorkspace",entityId:projectId,summary:"Manually reviewed mint target locked",metadata:{chain:target.chain,address,verificationNote:input.verificationNote}}});
    return {chain:target.chain,address:target.address,reviewedAt:target.reviewedAt};
  });
}
