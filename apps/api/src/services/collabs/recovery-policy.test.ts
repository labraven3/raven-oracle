import assert from "node:assert/strict";
import {test} from "node:test";
import {fixedBeaconPlan} from "./snapshot-policy.js";
import {mayExpireMissingSnapshot} from "./recovery-policy.js";
test("expiry is strictly after deadline, never with a draw record",()=>{
 const close=new Date("2026-12-16T00:00:00.123Z"),deadline=fixedBeaconPlan(close).freezeBy;
 assert.equal(mayExpireMissingSnapshot(close,deadline,false),false);
 const after=new Date(deadline.getTime()+1);
 assert.equal(mayExpireMissingSnapshot(close,after,false),true);
 assert.equal(mayExpireMissingSnapshot(close,after,true),false);
 assert.equal(mayExpireMissingSnapshot(close,new Date("invalid"),false),false);
});
