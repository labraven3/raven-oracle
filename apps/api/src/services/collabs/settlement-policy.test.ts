import assert from "node:assert/strict";
import {test} from "node:test";
import {snapshotCommitment,selectProtectedWinners} from "./draw-policy.js";
import {settlementSelection,settleBalance,canonicalAllowlist} from "./settlement-policy.js";
test("previous winner exclusion preserves original ranking and fills only available tiers",()=>{
 const entries=Array.from({length:5},(_,i)=>({id:"e"+i,wallet:"w"+i})),hash=snapshotCommitment(entries),seed="a".repeat(64);
 const rank=selectProtectedWinners(entries,hash,seed,5,0).gtd;
 const excluded=[rank[0]!],result=settlementSelection(entries,hash,seed,2,3,excluded);
 assert.deepEqual([...result.gtd,...result.fcfs],rank.slice(1));
 assert.equal(result.unfilledFcfs,1);
 assert.throws(()=>settlementSelection(entries,hash,seed,2,3,["unknown"]));
});
test("settlement conserves project budget and releases shortages",()=>{
 const p={kind:"GTD" as const,total:100,reserved:70,distributed:10};
 assert.deepEqual(settleBalance(p,50,40),{balance:{kind:"GTD",total:100,reserved:20,distributed:50},released:10});
 assert.throws(()=>settleBalance(p,50,51));
});
test("canonical allowlist binds project, chain, target, tier and address",()=>{
 const rows=[{address:"b",tier:"FCFS" as const},{address:"a",tier:"GTD" as const}];
 const a=canonicalAllowlist("p","chain","target",rows);
 assert.equal(a.commitment,canonicalAllowlist("p","chain","target",[...rows].reverse()).commitment);
 assert.notEqual(a.commitment,canonicalAllowlist("p","chain","other",rows).commitment);
 assert.throws(()=>canonicalAllowlist("p","chain","target",[...rows,rows[0]!]));
});
