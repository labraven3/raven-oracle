import { createHash, createPublicKey, verify } from "node:crypto";
import { HttpCachingChain, HttpChainClient, fetchBeacon } from "drand-client";
import { QUICKNET } from "./snapshot-policy.js";

export type WitnessRecord={campaignId:string;receiptHash:string;beaconRound:number;witnessedAt:string;signature:string};
export type EvidenceTarget={campaignId:string;receiptHash:string;beaconRound:number;beaconAt:Date;frozenAt:Date};
export function witnessMessage(r:Omit<WitnessRecord,"signature">):string {
  return JSON.stringify(["raven-independent-witness-v1",r.campaignId,r.receiptHash,r.beaconRound,r.witnessedAt]);
}
export function verifyWitness(target:EvidenceTarget,r:WitnessRecord,key:string):boolean{
  try{
    if(!/^[a-f0-9]{64}$/.test(key)||!/^[a-f0-9]{128}$/.test(r.signature)||r.campaignId!==target.campaignId||r.receiptHash!==target.receiptHash||r.beaconRound!==target.beaconRound)return false;
    const time=new Date(r.witnessedAt);
    if(!Number.isFinite(time.getTime())||time.toISOString()!==r.witnessedAt||time<target.frozenAt||time.getTime()>target.beaconAt.getTime()-300000)return false;
    const pub=createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),Buffer.from(key,"hex")]),format:"der",type:"spki"});
    return verify(null,Buffer.from(witnessMessage(r)),pub,Buffer.from(r.signature,"hex"));
  }catch{return false;}
}
export async function fetchVerifiedQuicknet(round:number){
  if(!Number.isSafeInteger(round)||round<=0)throw Error("INVALID_BEACON_ROUND");
  const options={disableBeaconVerification:false,noCache:false,chainVerificationParams:{chainHash:QUICKNET.chainHash,publicKey:QUICKNET.publicKey}};
  const chain=new HttpCachingChain("https://drand.cloudflare.com/"+QUICKNET.chainHash,options);
  const info=await chain.info();
  if(info.hash!==QUICKNET.chainHash||info.public_key!==QUICKNET.publicKey||info.period*1000!==QUICKNET.periodMs||info.genesis_time*1000!==QUICKNET.genesisMs||info.schemeID!==QUICKNET.scheme)throw Error("BEACON_CHAIN_MISMATCH");
  const client=new HttpChainClient(chain,options);
  const b=await fetchBeacon(client,round);
  if(b.round!==round||!/^[a-f0-9]{96}$/.test(b.signature))throw Error("BEACON_RESPONSE_MISMATCH");
  const randomness=createHash("sha256").update(Buffer.from(b.signature,"hex")).digest("hex");
  if(b.randomness!==randomness)throw Error("BEACON_RANDOMNESS_MISMATCH");
  return {round,signature:b.signature,randomness};
}
