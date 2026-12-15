import { prisma } from "../lib/prisma.js";
import { autoApprovalEnabled,decide } from "../services/collabs/workspace.service.js";
let running=false;
export async function processCollabApprovals(){
 if(running||!autoApprovalEnabled())return;
 running=true;
 try{
  const rows=await prisma.collabAgreement.findMany({where:{state:"PROPOSED",acceptance:{isNot:null},community:{revokedAt:null},offer:{is:{closedAt:null,maxAutoCampaigns:{gt:0}}}},select:{id:true,projectId:true,offer:{select:{founderId:true}}},orderBy:[{acceptance:{acceptedAt:"asc"}},{id:"asc"}],take:25});
  for(const row of rows){if(!row.offer)continue;try{await decide(row.projectId,row.id,row.offer.founderId,"RESERVE",true);}catch(e){console.warn("[collab-auto] deferred",row.id,e instanceof Error?e.message:"unknown");}}
 }catch(e){console.warn("[collab-auto] worker error",e instanceof Error?e.message:"unknown");}
 finally{running=false;}
}
export function startCollabApprovalWorker(){if(!autoApprovalEnabled())return;void processCollabApprovals();const timer=setInterval(()=>void processCollabApprovals(),30000);timer.unref();return timer;}
