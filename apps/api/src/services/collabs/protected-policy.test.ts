import assert from "node:assert/strict";
import { test } from "node:test";
import { campaignWindow, campaignIsOpen, joinedBeforeCutoff, participantAllowed, PROTECTED_POLICY } from "./protected-policy.js";
import { collabTermsHash } from "./partner-policy.js";
const start = new Date("2026-12-13T00:00:00Z");
test("fixed window is 72 hours, inclusive start and exclusive end", () => {
  const w = campaignWindow(start);
  assert.equal(w.closesAt.toISOString(),"2026-12-16T00:00:00.000Z");
  assert.equal(campaignIsOpen(w.opensAt,w.closesAt,new Date(start.getTime()-1)),false);
  assert.equal(campaignIsOpen(w.opensAt,w.closesAt,start),true);
  assert.equal(campaignIsOpen(w.opensAt,w.closesAt,w.closesAt),false);
});
test("membership cutoff excludes recent joins and invalid dates", () => {
  assert.equal(joinedBeforeCutoff(new Date("2026-12-06T00:00:00Z"),start),true);
  assert.equal(joinedBeforeCutoff(new Date("2026-12-06T00:00:00.001Z"),start),false);
  assert.equal(joinedBeforeCutoff(new Date("invalid"),start),false);
});
test("participant cannot be proposer, partner representative or current project member", () => {
  assert.equal(participantAllowed("cm","cm","dao",false),false);
  assert.equal(participantAllowed("dao","cm","dao",false),false);
  assert.equal(participantAllowed("other","cm","dao",true),false);
  assert.equal(participantAllowed("collector","cm","dao",false),true);
});
test("campaign policy is bound to accepted terms", () => {
  const t = {id:"a",projectId:"p",proposedById:"m",communityId:"c",communityName:"DAO",communityUrl:"https://example.org",gtd:20,fcfs:30};
  assert.equal(collabTermsHash(t),collabTermsHash({...t,campaignPolicy:null}));
  assert.notEqual(collabTermsHash(t),collabTermsHash({...t,campaignPolicy:PROTECTED_POLICY}));
});
