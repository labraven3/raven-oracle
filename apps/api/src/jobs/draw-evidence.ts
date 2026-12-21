import { Prisma } from "@prisma/client";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { settleProtectedCampaign } from "../services/collabs/settlement.service.js";
import { buildDrawEvidence } from "../services/collabs/draw-evidence.service.js";
let running=false;
export async function processDrawEvidence(){
  if(running||env.COLLAB_EVIDENCE_ENABLED!=="true"||env.COLLAB_SNAPSHOT_ENABLED!=="true"||env.COLLAB_PLANNING_ENABLED!=="true"||!env.COLLAB_WITNESS_URL||!env.COLLAB_WITNESS_PUBLIC_KEY)return;
  running=true;
  try{
    const rows=await prisma.protectedCollabCampaign.findMany({where:{status:"OPEN",drawEvidence:{is:null},drawSnapshot:{is:{beaconAt:{lte:new Date()}}},agreement:{collectorTerms:{equals:Prisma.DbNull},state:"RESERVED",community:{revokedAt:null},workspace:{project:{status:"APPROVED",deletedAt:null}}}},orderBy:{closesAt:"asc"},select:{id:true},take:10});
    for(const row of rows){try{await buildDrawEvidence(row.id);}catch(e){console.warn("[draw-evidence] unavailable",row.id,e instanceof Error?e.message:"unknown");}}
    if(env.COLLAB_SETTLEMENT_ENABLED==="true"){
      const ready=await prisma.protectedCollabCampaign.findMany({where:{status:"OPEN",settlement:{is:null},drawEvidence:{isNot:null},agreement:{collectorTerms:{equals:Prisma.DbNull},state:"RESERVED",mintChain:{not:null}}},select:{id:true},orderBy:[{closesAt:"asc"},{id:"asc"}],take:10});
      for(const row of ready){try{await settleProtectedCampaign(row.id);}catch(e){console.warn("[settlement] unavailable",row.id,e instanceof Error?e.message:"unknown");}}
    }
  }catch(e){console.warn("[draw-evidence] worker error",e instanceof Error?e.message:"unknown");}
  finally{running=false;}
}
export function startDrawEvidenceWorker(){
  if(env.COLLAB_EVIDENCE_ENABLED!=="true")return;
  void processDrawEvidence();
  const timer=setInterval(()=>void processDrawEvidence(),60000);timer.unref();return timer;
}
