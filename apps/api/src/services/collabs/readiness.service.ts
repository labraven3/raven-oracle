import type {Prisma} from "@prisma/client";
import {prisma} from "../../lib/prisma.js";
import {env} from "../../config/env.js";
import {activeUser,CollabError} from "./workspace.service.js";
import {readinessWarnings,httpsConfigured,type ReadinessConfig} from "./readiness-policy.js";

export async function collabReadiness(actorId:string){
 return prisma.$transaction(async tx=>{
  const actor=await activeUser(tx,actorId);
  if(actor.role!=="ADMIN")throw new CollabError(403,"ADMIN_REQUIRED");
  const on=(value:string)=>value==="true";
  const config:ReadinessConfig={
   planning:on(env.COLLAB_PLANNING_ENABLED),snapshot:on(env.COLLAB_SNAPSHOT_ENABLED),recovery:on(env.COLLAB_RECOVERY_ENABLED),evidence:on(env.COLLAB_EVIDENCE_ENABLED),settlement:on(env.COLLAB_SETTLEMENT_ENABLED),automation:on(env.COLLAB_AUTO_APPROVAL_ENABLED),mintObservation:on(env.COLLAB_MINT_OBSERVATION_ENABLED),aiDraft:on(env.COLLAB_AI_DRAFT_ENABLED),
   discordConfigured:Boolean(env.DISCORD_BOT_TOKEN),witnessConfigured:httpsConfigured(env.COLLAB_WITNESS_URL)&&Boolean(env.COLLAB_WITNESS_PUBLIC_KEY),rpcConfigured:httpsConfigured(env.COLLAB_MINT_RPC_URL)&&Boolean(env.COLLAB_MINT_RPC_CHAIN),aiConfigured:Boolean(env.COLLAB_AI_API_KEY&&env.COLLAB_AI_MODEL)
  };
  const now=new Date(),grace=new Date(now.getTime()-5*60000);
  const active:Prisma.ProtectedCollabCampaignWhereInput={status:"OPEN",agreement:{state:"RESERVED"}};
  const missing:Prisma.ProtectedCollabCampaignWhereInput={...active,closesAt:{lt:new Date(now.getTime()-25*60000-3000)},drawSnapshot:{is:null}};
  const evidence:Prisma.ProtectedCollabCampaignWhereInput={...active,drawSnapshot:{is:{beaconAt:{lt:grace}}},drawEvidence:{is:null}};
  const settlement:Prisma.ProtectedCollabCampaignWhereInput={...active,agreement:{state:"RESERVED",mintChain:{not:null},mintAddress:{not:null}},drawEvidence:{is:{verifiedAt:{lt:grace}}},settlement:{is:null}};
  const blocked:Prisma.ProtectedCollabCampaignWhereInput={...active,agreement:{state:"RESERVED",OR:[{community:{is:null}},{community:{is:{revokedAt:{not:null}}}},{workspace:{project:{OR:[{status:{not:"APPROVED"}},{category:{not:"NFT"}},{deletedAt:{not:null}}]}}}]}};
  const sample={id:true,closesAt:true,agreement:{select:{projectId:true,workspace:{select:{project:{select:{name:true}}}}}}} satisfies Prisma.ProtectedCollabCampaignSelect;
  const [workspaces,communities,activeCampaigns,settled,recovered,sealed,issues]=await Promise.all([
   tx.collabWorkspace.count(),tx.collabCommunity.count({where:{revokedAt:null}}),tx.protectedCollabCampaign.count({where:active}),tx.protectedCollabSettlement.count(),tx.protectedCampaignRecovery.count(),tx.collabSealedAllowlist.count(),
   Promise.all(([["MISSED_SNAPSHOT",missing],["EVIDENCE_OVERDUE",evidence],["SETTLEMENT_OVERDUE",settlement],["REVIEW_REQUIRED",blocked]] as const).map(async ([kind,where])=>({kind,count:await tx.protectedCollabCampaign.count({where}),samples:await tx.protectedCollabCampaign.findMany({where,select:sample,orderBy:[{closesAt:"asc"},{id:"asc"}],take:10})})))
  ]);
  return {asOf:now.toISOString(),config,warnings:readinessWarnings(config),counts:{workspaces,communities,activeCampaigns,settled,recovered,sealed},issues,liveServicesVerified:false,productionReady:false};
 },{maxWait:5000,timeout:15000});
}
