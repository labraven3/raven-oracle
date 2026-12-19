/**
 * Pure policy evaluation for collector allocations. Call only with evidence
 * resolved by trusted server-side verifiers; never accept these flags from clients.
 * This module does not detect bots, prove humanity, or authorize a draw by itself.
 */
export const COLLECTOR_POLICY_VERSION = "collector-eligibility-v1" as const;

export type ProofState = "verified" | "missing" | "unavailable";
export type AbuseState = "no_confirmed_abuse" | "confirmed" | "suspected" | "unavailable";
export type CollectorPolicy = Readonly<{ requireHumanityProof: boolean }>;
export type CollectorEvidence = Readonly<{
  walletOwnership: ProofState;
  humanity: ProofState;
  duplicateEntry: AbuseState | "prior_project_award";
  automationAbuse: AbuseState;
}>;
export type Reason =
  | "PRIOR_PROJECT_AWARD" | "DUPLICATE_ENTRY" | "CONFIRMED_AUTOMATION_ABUSE"
  | "WALLET_PROOF_REQUIRED" | "WALLET_VERIFIER_UNAVAILABLE"
  | "HUMANITY_PROOF_REQUIRED" | "HUMANITY_VERIFIER_UNAVAILABLE"
  | "DUPLICATE_REVIEW_REQUIRED" | "AUTOMATION_REVIEW_REQUIRED";
export type CollectorDecision = Readonly<{
  policyVersion: typeof COLLECTOR_POLICY_VERSION;
  status: "eligible" | "ineligible" | "pending_review";
  reasons: readonly Reason[];
}>;

export function evaluateCollectorEligibility(
  policy: CollectorPolicy,
  evidence: CollectorEvidence,
): CollectorDecision {
  const blocked: Reason[] = [];
  const pending: Reason[] = [];
  if (evidence.duplicateEntry === "prior_project_award") blocked.push("PRIOR_PROJECT_AWARD");
  else if (evidence.duplicateEntry === "confirmed") blocked.push("DUPLICATE_ENTRY");
  else if (evidence.duplicateEntry !== "no_confirmed_abuse") pending.push("DUPLICATE_REVIEW_REQUIRED");
  if (evidence.automationAbuse === "confirmed") blocked.push("CONFIRMED_AUTOMATION_ABUSE");
  else if (evidence.automationAbuse !== "no_confirmed_abuse") pending.push("AUTOMATION_REVIEW_REQUIRED");
  if (evidence.walletOwnership !== "verified") {
    pending.push(evidence.walletOwnership === "missing" ? "WALLET_PROOF_REQUIRED" : "WALLET_VERIFIER_UNAVAILABLE");
  }
  if (policy.requireHumanityProof && evidence.humanity !== "verified") {
    pending.push(evidence.humanity === "missing" ? "HUMANITY_PROOF_REQUIRED" : "HUMANITY_VERIFIER_UNAVAILABLE");
  }
  return {
    policyVersion: COLLECTOR_POLICY_VERSION,
    status: blocked.length ? "ineligible" : pending.length ? "pending_review" : "eligible",
    reasons: [...blocked, ...pending],
  };
}
