import { createHash } from "node:crypto";
import { selectProtectedWinners, snapshotCommitment, type DrawEntry } from "./draw-policy.js";
import { applyAllocationAction,type AllocationBalance } from "./allocation-policy.js";
export const SETTLEMENT_VERSION="raven-settlement-v1";
export function settlementSelection(candidates:readonly DrawEntry[],snapshotHash:string,seed:string,gtd:number,fcfs:number,excluded:readonly string[]){
  if(snapshotCommitment(candidates)!==snapshotHash)throw Error("SNAPSHOT_MISMATCH");
  const ids=new Set(candidates.map(c=>c.id)),blocked=new Set(excluded);
  if(blocked.size!==excluded.length||excluded.some(id=>!ids.has(id)))throw Error("INVALID_EXCLUSIONS");
  // Preserve the original ranking commitment even when removing previous winners.
  const full=selectProtectedWinners(candidates,snapshotHash,seed,candidates.length,0).gtd.filter(id=>!blocked.has(id));
  if(!Number.isSafeInteger(gtd)||!Number.isSafeInteger(fcfs)||gtd<0||fcfs<0)throw Error("INVALID_ALLOCATION");
  const guaranteed=full.slice(0,gtd), firstCome=full.slice(guaranteed.length,guaranteed.length+fcfs);
  return {gtd:guaranteed,fcfs:firstCome,unfilledGtd:gtd-guaranteed.length,unfilledFcfs:fcfs-firstCome.length};
}
export function settleBalance(balance:AllocationBalance,reservedForCampaign:number,awarded:number){
  if(!Number.isSafeInteger(reservedForCampaign)||!Number.isSafeInteger(awarded)||awarded<0||reservedForCampaign<0||awarded>reservedForCampaign||reservedForCampaign>balance.reserved)throw Error("INVALID_SETTLEMENT_BALANCE");
  let next=balance;
  if(awarded)next=applyAllocationAction(next,"DISTRIBUTE",awarded,"SYSTEM");
  const released=reservedForCampaign-awarded;
  if(released)next=applyAllocationAction(next,"RELEASE",released,"SYSTEM");
  return {balance:next,released};
}
export function canonicalAllowlist(projectId:string,chain:string,target:string,rows:readonly {address:string;tier:"GTD"|"FCFS"}[]){
  if(new Set(rows.map(r=>r.address)).size!==rows.length)throw Error("DUPLICATE_ALLOWLIST_ADDRESS");
  const entries=[...rows].sort((a,b)=>a.address<b.address?-1:a.address>b.address?1:0).map(r=>({address:r.address,tier:r.tier}));
  const commitment=createHash("sha256").update(JSON.stringify(["raven-allowlist-v1",projectId,chain,target,entries.map(r=>[r.address,r.tier])])).digest("hex");
  return {version:"raven-allowlist-v1",projectId,chain,target,entries,commitment};
}
