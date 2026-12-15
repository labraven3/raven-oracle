import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { CollabError,lockProject } from "./workspace.service.js";
import { fixedBeaconPlan } from "./snapshot-policy.js";
import { mayExpireMissingSnapshot } from "./recovery-policy.js";
import { applyAllocationAction } from "./allocation-policy.js";
function fail(status:number,code:string):never{throw new CollabError(status,code);}

export function recoveryEnabled(){
  return env.COLLAB_PLANNING_ENABLED==="true"&&env.COLLAB_SNAPSHOT_ENABLED==="true"&&env.COLLAB_RECOVERY_ENABLED==="true";
}
// No user-facing mutation endpoint or discretionary admin override.
export async function expireMissingSnapshot(campaignId:string){
  if(!recoveryEnabled())fail(503,"RECOVERY_DISABLED");
  const pre=await prisma.protectedCollabCampaign.findUnique({where:{id:campaignId},select:{agreement:{select:{projectId:true}}}});
  if(!pre)fail(404,"CAMPAIGN_NOT_AVAILABLE");
  return prisma.$transaction(async tx=>{
    await lockProject(tx,pre.agreement.projectId);
    const c=await tx.protectedCollabCampaign.findUnique({where:{id:campaignId},include:{agreement:true,drawSnapshot:true,drawEvidence:true,settlement:true,recovery:true}});
    if(!c)fail(404,"CAMPAIGN_NOT_AVAILABLE");
    if(c.recovery)return c.recovery;
    const a=c.agreement;
    if(c.status!=="OPEN"||a.state!=="RESERVED"||!a.mintChain||!a.mintAddress)fail(409,"RECOVERY_NOT_APPLICABLE");
    if(c.drawSnapshot||c.drawEvidence||c.settlement||await tx.protectedCollabAward.count({where:{campaignId}}))fail(409,"DRAW_RECORD_EXISTS");
    const now=new Date(),plan=fixedBeaconPlan(c.closesAt);
    if(!mayExpireMissingSnapshot(c.closesAt,now,false))fail(409,"SNAPSHOT_DEADLINE_NOT_PASSED");
    if(await tx.collabSealedAllowlist.findUnique({where:{projectId:a.projectId}}))fail(409,"ALLOWLIST_SEALED");
    // Verify both campaign reservation and aggregate ledger conservation before releasing.
    for(const [tier,count] of [["GTD",a.gtd],["FCFS",a.fcfs]] as const){
      if(!count)continue;
      const where={projectId_tier:{projectId:a.projectId,tier}};
      const pool=await tx.collabPool.findUnique({where});
      const events=await tx.collabLedgerEvent.findMany({where:{agreementId:a.id,tier}});
      if(!pool||events.length!==1||events[0]?.action!=="RESERVE"||events[0].count!==count)fail(409,"RESERVATION_MISMATCH");
      const totals=await tx.collabLedgerEvent.groupBy({by:["action"],where:{tier,agreement:{projectId:a.projectId}},_sum:{count:true}});
      const sum=(action:string)=>totals.find(x=>x.action===action)?._sum.count??0;
      if(pool.reserved!==sum("RESERVE")-sum("RELEASE")-sum("DISTRIBUTE")||pool.distributed!==sum("DISTRIBUTE"))fail(409,"LEDGER_BALANCE_MISMATCH");
      const next=applyAllocationAction({kind:tier,total:pool.total,reserved:pool.reserved,distributed:pool.distributed},"RELEASE",count,"SYSTEM");
      await tx.collabPool.update({where,data:{reserved:next.reserved}});
      await tx.collabLedgerEvent.create({data:{agreementId:a.id,tier,action:"RELEASE",count,actorUserId:null}});
    }
    const recovery=await tx.protectedCampaignRecovery.create({data:{campaignId,reason:"SNAPSHOT_DEADLINE_MISSED",freezeBy:plan.freezeBy,beaconRound:plan.beaconRound,releasedGtd:a.gtd,releasedFcfs:a.fcfs,recoveredAt:now}});
    await tx.collabAgreement.update({where:{id:a.id},data:{state:"CANCELLED"}});
    await tx.protectedCollabCampaign.update({where:{id:campaignId},data:{status:"CANCELLED"}});
    return recovery;
  },{maxWait:10000,timeout:30000});
}
