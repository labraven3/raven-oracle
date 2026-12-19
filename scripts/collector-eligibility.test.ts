import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateCollectorEligibility, type CollectorEvidence } from "../apps/api/src/lib/collector-eligibility.js";

const policy = { requireHumanityProof: true };
const clear: CollectorEvidence = {
  walletOwnership: "verified",
  humanity: "verified",
  duplicateEntry: "no_confirmed_abuse",
  automationAbuse: "no_confirmed_abuse",
};

test("verified participant qualifies without any trading or holdings requirement", () => {
  assert.equal(evaluateCollectorEligibility(policy, clear).status, "eligible");
});
test("confirmed duplicate and confirmed automation abuse are independently rejected", () => {
  for (const key of ["duplicateEntry", "automationAbuse"] as const) {
    assert.equal(evaluateCollectorEligibility(policy, { ...clear, [key]: "confirmed" }).status, "ineligible");
  }
});
test("suspected automation and unavailable risk checks are not definitive abuse", () => {
  for (const value of ["suspected", "unavailable"] as const) {
    assert.equal(evaluateCollectorEligibility(policy, { ...clear, automationAbuse: value }).status, "pending_review");
  }
});
test("required wallet and humanity proofs cannot be bypassed", () => {
  for (const key of ["walletOwnership", "humanity"] as const) {
    for (const value of ["missing", "unavailable"] as const) {
      assert.equal(evaluateCollectorEligibility(policy, { ...clear, [key]: value }).status, "pending_review");
    }
  }
});
test("optional humanity proof is not a hidden entry requirement", () => {
  assert.equal(evaluateCollectorEligibility({ requireHumanityProof: false }, { ...clear, humanity: "missing" }).status, "eligible");
});
test("confirmed abuse takes precedence over incomplete checks", () => {
  assert.deepEqual(evaluateCollectorEligibility(policy, { ...clear, duplicateEntry: "confirmed", humanity: "unavailable" }).reasons, ["DUPLICATE_ENTRY", "HUMANITY_VERIFIER_UNAVAILABLE"]);
  assert.equal(evaluateCollectorEligibility(policy, { ...clear, duplicateEntry: "confirmed", humanity: "unavailable" }).status, "ineligible");
});
