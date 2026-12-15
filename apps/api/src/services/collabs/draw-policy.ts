import { createHash } from "node:crypto";

export type DrawEntry = { id: string; wallet: string };
const sha=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");
export function snapshotCommitment(entries: readonly DrawEntry[]): string {
  const sorted=[...entries].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if(sorted.some(e=>!e.id||!e.wallet)||new Set(sorted.map(e=>e.id)).size!==sorted.length||new Set(sorted.map(e=>e.wallet)).size!==sorted.length)throw new Error("INVALID_DRAW_SNAPSHOT");
  return sha(JSON.stringify(["raven-draw-snapshot-v1",sorted.map(e=>[e.id,e.wallet])]));
}
// Pure, reproducible ranking. Entropy MUST come from an independently verified
// future beacon after a publicly committed snapshot. This module never fetches,
// validates or chooses a beacon and must not be used for live distribution yet.
export function selectProtectedWinners(entries:readonly DrawEntry[],expectedCommitment:string,seed:string,gtd:number,fcfs:number) {
  if(!/^[a-f0-9]{64}$/.test(seed)||!Number.isSafeInteger(gtd)||!Number.isSafeInteger(fcfs)||gtd<0||fcfs<0)throw new Error("INVALID_DRAW_PARAMETERS");
  if(snapshotCommitment(entries)!==expectedCommitment)throw new Error("SNAPSHOT_MISMATCH");
  const ranked=entries.map(e=>({id:e.id,rank:sha(JSON.stringify(["raven-draw-rank-v1",expectedCommitment,seed,e.id]))})).sort((a,b)=>a.rank<b.rank?-1:a.rank>b.rank?1:a.id<b.id?-1:a.id>b.id?1:0);
  const guaranteed=ranked.slice(0,gtd).map(e=>e.id);
  const firstCome=ranked.slice(guaranteed.length,guaranteed.length+Math.min(fcfs,ranked.length-guaranteed.length)).map(e=>e.id);
  return {gtd:guaranteed,fcfs:firstCome,unfilledGtd:gtd-guaranteed.length,unfilledFcfs:fcfs-firstCome.length};
}
