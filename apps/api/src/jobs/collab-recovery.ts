import { prisma } from "../lib/prisma.js";
import { expireMissingSnapshot,recoveryEnabled } from "../services/collabs/recovery.service.js";
let running=false;
export async function processCampaignRecovery(){
  if(running||!recoveryEnabled())return;
  running=true;
  try{
    // Round alignment adds less than 3s to the 25-minute freeze window.
    const cutoff=new Date(Date.now()-25*60000-3000);
    const rows=await prisma.protectedCollabCampaign.findMany({where:{status:"OPEN",closesAt:{lt:cutoff},drawSnapshot:{is:null},drawEvidence:{is:null},settlement:{is:null},recovery:{is:null},agreement:{state:"RESERVED",mintChain:{not:null},mintAddress:{not:null},workspace:{project:{status:"APPROVED",category:"NFT",deletedAt:null}}}},select:{id:true},orderBy:[{closesAt:"asc"},{id:"asc"}],take:50});
    for(const row of rows){try{await expireMissingSnapshot(row.id);}catch(e){console.warn("[collab-recovery] deferred",row.id,e instanceof Error?e.message:"unknown");}}
  }catch(e){console.warn("[collab-recovery] worker error",e instanceof Error?e.message:"unknown");}
  finally{running=false;}
}
export function startCampaignRecoveryWorker(){
  if(!recoveryEnabled())return;
  void processCampaignRecovery();
  const timer=setInterval(()=>void processCampaignRecovery(),60000);timer.unref();return timer;
}
