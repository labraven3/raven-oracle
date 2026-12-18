import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COLLECTOR_POLICY_VERSION } from "../../lib/collector-eligibility.js";
import {
  assertCollectorEligibilityPolicyMutable,
  collectorEligibilityEnforcementActive,
  collectorEligibilityPolicyReady,
  hashCollectorEligibilityConfig,
  parseCollectorEligibilityConfig,
} from "./collector-eligibility-policy.js";

const valid = {
  enabled: true,
  allocationMode: "HYBRID",
  policyVersion: COLLECTOR_POLICY_VERSION,
  policy: { requireHumanityProof: true },
};

describe("collector eligibility campaign policy", () => {
  it("parses a valid campaign config", () => {
    assert.equal(parseCollectorEligibilityConfig(valid).allocationMode, "HYBRID");
  });

  it("rejects unknown fields, invalid modes and wrong policy versions", () => {
    assert.throws(() =>
      parseCollectorEligibilityConfig({ ...valid, allocationMode: "OPEN" }),
    );
    assert.throws(() =>
      parseCollectorEligibilityConfig({ ...valid, policyVersion: "collector-v0" }),
    );
    assert.throws(() =>
      parseCollectorEligibilityConfig({
        ...valid,
        policy: { ...valid.policy, minimumFollowers: 100 },
      }),
    );
  });

  it("hashes canonically regardless of key order", () => {
    const reordered = {
      policy: { requireHumanityProof: true },
      policyVersion: COLLECTOR_POLICY_VERSION,
      allocationMode: "HYBRID",
      enabled: true,
    };
    assert.equal(
      hashCollectorEligibilityConfig(parseCollectorEligibilityConfig(valid)),
      hashCollectorEligibilityConfig(parseCollectorEligibilityConfig(reordered)),
    );
  });

  it("is immutable when locked or once applications open", () => {
    const opensAt = new Date("2026-12-20T00:00:00.000Z");
    assert.doesNotThrow(() =>
      assertCollectorEligibilityPolicyMutable({
        lockedAt: null,
        campaignOpensAt: opensAt,
        now: new Date("2026-12-19T00:00:00.000Z"),
      }),
    );
    assert.throws(() =>
      assertCollectorEligibilityPolicyMutable({
        lockedAt: new Date("2026-12-19T00:00:00.000Z"),
        campaignOpensAt: opensAt,
        now: new Date("2026-12-19T00:00:00.000Z"),
      }),
    );
    assert.throws(() =>
      assertCollectorEligibilityPolicyMutable({
        lockedAt: null,
        campaignOpensAt: opensAt,
        now: opensAt,
      }),
    );
  });

  it("reports ready only when enabled and locked; enforcement remains off", () => {
    assert.equal(
      collectorEligibilityPolicyReady({ enabled: true, lockedAt: null }),
      false,
    );
    assert.equal(
      collectorEligibilityPolicyReady({ enabled: true, lockedAt: new Date() }),
      true,
    );
    assert.equal(collectorEligibilityEnforcementActive({ enabled: true, lockedAt: new Date() }), false);
  });
});
