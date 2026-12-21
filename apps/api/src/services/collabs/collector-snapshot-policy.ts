import { createHash } from "node:crypto";
import { collectorEvidenceSchema, evaluateFreshCollectorEvidence, COLLECTOR_EVIDENCE_VERSION } from "./collector-evidence-policy.js";
import type { CollectorEligibilityConfig } from "./collector-eligibility-policy.js";

export const COLLECTOR_SNAPSHOT_VERSION = "raven-collector-advisory-v1";
export function canonicalCollectorJson(v: unknown): string {
  if (Array.isArray(v)) return "["+v.map(canonicalCollectorJson).join(",")+"]";
  if (v && typeof v === "object") return "{"+Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>JSON.stringify(k)+":"+canonicalCollectorJson(x)).join(",")+"}";
  return JSON.stringify(v) ?? "null";
}
const hash = (v:unknown) => createHash("sha256").update(canonicalCollectorJson(v)).digest("hex");
type Assessment = { id:string; policyVersion:string; policyHash:string; observedAt:Date; expiresAt:Date; status:string; evidence:unknown };
type Appeal = { createdAt:Date; resolvedAt:Date|null; resolutionAssessmentId:string|null };
export type FrozenCollectorEntry = { id:string; collectorAssessments:readonly Assessment[]; collectorAppeal:Appeal|null };
export function buildCollectorCommitment(input:{config:CollectorEligibilityConfig;policyHash:string; opensAt:Date; closesAt:Date; entries:readonly FrozenCollectorEntry[]}) {
  // Exclusive closing/review deadline. Assessments expire at closing, so use
  // the final representable millisecond of the application window.
  const cutoff = new Date(input.closesAt.getTime()-1);
  const entries=[...input.entries].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  if (new Set(entries.map(e=>e.id)).size !== entries.length) throw new Error("DUPLICATE_COLLECTOR_CANDIDATE");
  const decisions=entries.map(entry=>{
    const a=entry.collectorAssessments[0];
    const appeal=entry.collectorAppeal;
    const unresolved=Boolean(appeal && appeal.createdAt < input.closesAt && (!appeal.resolvedAt || appeal.resolvedAt >= input.closesAt));
    let status:"eligible"|"pending_review"|"ineligible"="pending_review";
    if (!unresolved && a && a.policyHash===input.policyHash && a.policyVersion===input.config.policyVersion &&
        a.observedAt>=input.opensAt && a.observedAt<=cutoff && a.expiresAt>cutoff && a.expiresAt<=input.closesAt &&
        a.expiresAt.getTime()-a.observedAt.getTime()<=300000) {
      const parsed=collectorEvidenceSchema.safeParse(a.evidence);
      if (parsed.success) {
        const e=parsed.data;
        // No external verifiers currently installed. Never accept fabricated
        // provider clearance, even if a stored payload has the right shape.
        const known=e.walletOwnership.source==="protected-wallet-proof" && e.walletOwnership.version===COLLECTOR_EVIDENCE_VERSION &&
          e.duplicateEntry.source==="protected-entry-and-award-constraints" && e.duplicateEntry.version===COLLECTOR_EVIDENCE_VERSION &&
          e.humanity.source==="unconfigured" && e.humanity.version==="none" && e.humanity.state==="unavailable" &&
          e.automationAbuse.source==="unconfigured" && e.automationAbuse.version==="none" && e.automationAbuse.state==="unavailable" &&
          Object.values(e).every(s=>Date.parse(s.observedAt)===a.observedAt.getTime() && Date.parse(s.expiresAt)===a.expiresAt.getTime());
        if (known) {
          const result=evaluateFreshCollectorEvidence(input.config.policy,e,cutoff).status;
          const stored=result==="eligible"?"ELIGIBLE":result==="ineligible"?"INELIGIBLE":"PENDING_REVIEW";
          if (a.status===stored) status=result;
        }
      }
    }
    return {id:entry.id,status,assessmentId:a?.id??null,evidenceHash:a?hash(a.evidence):null,
      appeal:appeal && appeal.createdAt<input.closesAt?{createdAt:appeal.createdAt.toISOString(),resolvedAt:appeal.resolvedAt && appeal.resolvedAt<input.closesAt?appeal.resolvedAt.toISOString():null,resolutionAssessmentId:unresolved?null:appeal.resolutionAssessmentId}:null};
  });
  return {version:COLLECTOR_SNAPSHOT_VERSION,mode:"ADVISORY" as const,enforcementActive:false,
    policyVersion:input.config.policyVersion,policyHash:input.policyHash,cutoff:cutoff.toISOString(),reviewDeadline:input.closesAt.toISOString(),
    eligibleEntryIds:decisions.filter(d=>d.status==="eligible").map(d=>d.id),
    pendingCount:decisions.filter(d=>d.status==="pending_review").length,ineligibleCount:decisions.filter(d=>d.status==="ineligible").length,
    evidenceCommitment:hash([COLLECTOR_SNAPSHOT_VERSION,decisions])};
}
export type CollectorCommitment = ReturnType<typeof buildCollectorCommitment>;
