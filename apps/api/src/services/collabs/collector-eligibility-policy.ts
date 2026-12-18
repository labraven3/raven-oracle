import { createHash } from "node:crypto";
import type { CollectorEligibilityPolicy } from "../../lib/collector-eligibility.js";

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
  policy: CollectorEligibilityPolicy;
}

const CONFIG_KEYS = new Set(["enabled", "allocationMode", "policy"]);
const POLICY_KEYS = new Set([
  "version",
  "minAccountAgeDays",
  "requireVerifiedEmail",
  "requireWalletProof",
  "maxEntriesPerWallet",
  "reviewWhenEvidenceUnavailable",
]);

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

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${label} must be a boolean`);
  return value;
}

function requireInteger(
  value: unknown,
  label: string,
  minimum: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < minimum
  ) {
    throw new Error(`${label} must be an integer >= ${minimum}`);
  }
  return value;
}

export function parseCollectorEligibilityConfig(
  input: unknown,
): CollectorEligibilityConfig {
  if (!isRecord(input)) {
    throw new Error("collector eligibility config must be an object");
  }
  rejectUnknownKeys(input, CONFIG_KEYS, "collector eligibility config");
  const enabled = requireBoolean(input.enabled, "enabled");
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
  if (!isRecord(input.policy)) throw new Error("policy must be an object");
  rejectUnknownKeys(input.policy, POLICY_KEYS, "collector eligibility policy");
  const version = input.policy.version;
  if (typeof version !== "string" || version.trim() === "") {
    throw new Error("policy.version must be a non-empty string");
  }
  return {
    enabled,
    allocationMode: input.allocationMode as CollectorAllocationMode,
    policy: {
      version: version.trim(),
      minAccountAgeDays: requireInteger(
        input.policy.minAccountAgeDays,
        "policy.minAccountAgeDays",
        0,
      ),
      requireVerifiedEmail: requireBoolean(
        input.policy.requireVerifiedEmail,
        "policy.requireVerifiedEmail",
      ),
      requireWalletProof: requireBoolean(
        input.policy.requireWalletProof,
        "policy.requireWalletProof",
      ),
      maxEntriesPerWallet: requireInteger(
        input.policy.maxEntriesPerWallet,
        "policy.maxEntriesPerWallet",
        1,
      ),
      reviewWhenEvidenceUnavailable: requireBoolean(
        input.policy.reviewWhenEvidenceUnavailable,
        "policy.reviewWhenEvidenceUnavailable",
      ),
    },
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

export function collectorEligibilityEnforcementActive(input: {
  enabled: boolean;
  lockedAt: Date | null;
}): boolean {
  return input.enabled && input.lockedAt !== null;
}
