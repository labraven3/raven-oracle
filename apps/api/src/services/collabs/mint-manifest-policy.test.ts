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

test("Metaplex Core export separates tier roots, validates every path and keeps the original seal format",()=>{
 const a="Ur1CbWSGsXCdedknRbJsEk7urwAvu1uddmQv51nAnXB",b="GjwcWFQYzemBtpUoN5fMAP2FZviTtMRWCmrppGuTthJS",c="AT8nPwujHAD14cLojTcB1qdBzA1VXnT6LVGuUd6Y73Cy";
 const rows=[{address:a,tier:"GTD" as const},{address:b,tier:"GTD" as const},{address:c,tier:"FCFS" as const}];
 const m=buildMintManifest("p","solana:devnet",a,rows);
 assert.equal(m.merkleRoot,null);
 assert.ok(m.metaplexCore);
 const [gtd,fcfs]=m.metaplexCore.tiers;
 assert.ok(gtd?.root&&fcfs?.root);
 assert.notEqual(gtd.root,fcfs.root);
 for(const tier of m.metaplexCore.tiers)for(const entry of tier.entries)assert.equal(checkMintProof(tier.root!,entry.leaf,entry.proof),true);
 assert.equal(checkMintProof(gtd.root,fcfs.entries[0]!.leaf,fcfs.entries[0]!.proof),false);
 assert.deepEqual(m,buildMintManifest("p","solana:devnet",a,[...rows].reverse()));
 assert.notEqual(m.commitment,buildMintManifest("p","solana:mainnet",a,rows).commitment);
});
