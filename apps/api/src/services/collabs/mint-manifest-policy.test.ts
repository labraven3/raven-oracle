import assert from "node:assert/strict";
import {test} from "node:test";
import {buildMintManifest,checkMintProof,mintLeaf} from "./mint-manifest-policy.js";
test("all EVM proof paths verify, including odd nodes, and bind wallet, tier, chain and contract",()=>{
 const chain="eip155:8453",target="0x"+"11".repeat(20);
 const rows=[{address:"0x"+"22".repeat(20),tier:"GTD" as const},{address:"0x"+"33".repeat(20),tier:"FCFS" as const},{address:"0x"+"44".repeat(20),tier:"GTD" as const}];
 const m=buildMintManifest("p",chain,target,rows);
 assert.ok(m.merkleRoot);
 for(const p of m.proofs)assert.equal(checkMintProof(m.merkleRoot!,p.leaf,p.proof),true);
 assert.equal(m.merkleRoot,buildMintManifest("p",chain,target,[...rows].reverse()).merkleRoot);
 assert.notEqual(mintLeaf(chain,target,rows[0]!),mintLeaf(chain,target,{...rows[0]!,tier:"FCFS"}));
 assert.notEqual(m.merkleRoot,buildMintManifest("p","eip155:1",target,rows).merkleRoot);
 assert.equal(checkMintProof(m.merkleRoot!,mintLeaf(chain,"0x"+"55".repeat(20),rows[0]!),m.proofs[0]!.proof),false);
 assert.throws(()=>buildMintManifest("p",chain,target,[]));
});
