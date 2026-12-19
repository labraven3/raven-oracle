import { z } from "zod";
import { evaluateCollectorEligibility, type CollectorPolicy } from "../../lib/collector-eligibility.js";
import { normalizeProofAddress, verifyBoundWalletProof, walletChallengeMessage } from "./wallet-proof-policy.js";

export const COLLECTOR_EVIDENCE_VERSION = "collector-evidence-v1";
export const ASSESSMENT_TTL_MS = 5 * 60_000;
const provenance = {
  source: z.string().min(1).max(100),
  version: z.string().min(1).max(100),
  observedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
};
const proof = z.object({ ...provenance, state: z.enum(["verified", "missing", "unavailable"]) }).strict();
const abuse = z.object({ ...provenance, state: z.enum(["no_confirmed_abuse", "confirmed", "suspected", "unavailable"]) }).strict();
export const collectorEvidenceSchema = z.object({
  walletOwnership: proof,
  humanity: proof,
  duplicateEntry: abuse.extend({ state: z.enum(["no_confirmed_abuse", "confirmed", "suspected", "unavailable", "prior_project_award"]) }),
  automationAbuse: abuse,
}).strict();
export type CollectorEvidenceBundle = z.infer<typeof collectorEvidenceSchema>;

// Future providers must be installed and called by trusted server code only.
// No HTTP endpoint accepts provider responses or trust flags from an applicant.
export interface CollectorSignalSubject {
  campaignId: string;
  entryId: string;
  chain: string | null;
  walletAddress: string;
}
export interface CollectorVerificationProvider {
  readonly source: string;
  readonly version: string;
  verifyHumanity(subject: CollectorSignalSubject): Promise<z.infer<typeof proof>>;
  checkAutomationAbuse(subject: CollectorSignalSubject): Promise<z.infer<typeof abuse>>;
}
export interface CollectorWalletHistoryProvider {
  readonly source: string;
  readonly version: string;
  // Informational only; never feed trading frequency, wealth or wallet age into abuse.
  readCollectionActivity(subject: CollectorSignalSubject): Promise<Readonly<{
    observedAt: string; expiresAt: string; collections: readonly string[];
  }>>;
}

export function evaluateFreshCollectorEvidence(policy: CollectorPolicy, input: unknown, now: Date) {
  const evidence = collectorEvidenceSchema.parse(input);
  function fresh(signal: { observedAt: string; expiresAt: string }) {
    const start = Date.parse(signal.observedAt), end = Date.parse(signal.expiresAt), time = now.getTime();
    return Number.isFinite(time) && start <= time && time < end && start < end;
  }
  const current = {
    walletOwnership: fresh(evidence.walletOwnership) ? evidence.walletOwnership.state : "unavailable" as const,
    humanity: fresh(evidence.humanity) ? evidence.humanity.state : "unavailable" as const,
    duplicateEntry: fresh(evidence.duplicateEntry) ? evidence.duplicateEntry.state : "unavailable" as const,
    automationAbuse: fresh(evidence.automationAbuse) ? evidence.automationAbuse.state : "unavailable" as const,
  };
  return evaluateCollectorEligibility(policy, current);
}

type WalletBinding = Parameters<typeof walletChallengeMessage>[0];
type StoredProof = {
  entryId: string; campaignId: string; challengeId: string; address: string; signature: string; verifiedAt: Date;
  challenge: { id: string; entryId: string; address: string; message: string; nonce: string; createdAt: Date; expiresAt: Date };
};
export function validateStoredCollectorWallet(input: {
  binding: Omit<WalletBinding, "address" | "nonce" | "expiresAt">;
  proof: StoredProof | null;
  entryCreatedAt: Date;
  opensAt: Date;
  closesAt: Date;
  now: Date;
}): "verified" | "missing" | "unavailable" {
  const p = input.proof;
  if (!p) return "missing";
  const c = p.challenge, b = input.binding;
  // Challenge expiry governs when a signature may be accepted, not how long
  // a successfully locked wallet remains bound to its campaign.
  if (p.entryId !== b.entryId || p.campaignId !== b.campaignId || c.id !== p.challengeId ||
      c.entryId !== b.entryId || c.address !== p.address ||
      p.verifiedAt < input.entryCreatedAt || p.verifiedAt < input.opensAt || p.verifiedAt >= input.closesAt ||
      p.verifiedAt < c.createdAt || p.verifiedAt >= c.expiresAt || p.verifiedAt > input.now) return "unavailable";
  try {
    if (normalizeProofAddress(b.mintChain, p.address) !== p.address) return "unavailable";
    const message = walletChallengeMessage({ ...b, address: p.address, nonce: c.nonce, expiresAt: c.expiresAt });
    return c.message === message && verifyBoundWalletProof(b.mintChain, p.address, message, p.signature) ? "verified" : "unavailable";
  } catch { return "unavailable"; }
}

export const collectorAppealInput = z.object({ reason: z.string().trim().min(10).max(1000) }).strict();
export const collectorReviewInput = z.object({ reason: z.string().trim().min(10).max(1000) }).strict();
