import assert from "node:assert/strict";
import { test } from "node:test";
import { collabTermsHash, independentPartner } from "./partner-policy.js";

const terms = { id:"agreement", projectId:"project", proposedById:"cm", communityId:"dao", communityName:"DAO", communityUrl:"https://example.org", gtd:20, fcfs:30 };
test("terms hash is deterministic and binds exact quantities and identities", () => {
  const hash = collabTermsHash(terms);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(collabTermsHash({...terms}), hash);
  for (const change of [{gtd:19},{fcfs:31},{projectId:"other"},{communityId:"other"},{id:"other"},{proposedById:"other"},{communityName:"Other"},{communityUrl:"https://other.org"}]) assert.notEqual(collabTermsHash({...terms,...change}),hash);
});
test("a proposer or project member cannot be the independent partner", () => {
  assert.equal(independentPartner("cm","cm",false),false);
  assert.equal(independentPartner("cm","partner",true),false);
  assert.equal(independentPartner("cm","partner",false),true);
});
