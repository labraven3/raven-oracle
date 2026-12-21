import { createHash } from "node:crypto";
import { snapshotCommitment } from "./draw-policy.js";
import { canonicalCollectorJson, type CollectorCommitment } from "./collector-snapshot-policy.js";

// Pinned public mainnet parameters, from:
// https://docs.drand.love/blog/2023/10/16/quicknet-is-live/
// The BLS signature client is NOT integrated in this preview.
export const QUICKNET = Object.freeze({
  chainHash: "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  publicKey: "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a",
  genesisMs: 1692803367000,
  periodMs: 3000,
  scheme: "bls-unchained-g1-rfc9380",
});
export const DRAW_PREVIEW_VERSION = "raven-draw-preview-v1";
export const MAX_CANDIDATES = 10000;
export const FREEZE_LEAD_MS = 300000;
const sha = (v:string) => createHash("sha256").update(v,"utf8").digest("hex");
export function fixedBeaconPlan(closesAt:Date) {
  const target = closesAt.getTime()+30*60000;
  const round = Math.ceil((target-QUICKNET.genesisMs)/QUICKNET.periodMs)+1;
  if(!Number.isSafeInteger(round)||round<1||round>2147483647)throw new Error("INVALID_BEACON_TIME");
  const beaconAt = new Date(QUICKNET.genesisMs+(round-1)*QUICKNET.periodMs);
  return {beaconRound:round,beaconAt,freezeBy:new Date(beaconAt.getTime()-FREEZE_LEAD_MS),beaconChainHash:QUICKNET.chainHash};
}
export function canFreeze(closesAt:Date,now:Date):boolean {
  return Number.isFinite(now.getTime())&&now>=closesAt&&now<=fixedBeaconPlan(closesAt).freezeBy;
}
// Publish no wallet addresses, signatures, account IDs, or Discord identities.
// The secret challenge nonce prevents practical guessing of wallet commitments.
export function walletCommitment(campaignId:string,entryId:string,address:string,nonce:string):string {
  if(!/^[a-f0-9]{64}$/.test(nonce))throw new Error("INVALID_WALLET_NONCE");
  return sha(JSON.stringify(["raven-wallet-commitment-v1",campaignId,entryId,address,nonce]));
}
export type PublicCandidate={id:string;wallet:string};
export function buildSnapshot(input:{campaignId:string;termsHash:string;closesAt:Date;frozenAt:Date;gtd:number;fcfs:number;candidates:readonly PublicCandidate[];collectorCommitment?:CollectorCommitment|null}) {
  if(!canFreeze(input.closesAt,input.frozenAt))throw new Error("FREEZE_WINDOW_MISSED");
  if(input.candidates.length>MAX_CANDIDATES||input.candidates.some(c=>!/^[a-f0-9]{64}$/.test(c.wallet)))throw new Error("INVALID_CANDIDATES");
  if(![input.gtd,input.fcfs].every(n=>Number.isSafeInteger(n)&&n>=0))throw new Error("INVALID_ALLOCATION");
  const plan=fixedBeaconPlan(input.closesAt);
  const candidates=[...input.candidates].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const snapshotHash=snapshotCommitment(candidates);
  const receipt=[DRAW_PREVIEW_VERSION,input.campaignId,input.termsHash,input.closesAt.toISOString(),input.frozenAt.toISOString(),input.gtd,input.fcfs,plan.beaconChainHash,plan.beaconRound,plan.beaconAt.toISOString(),snapshotHash,candidates.length];
  // Advisory evidence is witnessed, but must NOT reseed or filter the draw.
  const receiptHash=sha(JSON.stringify(input.collectorCommitment?[...receipt,"collector-advisory",canonicalCollectorJson(input.collectorCommitment)]:receipt));
  return {algorithmVersion:DRAW_PREVIEW_VERSION,snapshotHash,receiptHash,candidateCount:candidates.length,candidates,gtd:input.gtd,fcfs:input.fcfs,beaconChainHash:plan.beaconChainHash,beaconRound:plan.beaconRound,beaconAt:plan.beaconAt,frozenAt:input.frozenAt};
}
