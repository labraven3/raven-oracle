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


import { Wallet } from "ethers";
import { normalizeProofAddress, verifyBoundWalletProof } from "./wallet-proof-policy.js";
import { collabTermsHash } from "./partner-policy.js";
test("EVM EIP-191 proof binds exact chain, target, campaign and signer",async()=>{
  const wallet=Wallet.createRandom();
  const other=Wallet.createRandom();
  const address=normalizeProofAddress("eip155:1",wallet.address);
  const base={origin:"https://ravenoracle.xyz",campaignId:"c",entryId:"e",userId:"u",termsHash:"a".repeat(64),address,nonce:"n",expiresAt:new Date("2026-12-13T00:00:00Z"),mintChain:"eip155:1",mintAddress:other.address.toLowerCase()};
  const message=walletChallengeMessage(base),sig=await wallet.signMessage(message);
  assert.equal(verifyBoundWalletProof(base.mintChain,address,message,sig),true);
  assert.equal(verifyBoundWalletProof(base.mintChain,other.address.toLowerCase(),message,sig),false);
  assert.equal(verifyBoundWalletProof("eip155:8453",address,walletChallengeMessage({...base,mintChain:"eip155:8453"}),sig),false);
  assert.equal(verifyBoundWalletProof(base.mintChain,address,walletChallengeMessage({...base,mintAddress:address}),sig),false);
  assert.equal(verifyBoundWalletProof(null,address,message,sig),false);
  assert.throws(()=>normalizeProofAddress("eip155:1","1".repeat(32)));
  assert.throws(()=>normalizeProofAddress("eip155:1","0x"+"0".repeat(40)));
  const t={id:"a",projectId:"p",proposedById:"m",communityId:"c",communityName:"DAO",communityUrl:"https://example.org",gtd:1,fcfs:2,campaignPolicy:"raven-protected-v1"};
  assert.notEqual(collabTermsHash(t),collabTermsHash({...t,mintChain:base.mintChain,mintAddress:base.mintAddress}));
  assert.notEqual(collabTermsHash({...t,mintChain:base.mintChain,mintAddress:base.mintAddress}),collabTermsHash({...t,mintChain:"eip155:8453",mintAddress:base.mintAddress}));
});

test("rejects degenerate public keys and signatures; devnet signs the exact bound terms",()=>{
 const identity=Buffer.concat([Buffer.from([1]),Buffer.alloc(31)]);
 const address=encode(identity);
 const invalidSignature=Buffer.concat([identity,Buffer.alloc(32)]).toString("hex");
 assert.equal(verifySolanaProof(address,"ownership",invalidSignature),false);
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const valid=encode(publicKey.export({format:"der",type:"spki"}).subarray(-32));
 const data={origin:"https://staging.example.test",campaignId:"c",entryId:"e",userId:"u",termsHash:"a".repeat(64),address:valid,nonce:"n",expiresAt:new Date("2026-12-16T00:00:00Z"),mintChain:"solana:devnet",mintAddress:valid};
 const message=walletChallengeMessage(data),signature=sign(null,Buffer.from(message),privateKey).toString("hex");
 assert.equal(normalizeProofAddress("solana:devnet",valid),valid);
 assert.equal(verifyBoundWalletProof("solana:devnet",valid,message,signature),true);
 assert.equal(verifyBoundWalletProof("solana:mainnet",valid,walletChallengeMessage({...data,mintChain:"solana:mainnet"}),signature),false);
});
