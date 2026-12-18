import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertCollectorEligibilityPolicyMutable,
  collectorEligibilityEnforcementActive,
  hashCollectorEligibilityConfig,
  parseCollectorEligibilityConfig,
} from "./collector-eligibility-policy.js";

const valid = {
  enabled: true,
  allocationMode: "HYBRID",
  policy: {
    version: "collector-v1",
    minAccountAgeDays: 30,
    requireVerifiedEmail: true,
    requireWalletProof: true,
    maxEntriesPerWallet: 1,
    reviewWhenEvidenceUnavailable: true,
  },
};

describe("collector eligibility campaign policy", () => {
  it("parses a valid campaign config", () => {
    assert.equal(parseCollectorEligibilityConfig(valid).allocationMode, "HYBRID");
  });

  it("rejects unknown fields and invalid allocation modes", () => {
    assert.throws(() =>
      parseCollectorEligibilityConfig({ ...valid, allocationMode: "OPEN" }),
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
      policy: {
        reviewWhenEvidenceUnavailable: true,
        maxEntriesPerWallet: 1,
        requireWalletProof: true,
        requireVerifiedEmail: true,
        minAccountAgeDays: 30,
        version: "collector-v1",
      },
      allocationMode: "HYBRID",
      enabled: true,
    };
    assert.equal(
      hashCollectorEligibilityConfig(parseCollectorEligibilityConfig(valid)),
      hashCollectorEligibilityConfig(
        parseCollectorEligibilityConfig(reordered),
      ),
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

  it("only enforces when enabled and locked", () => {
    assert.equal(
      collectorEligibilityEnforcementActive({ enabled: true, lockedAt: null }),
      false,
    );
    assert.equal(
      collectorEligibilityEnforcementActive({
        enabled: true,
        lockedAt: new Date(),
      }),
      true,
    );
  });
});
