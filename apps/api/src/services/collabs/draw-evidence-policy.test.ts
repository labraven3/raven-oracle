import assert from "node:assert/strict";
import { generateKeyPairSync,sign } from "node:crypto";
import {test} from "node:test";
import {verifyWitness,witnessMessage} from "./draw-evidence-policy.js";
test("independent witness signature binds exact receipt and must predate beacon by five minutes",()=>{
  const {publicKey,privateKey}=generateKeyPairSync("ed25519");
  const key=publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex");
  const frozenAt=new Date("2026-12-13T00:00:00Z"),beaconAt=new Date("2026-12-13T00:30:00Z");
  const target={campaignId:"campaign",receiptHash:"a".repeat(64),beaconRound:123,frozenAt,beaconAt};
  const payload={campaignId:target.campaignId,receiptHash:target.receiptHash,beaconRound:target.beaconRound,witnessedAt:new Date(frozenAt.getTime()+1000).toISOString()};
  const record={...payload,signature:sign(null,Buffer.from(witnessMessage(payload)),privateKey).toString("hex")};
  assert.equal(verifyWitness(target,record,key),true);
  assert.equal(verifyWitness({...target,beaconRound:124},record,key),false);
  assert.equal(verifyWitness({...target,receiptHash:"b".repeat(64)},record,key),false);
  const late={...payload,witnessedAt:beaconAt.toISOString()};
  assert.equal(verifyWitness(target,{...late,signature:sign(null,Buffer.from(witnessMessage(late)),privateKey).toString("hex")},key),false);
  assert.equal(verifyWitness(target,record,"0".repeat(64)),false);
});
