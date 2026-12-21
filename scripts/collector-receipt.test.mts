import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkObservation, checkRecordedObservation, recordObservation } from "./collab-witness.mjs";
import { verifyReceipt } from "../apps/web/lib/draw-receipt.ts";
import { buildSnapshot, fixedBeaconPlan, QUICKNET } from "../apps/api/src/services/collabs/snapshot-policy.ts";
import { parseCollectorSchedule } from "../apps/api/src/services/collabs/collector-schedule-policy.ts";
import { buildCollectorCommitment } from "../apps/api/src/services/collabs/collector-snapshot-policy.ts";
import { verifyWitness, witnessMessage } from "../apps/api/src/services/collabs/draw-evidence-policy.ts";
import { selectProtectedWinners } from "../apps/api/src/services/collabs/draw-policy.ts";

const campaignId="27020000-0000-4000-8000-000000000001";
const candidates=["1","2","3"].map(n=>({id:"11111111-0000-4000-8000-00000000000"+n,wallet:n.repeat(64)}));
const sha=(v:string|Buffer)=>createHash("sha256").update(v).digest("hex");
const json=(value:unknown)=>JSON.parse(JSON.stringify(value));
const historical=QUICKNET.genesisMs+41*3000-1800000;

function fixture(scheduled:boolean, when=historical) {
  const closesAt=new Date(when), frozenAt=new Date(when+1000), opensAt=new Date(when-72*3600000);
  const schedule=parseCollectorSchedule({opensAt:opensAt.toISOString(),config:{
    enabled:true,allocationMode:"PROTECTED_COMMUNITY",policyVersion:"collector-eligibility-v1",policy:{requireHumanityProof:true}
  }});
  const extension=buildCollectorCommitment({...schedule,opensAt,closesAt,
    entries:candidates.map(({id})=>({id,collectorAssessments:[],collectorAppeal:null}))});
  const params={campaignId,termsHash:sha("accepted"),closesAt,frozenAt,gtd:1,fcfs:1,candidates};
  const snapshot={campaignId,...buildSnapshot({...params,collectorCommitment:scheduled?extension:null}),
    ...(scheduled?{collectorCommitment:Object.fromEntries(Object.entries(extension).reverse())}:{})};
  const r=json({...params,opensAt,stage:"SNAPSHOT_FROZEN",snapshot,plan:fixedBeaconPlan(closesAt),
    beaconPublicKey:QUICKNET.publicKey,beaconScheme:QUICKNET.scheme,evidence:null,settlement:null,recovery:null,
    externalAnchorVerified:false,beaconSignatureVerified:false,internalAwardsIssued:false,awardsEnabled:false,
    ...(scheduled?{collectorPolicyHash:schedule.policyHash}:{})});
  delete r.candidates;delete r.frozenAt;
  const item=json({campaignId,receiptHash:snapshot.receiptHash,beaconRound:snapshot.beaconRound,beaconAt:snapshot.beaconAt,
    frozenAt,...(scheduled?{collectorPolicyHash:schedule.policyHash}:{})});
  return {r,item,params};
}
const witness=generateKeyPairSync("ed25519");
const key=witness.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex");
const quicknet42="95a9f9f5b231b7714de1553105d8ffdf3dcda24cfdb1e689319bccf79a9c8ce430a91b811fbfaf763900bc998b5d686a";

function settled(scheduled:boolean) {
  const {r}=fixture(scheduled);
  const s=r.snapshot;
  const record={campaignId,receiptHash:s.receiptHash,beaconRound:s.beaconRound,witnessedAt:s.frozenAt};
  const witnessSignature=sign(null,Buffer.from(witnessMessage(record)),witness.privateKey).toString("hex");
  const randomness=sha(Buffer.from(quicknet42,"hex"));
  const result=selectProtectedWinners(candidates,s.snapshotHash,randomness,1,1);
  r.evidence={...record,verifiedAt:s.beaconAt,beaconSignature:quicknet42,randomness,witnessSignature,witnessKey:key,result};
  r.stage="SETTLED";r.externalAnchorVerified=r.beaconSignatureVerified=r.internalAwardsIssued=true;
  r.settlement={receiptHash:s.receiptHash,evidenceHash:sha(JSON.stringify([s.receiptHash,42,quicknet42,randomness,key,s.frozenAt,witnessSignature])),
    algorithmVersion:"raven-settlement-v1",settledAt:s.beaconAt,gtdCount:1,fcfsCount:1,releasedGtd:0,releasedFcfs:0,
    awards:[{entryId:result.gtd[0],tier:"GTD"},{entryId:result.fcfs[0],tier:"FCFS"}],excludedEntryIds:[]};
  return r;
}

for (const scheduled of [false,true]) {
  const kind=scheduled?"advisory":"legacy";
  test(kind+" API commitment is replayable by both independent clients",()=>{
    const {r,item}=fixture(scheduled);
    const start=new Date(item.frozenAt), end=new Date(r.plan.freezeBy);
    assert.equal(checkObservation(item,r,start),true);
    assert.equal(checkObservation(item,r,end),true);
    assert.equal(checkObservation(item,r,new Date(+start-1)),false);
    assert.equal(checkObservation(item,r,new Date(+end+1)),false);
    assert.equal(checkObservation({...item,beaconRound:43},r,start),false);
    assert.equal(verifyReceipt(r,campaignId),"snapshot");
    assert.equal(verifyReceipt(r,candidates[0].id),"invalid");
    if (!scheduled) {
      delete r.opensAt;
      r.snapshot.collectorCommitment=null;
      assert.equal(verifyReceipt(r,campaignId),"snapshot");
      assert.equal(checkObservation(item,r,start),true);
    }
  });

  test(kind+" real observer writes once, with an API-verifiable signature",async()=>{
    const {r,item}=fixture(scheduled,Date.now()-60000);
    const dir=await mkdtemp(join(tmpdir(),"raven-witness-"));
    try {
      await recordObservation(item,r,witness.privateKey,dir);
      const path=join(dir,campaignId+".json"), before=await readFile(path,"utf8");
      const target={...item,frozenAt:new Date(item.frozenAt),beaconAt:new Date(item.beaconAt)};
      assert.ok(verifyWitness(target,JSON.parse(before),key));
      const saved=JSON.parse(before);
      checkRecordedObservation(item,saved,witness.publicKey);
      assert.throws(()=>checkRecordedObservation({...item,receiptHash:"b".repeat(64)},saved,witness.publicKey));
      assert.throws(()=>checkRecordedObservation(item,{...saved,signature:"0".repeat(128)},witness.publicKey));
      assert.throws(()=>checkRecordedObservation(item,{},witness.publicKey));
      const other=fixture(!scheduled,Date.parse(r.closesAt));
      await assert.rejects(recordObservation(other.item,other.r,witness.privateKey,dir),{code:"EEXIST"});
      assert.equal(await readFile(path,"utf8"),before);
    } finally {await rm(dir,{recursive:true,force:true});}
  });

  test(kind+" rejects changes to identity, candidates, plan, timestamps or allocation",()=>{
    const {r,item}=fixture(scheduled);
    for(const mutate of [
      x=>x.snapshot.candidates.pop(), x=>x.snapshot.candidates.reverse(), x=>x.snapshot.candidates[0].wallet="f".repeat(64),
      x=>x.snapshot.candidates[1].id=x.snapshot.candidates[0].id, x=>x.snapshot.candidates[0].excluded=true,
      x=>x.snapshot.excludedEntryIds=[candidates[0].id], x=>x.termsHash="e".repeat(64),
      x=>x.snapshot.frozenAt=x.closesAt, x=>x.snapshot.beaconRound++, x=>x.plan.freezeBy=x.snapshot.beaconAt,
      x=>x.closesAt="invalid", x=>x.snapshot.campaignId=candidates[0].id, x=>x.gtd++, x=>x.beaconPublicKey="0".repeat(192)
    ]) {
      const copy=json(r); mutate(copy);
      assert.equal(checkObservation(item,copy,new Date(item.frozenAt)),false,String(mutate));
      assert.equal(verifyReceipt(copy,campaignId),"invalid",String(mutate));
    }
  });

  test(kind+" checks independent key, real Quicknet round 42, ranking and settlement",()=>{
    const r=settled(scheduled);
    assert.equal(verifyReceipt(r,campaignId,key),"draw-only");
    assert.equal(verifyReceipt({...r,stage:"UNAVAILABLE"},campaignId,key),"unavailable");
    assert.equal(verifyReceipt({...r,stage:"SNAPSHOT_FROZEN",internalAwardsIssued:false,settlement:null},campaignId,key),"draw-only");
    assert.equal(verifyReceipt(r,campaignId),"untrusted-key");
    assert.equal(verifyReceipt(r,campaignId,"0".repeat(64)),"invalid");
    for(const mutate of [
      x=>x.evidence.witnessedAt=x.snapshot.beaconAt, x=>x.evidence.witnessSignature="0".repeat(128),
      x=>x.evidence.beaconSignature="a".repeat(96), x=>x.evidence.randomness="0".repeat(64),
      x=>x.evidence.result.gtd=x.evidence.result.fcfs, x=>x.settlement.awards.reverse().pop(),
      x=>x.settlement.excludedEntryIds=[x.evidence.result.gtd[0]], x=>x.settlement.excludedEntryIds=[campaignId],
      x=>x.settlement.releasedGtd++, x=>x.settlement.evidenceHash="b".repeat(64)
    ]) {
      const copy=json(r);mutate(copy);
      assert.equal(verifyReceipt(copy,campaignId,key),"invalid",String(mutate));
    }
    const loser=candidates.find(c=>!r.settlement.awards.some(a=>a.entryId===c.id));
    r.settlement.excludedEntryIds=[loser.id];
    assert.equal(verifyReceipt(r,campaignId,key),"draw-only");
    assert.equal(verifyReceipt(r,campaignId),"untrusted-key");
  });
}

test("cannot downgrade, invent eligibility or use a new protocol even with a recomputed digest",()=>{
  const {r,item,params}=fixture(true);
  for (const patch of [{mode:"ENFORCING"},{version:"other"},{enforcementActive:true},{pendingCount:1},
    {eligibleEntryIds:[candidates[0].id],pendingCount:2},{eligibleEntryIds:["unknown"],pendingCount:2},
    {reviewDeadline:r.opensAt},{cutoff:r.closesAt},{policyHash:"0".repeat(64)},{policyVersion:"unknown"},
    {evidenceCommitment:"bad"},{excludedEntryIds:[candidates[0].id]},null]) {
    const copy=json(r);
    const collectorCommitment=patch?{...copy.snapshot.collectorCommitment,...patch}:null;
    copy.snapshot.collectorCommitment=collectorCommitment;
    const rebuilt=buildSnapshot({...params,collectorCommitment});
    copy.snapshot.receiptHash=rebuilt.receiptHash;
    assert.equal(checkObservation({...item,receiptHash:rebuilt.receiptHash},copy,params.frozenAt),false);
    assert.equal(verifyReceipt(copy,campaignId),"invalid");
  }
  r.snapshot.collectorCommitment.evidenceCommitment="0".repeat(64);
  assert.equal(checkObservation(item,r,params.frozenAt),false);
  assert.equal(verifyReceipt(r,campaignId),"invalid");
});

// Optional browser fixtures contain only the public test key and signed data.
if (process.env.RAVEN_RECEIPT_FIXTURES) {
  const {writeFile}=await import("node:fs/promises");
  await writeFile(process.env.RAVEN_RECEIPT_FIXTURES,JSON.stringify({
    legacy:settled(false),advisory:settled(true),frozen:fixture(true).r,key
  }),{mode:0o600,flag:"wx"});
}
