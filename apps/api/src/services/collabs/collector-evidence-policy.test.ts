import assert from "node:assert/strict";
import { test } from "node:test";
import { Wallet } from "ethers";
import { evaluateFreshCollectorEvidence, validateStoredCollectorWallet, collectorAppealInput, collectorReviewInput, type CollectorEvidenceBundle } from "./collector-evidence-policy.js";
import { walletChallengeMessage } from "./wallet-proof-policy.js";

const now = new Date("2026-12-18T12:00:00Z");
const provenance = { source: "test-fixture", version: "1", observedAt: "2026-12-18T11:59:00.000Z", expiresAt: "2026-12-18T12:01:00.000Z" };
const evidence: CollectorEvidenceBundle = {
  walletOwnership: { ...provenance, state: "verified" },
  humanity: { ...provenance, state: "verified" },
  duplicateEntry: { ...provenance, state: "no_confirmed_abuse" },
  automationAbuse: { ...provenance, state: "no_confirmed_abuse" },
};
const policy = { requireHumanityProof: true };

test("fresh evidence only; expiry, future timestamps and provider outage fail closed", () => {
  assert.equal(evaluateFreshCollectorEvidence(policy, evidence, now).status, "eligible");
  for (const key of ["walletOwnership", "humanity", "duplicateEntry", "automationAbuse"] as const) {
    const expired = { ...evidence, [key]: { ...evidence[key], expiresAt: now.toISOString() } };
    const future = { ...evidence, [key]: { ...evidence[key], observedAt: "2026-12-18T12:00:30.000Z" } };
    assert.equal(evaluateFreshCollectorEvidence(policy, expired, now).status, "pending_review");
    assert.equal(evaluateFreshCollectorEvidence(policy, future, now).status, "pending_review");
  }
  assert.equal(evaluateFreshCollectorEvidence(policy, { ...evidence, automationAbuse: { ...evidence.automationAbuse, state: "unavailable" } }, now).status, "pending_review");
  assert.equal(evaluateFreshCollectorEvidence(policy, { ...evidence, duplicateEntry: { ...evidence.duplicateEntry, state: "confirmed" } }, now).status, "ineligible");
  assert.throws(() => evaluateFreshCollectorEvidence(policy, { ...evidence, walletOwnership: { ...evidence.walletOwnership, state: true } }, now));
  assert.throws(() => evaluateFreshCollectorEvidence(policy, { ...evidence, claimedBotScore: 100 }, now));
});

test("a previous project award is an allocation limit, never a duplicate accusation", () => {
  const result=evaluateFreshCollectorEvidence(policy,{...evidence, duplicateEntry:{...evidence.duplicateEntry,state:"prior_project_award"}},now);
  assert.equal(result.status,"ineligible");
  assert.deepEqual(result.reasons,["PRIOR_PROJECT_AWARD"]);
});

test("appeals and reviews accept rationale only, never an evidence or decision override", () => {
  for (const schema of [collectorAppealInput, collectorReviewInput]) {
    assert.throws(() => schema.parse({ reason: "Please check my entry", status: "eligible" }));
    assert.throws(() => schema.parse({ reason: "Please check my entry", walletOwnership: "verified" }));
    assert.equal(schema.parse({ reason: "Please check my entry" }).reason, "Please check my entry");
  }
});

test("existing bound wallet verifier rejects forged, expired-at-acceptance and replayed proofs", async () => {
  const wallet = Wallet.createRandom();
  const binding = { origin: "https://raven.example", campaignId: "campaign-1", entryId: "entry-1", userId: "user-1",
    termsHash: "a".repeat(64), mintChain: "eip155:1", mintAddress: Wallet.createRandom().address.toLowerCase() };
  const address = wallet.address.toLowerCase();
  const expiresAt = new Date("2026-12-18T11:59:00Z");
  const nonce = "b".repeat(64);
  const message = walletChallengeMessage({ ...binding, address, nonce, expiresAt });
  const signature = await wallet.signMessage(message);
  const proof = { entryId: binding.entryId, campaignId: binding.campaignId, challengeId: "challenge-1", address, signature,
    verifiedAt: new Date("2026-12-18T11:58:30Z"), challenge: { id: "challenge-1", entryId: binding.entryId, address, nonce, message, expiresAt, createdAt: new Date("2026-12-18T11:58:00Z") } };
  const input = { binding, proof, entryCreatedAt: new Date("2026-12-18T11:57:00Z"), opensAt: new Date("2026-12-18T11:00:00Z"), closesAt: new Date("2026-12-18T13:00:00Z"), now };
  assert.equal(validateStoredCollectorWallet(input), "verified"); // Historical accepted signature survives challenge expiry.
  assert.equal(validateStoredCollectorWallet({ ...input, proof: null }), "missing");
  assert.equal(validateStoredCollectorWallet({ ...input, proof: { ...proof, verifiedAt: expiresAt } }), "unavailable");
  assert.equal(validateStoredCollectorWallet({ ...input, proof: { ...proof, signature: "0x" + "ff".repeat(65) } }), "unavailable");
  assert.equal(validateStoredCollectorWallet({ ...input, binding: { ...binding, campaignId: "another-campaign" } }), "unavailable");
  assert.equal(validateStoredCollectorWallet({ ...input, binding: { ...binding, userId: "another-user" } }), "unavailable");
  assert.equal(validateStoredCollectorWallet({ ...input, proof: { ...proof, challenge: { ...proof.challenge, message: "forged" } } }), "unavailable");
});
