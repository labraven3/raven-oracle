import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCollectorCommitment, canonicalCollectorJson } from "./collector-snapshot-policy.js";
import { parseCollectorSchedule, assertScheduledPolicy } from "./collector-schedule-policy.js";
import { collabTermsHash } from "./partner-policy.js";
import { buildSnapshot } from "./snapshot-policy.js";

const opensAt=new Date("2026-12-20T00:00:00.000Z"), closesAt=new Date("2026-12-23T00:00:00.000Z");
const schedule=parseCollectorSchedule({opensAt:opensAt.toISOString(),config:{enabled:true,allocationMode:"PROTECTED_COMMUNITY",policyVersion:"collector-eligibility-v1",policy:{requireHumanityProof:true}}});
const locked={...schedule.config,policyHash:schedule.policyHash,lockedAt:new Date(opensAt.getTime()-1)};
const terms={id:"a",projectId:"p",proposedById:"f",communityId:"c",communityName:"community",communityUrl:"https://example.org",gtd:1,fcfs:0,campaignPolicy:"raven-protected-v1"};
const observedAt=new Date(closesAt.getTime()-30000), expiresAt=closesAt;
const provenance=(source:string,version="collector-evidence-v1")=>({source,version,observedAt:observedAt.toISOString(),expiresAt:expiresAt.toISOString()});
const evidence={walletOwnership:{...provenance("protected-wallet-proof"),state:"verified"},duplicateEntry:{...provenance("protected-entry-and-award-constraints"),state:"confirmed"},humanity:{...provenance("unconfigured","none"),state:"unavailable"},automationAbuse:{...provenance("unconfigured","none"),state:"unavailable"}};
const assessment={id:"assessment",policyVersion:schedule.config.policyVersion,policyHash:schedule.policyHash,observedAt,expiresAt,status:"INELIGIBLE",evidence};
const input={config:schedule.config,policyHash:schedule.policyHash,opensAt,closesAt};
test("scheduled terms bind opening and policy without altering legacy hashes",()=>{
  assert.equal(collabTermsHash(terms),collabTermsHash({...terms,collectorTerms:null}));
  assert.notEqual(collabTermsHash(terms),collabTermsHash({...terms,collectorTerms:schedule}));
  const changed=parseCollectorSchedule({opensAt:new Date(opensAt.getTime()+1).toISOString(),config:schedule.config});
  assert.notEqual(collabTermsHash({...terms,collectorTerms:changed}),collabTermsHash({...terms,collectorTerms:schedule}));
  assert.throws(()=>collabTermsHash({...terms,collectorTerms:{...schedule,policyHash:"0".repeat(64)}}));
  assert.deepEqual(assertScheduledPolicy({agreement:{collectorTerms:schedule},opensAt,closesAt,collectorEligibilityPolicy:locked}),schedule);
  assert.throws(()=>assertScheduledPolicy({agreement:{collectorTerms:schedule},opensAt,closesAt,collectorEligibilityPolicy:{...locked,lockedAt:opensAt}}));
  assert.throws(()=>assertScheduledPolicy({agreement:{collectorTerms:schedule},opensAt,closesAt,collectorEligibilityPolicy:null}));
});
test("deterministic deadline; no missing, stale, forged or unresolved evidence qualifies",()=>{
  const entry=(id:string,a:typeof assessment)=>({id,collectorAssessments:[a],collectorAppeal:null});
  const c=buildCollectorCommitment({...input,entries:[
    entry("confirmed",assessment),
    entry("expired",{...assessment,expiresAt:new Date(closesAt.getTime()-1000)}),
    entry("forged",{...assessment,status:"ELIGIBLE",evidence:{...evidence,humanity:{...provenance("fake"),state:"verified"}}}),
    {id:"appeal",collectorAssessments:[assessment],collectorAppeal:{createdAt:observedAt,resolvedAt:null,resolutionAssessmentId:null}},
    {id:"missing",collectorAssessments:[],collectorAppeal:null},
  ]});
  assert.equal(c.ineligibleCount,1);
  assert.equal(c.pendingCount,4);
  assert.deepEqual(c.eligibleEntryIds,[]);
  assert.equal(c.enforcementActive,false);
  assert.equal(c.cutoff,new Date(closesAt.getTime()-1).toISOString());
});
test("advisory evidence changes witnessed receipt but not the actual draw commitment",()=>{
  const e={id:"entry",collectorAssessments:[assessment],collectorAppeal:null};
  const c=buildCollectorCommitment({...input,entries:[e]});
  const x={campaignId:"campaign",termsHash:"terms",closesAt,frozenAt:closesAt,gtd:1,fcfs:0,candidates:[{id:"entry",wallet:"a".repeat(64)}]};
  const legacy=buildSnapshot(x), advisory=buildSnapshot({...x,collectorCommitment:c});
  assert.equal(legacy.snapshotHash,advisory.snapshotHash);
  assert.deepEqual(legacy.candidates,advisory.candidates);
  assert.notEqual(legacy.receiptHash,advisory.receiptHash);
  assert.notEqual(advisory.receiptHash,buildSnapshot({...x,collectorCommitment:{...c,eligibleEntryIds:["entry"]}}).receiptHash);
  assert.equal(canonicalCollectorJson(c),canonicalCollectorJson(Object.fromEntries(Object.entries(c).reverse())));
  assert.throws(()=>buildCollectorCommitment({...input,entries:[e,e]}));
});
