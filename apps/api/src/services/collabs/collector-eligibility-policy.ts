import { createHash } from "node:crypto";
import {
  COLLECTOR_POLICY_VERSION,
  type CollectorPolicy,
} from "../../lib/collector-eligibility.js";

export const COLLECTOR_ALLOCATION_MODES = [
  "DIRECT_COLLECTOR",
  "PROTECTED_COMMUNITY",
  "HYBRID",
] as const;

export type CollectorAllocationMode =
  (typeof COLLECTOR_ALLOCATION_MODES)[number];

export interface CollectorEligibilityConfig {
  enabled: boolean;
  allocationMode: CollectorAllocationMode;
  policyVersion: typeof COLLECTOR_POLICY_VERSION;
  policy: CollectorPolicy;
}

const CONFIG_KEYS = new Set([
  "enabled",
  "allocationMode",
  "policyVersion",
  "policy",
]);
const POLICY_KEYS = new Set(["requireHumanityProof"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(
  value: Record<string, unknown>,
  allowed: Set<string>,
  label: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      throw new Error(`${label} contains unknown field: ${key}`);
    }
  }
}

export function parseCollectorEligibilityConfig(
  input: unknown,
): CollectorEligibilityConfig {
  if (!isRecord(input)) {
    throw new Error("collector eligibility config must be an object");
  }
  rejectUnknownKeys(input, CONFIG_KEYS, "collector eligibility config");
  if (typeof input.enabled !== "boolean") {
    throw new Error("enabled must be a boolean");
  }
  if (
    typeof input.allocationMode !== "string" ||
    !(COLLECTOR_ALLOCATION_MODES as readonly string[]).includes(
      input.allocationMode,
    )
  ) {
    throw new Error(
      `allocationMode must be one of: ${COLLECTOR_ALLOCATION_MODES.join(", ")}`,
    );
  }
  if (input.policyVersion !== COLLECTOR_POLICY_VERSION) {
    throw new Error(`policyVersion must be ${COLLECTOR_POLICY_VERSION}`);
  }
  if (!isRecord(input.policy)) throw new Error("policy must be an object");
  rejectUnknownKeys(input.policy, POLICY_KEYS, "collector eligibility policy");
  if (typeof input.policy.requireHumanityProof !== "boolean") {
    throw new Error("policy.requireHumanityProof must be a boolean");
  }
  return {
    enabled: input.enabled,
    allocationMode: input.allocationMode as CollectorAllocationMode,
    policyVersion: COLLECTOR_POLICY_VERSION,
    policy: { requireHumanityProof: input.policy.requireHumanityProof },
  };
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function hashCollectorEligibilityConfig(
  config: CollectorEligibilityConfig,
): string {
  return createHash("sha256")
    .update(canonicalJson(parseCollectorEligibilityConfig(config)))
    .digest("hex");
}

export function assertCollectorEligibilityPolicyMutable(input: {
  lockedAt: Date | null;
  campaignOpensAt: Date;
  now?: Date;
}): void {
  const now = input.now ?? new Date();
  if (input.lockedAt !== null) {
    throw new Error("collector eligibility policy is locked and immutable");
  }
  if (now.getTime() >= input.campaignOpensAt.getTime()) {
    throw new Error(
      "collector eligibility policy is immutable once applications open",
    );
  }
}

export function collectorEligibilityPolicyReady(input: {
  enabled: boolean;
  lockedAt: Date | null;
}): boolean {
  return input.enabled && input.lockedAt !== null;
}

// Explicit release gate: a configured/locked policy is not yet enforced in
// the protected snapshot. Do not report it as active until integration ships.
export function collectorEligibilityEnforcementActive(_input: { enabled: boolean; lockedAt: Date | null }): boolean {
  return false;
}
