import { Prisma } from "@prisma/client";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { freezeProtectedSnapshot } from "../services/collabs/snapshot.service.js";

let running=false;
export async function processProtectedSnapshots(){
  if(running||env.COLLAB_PLANNING_ENABLED!=="true"||env.COLLAB_SNAPSHOT_ENABLED!=="true")return;
  running=true;
  try{
    const now=new Date();
    // Outside the immutable time window we fail closed, not choose a new round.
    const rows=await prisma.protectedCollabCampaign.findMany({where:{status:"OPEN",closesAt:{lte:now,gte:new Date(now.getTime()-25*60000)},drawSnapshot:{is:null},agreement:{collectorTerms:{equals:Prisma.DbNull},state:"RESERVED",community:{revokedAt:null},workspace:{project:{status:"APPROVED",deletedAt:null}}}},select:{id:true},orderBy:{closesAt:"asc"},take:25});
    for(const row of rows){
      try{await freezeProtectedSnapshot(row.id);}catch(error){console.warn("[protected-snapshot] failed",row.id,error instanceof Error?error.message:"unknown error");}
    }
  }catch(error){console.error("[protected-snapshot] worker failed",error instanceof Error?error.message:"unknown error");}
  finally{running=false;}
}
export function startProtectedSnapshotWorker(){
  if(env.COLLAB_PLANNING_ENABLED!=="true"||env.COLLAB_SNAPSHOT_ENABLED!=="true")return;
  void processProtectedSnapshots();
  const timer=setInterval(()=>void processProtectedSnapshots(),30000);
  timer.unref();
  return timer;
}
