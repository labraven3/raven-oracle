import assert from "node:assert/strict";
import {test} from "node:test";
import { QUICKNET,fixedBeaconPlan,canFreeze,walletCommitment,buildSnapshot } from "./snapshot-policy.js";
const close=new Date("2026-12-16T00:00:00.123Z");
test("fixed future round, exact genesis formula and strict freeze deadline",()=>{
  const p=fixedBeaconPlan(close);
  assert.ok(p.beaconAt.getTime()>=close.getTime()+1800000);
  assert.ok(p.beaconAt.getTime()<close.getTime()+1803000);
  assert.equal(p.beaconAt.getTime(),QUICKNET.genesisMs+(p.beaconRound-1)*QUICKNET.periodMs);
  assert.equal(canFreeze(close,new Date(close.getTime()-1)),false);
  assert.equal(canFreeze(close,close),true);
  assert.equal(canFreeze(close,p.freezeBy),true);
  assert.equal(canFreeze(close,new Date(p.freezeBy.getTime()+1)),false);
});
test("snapshot and receipt bind candidates, quantities, campaign, time and round",()=>{
  const candidates=[{id:"a",wallet:walletCommitment("c","a","wallet1","a".repeat(64))},{id:"b",wallet:walletCommitment("c","b","wallet2","b".repeat(64))}];
  const input={campaignId:"c",termsHash:"t",closesAt:close,frozenAt:close,gtd:1,fcfs:1,candidates};
  const snapshot=buildSnapshot(input);
  assert.deepEqual(snapshot,buildSnapshot({...input,candidates:[...candidates].reverse()}));
  assert.notEqual(snapshot.receiptHash,buildSnapshot({...input,gtd:2}).receiptHash);
  assert.notEqual(snapshot.receiptHash,buildSnapshot({...input,campaignId:"other"}).receiptHash);
  assert.notEqual(snapshot.receiptHash,buildSnapshot({...input,frozenAt:new Date(close.getTime()+1)}).receiptHash);
  assert.notEqual(snapshot.snapshotHash,buildSnapshot({...input,candidates:candidates.slice(1)}).snapshotHash);
  assert.throws(()=>buildSnapshot({...input,frozenAt:new Date(fixedBeaconPlan(close).beaconAt)}),/FREEZE_WINDOW_MISSED/);
  assert.throws(()=>buildSnapshot({...input,candidates:[{id:"a",wallet:"wallet1"}]}),/INVALID_CANDIDATES/);
  assert.throws(()=>buildSnapshot({...input,candidates:[...candidates,candidates[0]!]}),/INVALID_DRAW_SNAPSHOT/);
  assert.notEqual(walletCommitment("c","a","wallet1","a".repeat(64)),walletCommitment("c","a","wallet1","b".repeat(64)));
  assert.ok(!JSON.stringify(snapshot).includes("wallet1"));
});
