// Independent browser implementation. No database, server verifier, network
// requests or secrets are needed to replay an exported receipt.
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { ed25519 } from "@noble/curves/ed25519";
import { bls12_381 } from "@noble/curves/bls12-381";

type Candidate = {id: string; wallet: string};
type Advisory = {
  version: string; mode: string; enforcementActive: boolean;
  policyVersion: string; policyHash: string; evidenceCommitment: string;
  cutoff: string; reviewDeadline: string; eligibleEntryIds: string[];
  pendingCount: number; ineligibleCount: number;
};
type Snapshot = {
  campaignId: string; algorithmVersion: string; snapshotHash: string; receiptHash: string;
  candidateCount: number; candidates: Candidate[]; gtd: number; fcfs: number;
  beaconChainHash: string; beaconRound: number; beaconAt: string; frozenAt: string;
  collectorCommitment?: Advisory | null;
};
type DrawEvidence = {
  campaignId: string; receiptHash: string; beaconRound: number; beaconSignature: string;
  randomness: string; witnessKey: string; witnessSignature: string; witnessedAt: string; verifiedAt: string;
  result: {gtd: string[]; fcfs: string[]; unfilledGtd: number; unfilledFcfs: number};
};
type Settlement = {
  algorithmVersion: string; receiptHash: string; evidenceHash: string; settledAt: string;
  gtdCount: number; fcfsCount: number; releasedGtd: number; releasedFcfs: number;
  excludedEntryIds: string[]; awards: {entryId: string; tier: string}[];
};
export type Receipt = {
  campaignId: string; collectorPolicyHash?: string | null; stage: string; termsHash: string; opensAt?: string; closesAt: string;
  gtd: number; fcfs: number;
  plan: {beaconRound: number; beaconAt: string; freezeBy: string; beaconChainHash: string};
  beaconPublicKey: string; beaconScheme: string; snapshot: Snapshot | null;
  externalAnchorVerified: boolean; beaconSignatureVerified: boolean; internalAwardsIssued?: boolean; awardsEnabled: false;
  recovery?: {reason:string; freezeBy:string; beaconRound:number; releasedGtd:number; releasedFcfs:number; recoveredAt:string} | null;
  evidence?: DrawEvidence | null; settlement?: Settlement | null;
};

const chain = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
const publicKey = "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a";
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hash = (v: unknown) => bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(v))));
const hex = (v: unknown) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000;

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error("RECEIPT_MISMATCH");
}
function iso(value: string) {
  requireValid(typeof value === "string" && new Date(value).toISOString() === value);
  return Date.parse(value);
}
function exact(value: object, fields: string) {
  const expected = fields.split(" ");
  requireValid(!Array.isArray(value) && expected.length === Object.keys(value).length &&
    expected.every(key => Object.hasOwn(value, key)));
}
function advisoryJson(a: Advisory, r: Receipt, total: number) {
  exact(a, "version mode enforcementActive policyVersion policyHash cutoff reviewDeadline eligibleEntryIds pendingCount ineligibleCount evidenceCommitment");
  requireValid(a.version === "raven-collector-advisory-v1" && a.mode === "ADVISORY" && a.enforcementActive === false &&
    a.policyVersion === "collector-eligibility-v1" && hex(a.policyHash) && hex(a.evidenceCommitment) &&
    a.reviewDeadline === r.closesAt && iso(a.cutoff) === iso(r.closesAt) - 1 &&
    r.opensAt && iso(r.opensAt) === iso(r.closesAt) - 72*3600000);
  // v1 has no trusted automation provider. Even a correctly rehashed claim
  // of clearance is invalid. A provider-enabled version needs its own parser.
  requireValid(Array.isArray(a.eligibleEntryIds) && a.eligibleEntryIds.length === 0 &&
    count(a.pendingCount) && count(a.ineligibleCount) && a.pendingCount + a.ineligibleCount === total);
  requireValid([true,false].some(requireHumanityProof => a.policyHash === hash({
    allocationMode:"PROTECTED_COMMUNITY", enabled:true, policy:{requireHumanityProof}, policyVersion:a.policyVersion
  })));
  return JSON.stringify(Object.fromEntries(Object.entries(a).sort(([x],[y]) => x < y ? -1 : x > y ? 1 : 0)));
}

function checkSnapshot(r: Receipt, expectedCampaign: string) {
  const s = r.snapshot;
  requireValid(s && typeof r.campaignId === "string" && uuid.test(r.campaignId) && r.campaignId === expectedCampaign &&
    s.campaignId === r.campaignId && hex(r.termsHash) && s.algorithmVersion === "raven-draw-preview-v1");
  requireValid(!Object.hasOwn(r,"collectorPolicyHash") || r.collectorPolicyHash === (s.collectorCommitment?.policyHash ?? null));
  exact(s, "campaignId algorithmVersion snapshotHash receiptHash candidateCount candidates gtd fcfs beaconChainHash beaconRound beaconAt frozenAt" +
    (Object.hasOwn(s,"collectorCommitment") ? " collectorCommitment" : ""));
  requireValid(!("excludedEntryIds" in r) && !("exclusions" in r) && !r.recovery && r.awardsEnabled === false &&
    count(r.gtd) && count(r.fcfs) && s.gtd === r.gtd && s.fcfs === r.fcfs &&
    Array.isArray(s.candidates) && s.candidateCount === s.candidates.length && s.candidateCount <= 10000);
  let previous = "";
  const wallets = new Set<string>();
  for (const c of s.candidates) {
    exact(c, "id wallet");
    requireValid(typeof c.id === "string" && uuid.test(c.id) && c.id > previous && hex(c.wallet) && !wallets.has(c.wallet));
    previous = c.id;
    wallets.add(c.wallet);
  }
  const snapshotHash = hash(["raven-draw-snapshot-v1", s.candidates.map(c => [c.id, c.wallet])]);
  const close = iso(r.closesAt), frozen = iso(s.frozenAt);
  const round = Math.ceil((close + 1800000 - 1692803367000) / 3000) + 1;
  const beaconAt = 1692803367000 + (round - 1) * 3000;
  requireValid(round > 0 && round <= 2147483647 && s.snapshotHash === snapshotHash &&
    r.beaconPublicKey === publicKey && r.beaconScheme === "bls-unchained-g1-rfc9380" &&
    s.beaconChainHash === chain && r.plan.beaconChainHash === chain && round === s.beaconRound &&
    r.plan.beaconRound === round && iso(s.beaconAt) === beaconAt && r.plan.beaconAt === s.beaconAt &&
    iso(r.plan.freezeBy) === beaconAt - 300000 && close <= frozen && frozen <= beaconAt - 300000);
  const payload = [s.algorithmVersion,r.campaignId,r.termsHash,r.closesAt,s.frozenAt,s.gtd,s.fcfs,chain,round,s.beaconAt,snapshotHash,s.candidateCount];
  if (s.collectorCommitment != null) payload.push("collector-advisory",advisoryJson(s.collectorCommitment,r,s.candidateCount));
  requireValid(hash(payload) === s.receiptHash);
  return s;
}

function checkEvidence(s: Snapshot, e: DrawEvidence, trustedKey: string) {
  exact(e, "campaignId receiptHash beaconRound beaconSignature randomness witnessKey witnessSignature witnessedAt verifiedAt result");
  requireValid(e.campaignId === s.campaignId && e.receiptHash === s.receiptHash && e.beaconRound === s.beaconRound &&
    iso(e.witnessedAt) >= iso(s.frozenAt) && iso(e.witnessedAt) <= iso(s.beaconAt) - 300000 &&
    iso(e.verifiedAt) >= iso(s.beaconAt) && hex(e.witnessKey) && (!trustedKey || trustedKey === e.witnessKey) &&
    typeof e.witnessSignature === "string" && /^[a-f0-9]{128}$/.test(e.witnessSignature) &&
    typeof e.beaconSignature === "string" && /^[a-f0-9]{96}$/.test(e.beaconSignature));
  const signature = hexToBytes(e.witnessSignature), key = hexToBytes(e.witnessKey);
  for (const wire of [key, signature.slice(0,32)]) {
    const point = ed25519.Point.fromHex(wire, false);
    requireValid(!point.isSmallOrder() && point.isTorsionFree());
  }
  const message = JSON.stringify(["raven-independent-witness-v1",s.campaignId,s.receiptHash,s.beaconRound,e.witnessedAt]);
  requireValid(ed25519.verify(signature,new TextEncoder().encode(message),key,{zip215:false}));

  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0,BigInt(s.beaconRound),false);
  const bls = bls12_381.shortSignatures;
  const digest = bls.hash(sha256(bytes),"BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_");
  const beacon = hexToBytes(e.beaconSignature);
  requireValid(bls.verify(beacon,digest,hexToBytes(publicKey)) && bytesToHex(sha256(beacon)) === e.randomness);
  const ranked = s.candidates.map(c => ({id:c.id,rank:hash(["raven-draw-rank-v1",s.snapshotHash,e.randomness,c.id])}))
    .sort((a,b) => a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(x=>x.id);
  const gtd = ranked.slice(0,s.gtd), fcfs = ranked.slice(s.gtd,s.gtd+s.fcfs);
  exact(e.result,"gtd fcfs unfilledGtd unfilledFcfs");
  requireValid(JSON.stringify(e.result.gtd) === JSON.stringify(gtd) && JSON.stringify(e.result.fcfs) === JSON.stringify(fcfs) &&
    e.result.unfilledGtd === s.gtd-gtd.length && e.result.unfilledFcfs === s.fcfs-fcfs.length);
  return ranked;
}

function checkSettlement(s: Snapshot, e: DrawEvidence, a: Settlement, ranked: string[]) {
  exact(a,"algorithmVersion receiptHash evidenceHash settledAt gtdCount fcfsCount releasedGtd releasedFcfs excludedEntryIds awards");
  requireValid(a.algorithmVersion === "raven-settlement-v1" && a.receiptHash === s.receiptHash &&
    a.evidenceHash === hash([s.receiptHash,e.beaconRound,e.beaconSignature,e.randomness,e.witnessKey,e.witnessedAt,e.witnessSignature]) &&
    iso(a.settledAt) >= iso(e.verifiedAt) && Array.isArray(a.awards) && Array.isArray(a.excludedEntryIds));
  const candidates = new Set(ranked), excluded = new Set(a.excludedEntryIds);
  requireValid(excluded.size === a.excludedEntryIds.length && a.excludedEntryIds.every((id,i) =>
    candidates.has(id) && (i === 0 || id > a.excludedEntryIds[i-1])));
  const remaining = ranked.filter(id => !excluded.has(id));
  const gtd = remaining.slice(0,s.gtd), fcfs = remaining.slice(s.gtd,s.gtd+s.fcfs);
  const expected = new Map<string,string>();
  for (const id of gtd) expected.set(id,"GTD");
  for (const id of fcfs) expected.set(id,"FCFS");
  requireValid(a.gtdCount === gtd.length && a.fcfsCount === fcfs.length &&
    a.releasedGtd === s.gtd-gtd.length && a.releasedFcfs === s.fcfs-fcfs.length && a.awards.length === expected.size);
  for (const award of a.awards) {
    exact(award,"entryId tier");
    requireValid(expected.has(award.entryId) && expected.get(award.entryId) === award.tier);
    expected.delete(award.entryId);
  }
}

export type Verification = "snapshot" | "untrusted-key" | "private-exclusions" | "verified" | "invalid";
export function verifyReceipt(r: Receipt, expectedCampaign: string, trustedKey = ""): Verification {
  try {
    const s = checkSnapshot(r,expectedCampaign);
    requireValid(r.externalAnchorVerified === Boolean(r.evidence) && r.beaconSignatureVerified === Boolean(r.evidence) &&
      (r.internalAwardsIssued ?? false) === Boolean(r.settlement) && (r.stage === "UNAVAILABLE" ||
        r.stage === (r.settlement ? "SETTLED" : "SNAPSHOT_FROZEN")));
    if (!r.evidence) {
      requireValid(!r.settlement);
      return "snapshot";
    }
    const ranked = checkEvidence(s,r.evidence,trustedKey);
    if (r.settlement) {
      checkSettlement(s,r.evidence,r.settlement,ranked);
      // Previous winners are matched by private identifiers. A list in the
      // public JSON is never sufficient authority to certify exclusions.
      if (r.settlement.excludedEntryIds.length) return "private-exclusions";
    }
    return trustedKey ? "verified" : "untrusted-key";
  } catch { return "invalid"; }
}
