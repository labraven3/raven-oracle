import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {test} from "node:test";
import {decodeSolanaAddress,verifySolanaProof,walletChallengeMessage} from "./wallet-proof-policy.js";
import {snapshotCommitment,selectProtectedWinners} from "./draw-policy.js";
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function encode(raw:Buffer){let x=BigInt("0x"+raw.toString("hex")),s="";while(x>0n){s=alphabet[Number(x%58n)]+s;x/=58n;}let i=0;while(raw[i]===0&&i<raw.length)i++;return "1".repeat(i)+s;}
test("real Ed25519 message signature binds wallet, nonce and exact terms",()=>{
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  const bytes=publicKey.export({format:"der",type:"spki"}).subarray(-32);
  const address=encode(bytes);
  assert.deepEqual(decodeSolanaAddress(address),bytes);
  const data={origin:"https://ravenoracle.xyz",campaignId:"c",entryId:"e",userId:"u",termsHash:"a".repeat(64),address,nonce:"n",expiresAt:new Date("2026-12-13T00:00:00Z")};
  const message=walletChallengeMessage(data),signature=sign(null,Buffer.from(message),privateKey).toString("hex");
  assert.equal(verifySolanaProof(address,message,signature),true);
  assert.equal(verifySolanaProof(address,walletChallengeMessage({...data,nonce:"other"}),signature),false);
  assert.equal(verifySolanaProof(address,walletChallengeMessage({...data,campaignId:"other"}),signature),false);
  assert.equal(verifySolanaProof("1".repeat(32),message,signature),false);
  assert.equal(verifySolanaProof(address,message,"ff".repeat(64)),false);
  assert.throws(()=>decodeSolanaAddress("0".repeat(32)));
});
test("draw is deterministic, order independent, distinct across tiers and binds snapshot",()=>{
  const entries=Array.from({length:5},(_,i)=>({id:"e"+i,wallet:"w"+i}));
  const commitment=snapshotCommitment(entries),seed="f".repeat(64);
  assert.equal(snapshotCommitment([...entries].reverse()),commitment);
  const result=selectProtectedWinners(entries,commitment,seed,2,4);
  assert.deepEqual(result,selectProtectedWinners([...entries].reverse(),commitment,seed,2,4));
  assert.equal(new Set([...result.gtd,...result.fcfs]).size,5);
  assert.equal(result.unfilledFcfs,1);
  assert.throws(()=>selectProtectedWinners(entries.slice(1),commitment,seed,2,4),/SNAPSHOT_MISMATCH/);
  assert.throws(()=>snapshotCommitment([...entries,entries[0]!]),/INVALID_DRAW_SNAPSHOT/);
});
