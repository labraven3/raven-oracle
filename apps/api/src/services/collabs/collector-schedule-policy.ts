import { hashCollectorEligibilityConfig, parseCollectorEligibilityConfig } from "./collector-eligibility-policy.js";

export function parseCollectorSchedule(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("INVALID_COLLECTOR_SCHEDULE");
  const x = input as Record<string, unknown>;
  if (Object.keys(x).some(k => !["opensAt","config","policyHash","mode"].includes(k))) throw new Error("INVALID_COLLECTOR_SCHEDULE");
  if (typeof x.opensAt !== "string") throw new Error("INVALID_COLLECTOR_SCHEDULE");
  const opensAt = new Date(x.opensAt);
  if (!Number.isFinite(opensAt.getTime()) || opensAt.toISOString() !== x.opensAt) throw new Error("INVALID_COLLECTOR_SCHEDULE");
  const config = parseCollectorEligibilityConfig(x.config);
  if (!config.enabled || config.allocationMode !== "PROTECTED_COMMUNITY") throw new Error("INVALID_COLLECTOR_SCHEDULE");
  const policyHash = hashCollectorEligibilityConfig(config);
  if ((x.policyHash !== undefined && x.policyHash !== policyHash) || (x.mode !== undefined && x.mode !== "ADVISORY")) throw new Error("INVALID_COLLECTOR_SCHEDULE");
  return { opensAt: opensAt.toISOString(), config: { ...config, policy: { ...config.policy } }, policyHash, mode: "ADVISORY" as const };
}
export function scheduledTerms(input: unknown) {
  if (input == null) return null;
  const s = parseCollectorSchedule(input);
  const x = input as Record<string, unknown>;
  if (x.policyHash !== s.policyHash || x.mode !== s.mode) throw new Error("INVALID_COLLECTOR_SCHEDULE");
  return s;
}
export function assertScheduledPolicy(input: {
  agreement: { collectorTerms: unknown };
  opensAt: Date; closesAt: Date;
  collectorEligibilityPolicy: { enabled: boolean; allocationMode: string; policyVersion: string; policy: unknown; policyHash: string; lockedAt: Date | null } | null;
}) {
  const s = scheduledTerms(input.agreement.collectorTerms);
  if (!s) return null;
  const p = input.collectorEligibilityPolicy;
  if (!p?.lockedAt || p.lockedAt >= input.opensAt || input.opensAt.toISOString() !== s.opensAt ||
      input.closesAt.getTime() !== input.opensAt.getTime()+72*3600000 ||
      p.policyHash !== s.policyHash || hashCollectorEligibilityConfig(parseCollectorEligibilityConfig({
        enabled:p.enabled, allocationMode:p.allocationMode, policyVersion:p.policyVersion, policy:p.policy,
      })) !== s.policyHash) throw new Error("INVALID_SCHEDULED_COLLECTOR_POLICY");
  return s;
}
