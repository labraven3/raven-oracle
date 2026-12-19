# Fair collector allocation

Raven Oracle should support genuine collectors, legitimate traders and communities without giving bots or insiders an unfair advantage. It is not a system for preventing resale or claiming to identify a person's motives from a wallet.

## Product contract
- Creator Studio: let a founder choose direct public applications, protected community allocations, or a hybrid with explicit spot caps per pool. Never require an alpha group to participate in a public allocation.
- Publish eligibility rules, dates, allocation sizes and draw method before applications open. Pin policy version and evidence configuration to each campaign. No silent edits after opening.
- Collector: connect wallet, sign a one-time challenge, complete any disclosed humanity check, view eligibility and human-readable reasons, and request review before the deadline. No private keys or seed phrases.
- Community: use existing protected collaboration, unique entry, settlement and sealed allowlist infrastructure; no CM-selected replacements or undisclosed reserved spots.
- Wallet history: initially informational or opt-in positive criteria (e.g. prior collection engagement), with chain, source, window and rationale disclosed. No rejection for flipping, trading frequency alone, holding duration alone, NFT portfolio value, group membership or a new wallet.
- Humanity verification: provider adapter returning verified/missing/unavailable; do not present a numeric humanity score until there is real, calibrated evidence. No claim of guaranteed bot detection. Suspected abuse or unavailable data requires review, not a definitive accusation.
- Enforce duplicate wallet/participant and confirmed campaign automation abuse server-side. Use transaction-level uniqueness and existing replay-protected wallet challenges. Evidence must be server-derived, scoped, timestamped, and attributable to a versioned verifier. Never trust flags supplied by a browser.
- Review: authorized reviewers only; reason, evidence reference and audit event required; review deadlines and appeals visible. Never expose raw identifiers, signatures, behavioral histories or provider payloads publicly.
- Freeze: resolve pending entries or apply a prepublished deadline policy; no unverifiable entries enter draw. Commit policy hash and eligible candidate set before existing auditable random draw. No post-freeze edits. Respect existing allocation, settlement and randomness invariants.
- Publish a privacy-preserving result receipt with pool counts, eligible count, exclusion counts by broad category, snapshot commitment, draw proof and allocation totals. Avoid marketing claims of perfect humanity or guaranteed fairness.

## Incremental rollout
1. Pure eligibility evaluator and unit cases (this PR). It is not wired into production or an active campaign yet.
2. Map existing protected raffle and collaboration routes and authorization boundaries. Add additive persistence and an opt-in campaign policy, authenticated evidence adapters, review workflow, expiry and transaction-safe uniqueness. Preserve current behavior for legacy campaigns.
3. Add actual founder configuration, collector application and reviewer UI using existing shared chrome; use plain product-first copy. Add direct/hybrid allocation only through real existing draw machinery, not a parallel insecure draw.
4. Integrate policy and evidence commitments into the existing protected snapshot, settlement and independently verifiable receipts; add migration, concurrency, replay, cross-workspace authorization, privacy, provider outage, review, and full browser regression tests.
5. Run unit tests, full typecheck, lint, build, CI and immutable image workflow. Deploy only to the existing staging environment after gates pass and rollback is verified. Production unchanged; no new paid services or infrastructure without approval.

## Test the initial evaluator
From the repository root after dependency installation:
```sh
npx tsx --test scripts/collector-eligibility.test.ts
```

## Release blockers
No real humanity provider or wallet analytics integration is selected by this PR. No automatic wallet scoring, live UI, migration, campaign execution, or staging deployment is claimed. Before any live use, verify provider terms, chain coverage, data minimization, cost, evidence quality, false positives, and appeal handling.

## Slice 3 — advisory evidence and appeals

The new endpoints are available only through the existing authenticated collab router.
For a configured, locked PROTECTED_COMMUNITY policy, participants can read their
own current advisory evidence, refresh/persist an assessment (one refresh per
30 seconds), and submit one appeal per entry before the campaign closes.
An active, approved, independent platform ADMIN can list pending appeals and
resolve an appeal by rechecking actual server evidence with a recorded rationale.
A review can remain pending: it never grants eligibility or overrides evidence.
Project members, insiders, partner representatives and self-reviewers cannot review.
The assessment history is immutable; the appeal permits a single audited resolution.
No public receipts expose the evidence, applicant text, wallet signature or reviewer identity.

Routes (relative to /api/collabs):
- GET /campaigns/:campaignId/collector-policy
- PUT /campaigns/:campaignId/collector-policy
- POST /campaigns/:campaignId/collector-policy/lock
- GET /campaigns/:campaignId/collector-evidence
- POST /campaigns/:campaignId/collector-evidence/refresh (empty body)
- POST /campaigns/:campaignId/collector-appeal (reason only)

Admin routes (relative to /api/admin/collabs):
- GET /campaigns/:campaignId/collector-appeals
- POST /campaigns/:campaignId/collector-appeals/:entryId/review (reason only)

Evidence uses existing Solana and EVM signed challenge verification (including
the original binding, signer, timing and scope); existing unique participant,
Discord, wallet and project-award constraints remain the authority. Fresh
assessments expire in five minutes or when the campaign closes, whichever comes
first. This is distinct from the five-minute original challenge expiry: a
signature accepted on time remains bound to that campaign. The current API
recomputes its advisory result rather than trusting historical assessments.
External humanity and automation checks are explicitly unavailable; without a
configured verifier, no participant receives an automatic eligible result.
Wallet history interfaces are informational only. Do not treat trading as abuse.

**Slice 3 historical limitation (resolved for scheduled proposals in Slice 4):**
legacy reservations open immediately. Existing legacy campaigns are unchanged.
The protected-community API supports scheduled advisory policies as described
below; direct/hybrid modes and live collector enforcement remain unsupported.

Collector CI now runs policy/evidence unit tests, Prisma validate/generate,
full typecheck, migrations on disposable Postgres, existing protected-campaign
integration (including simultaneous duplicate registration and wallet proof
attempts, missing providers, appeals and audit immutability), draw regression
tests, lint and build. No provider requests or real deployment are made.


## Slice 4 — scheduled, partner-accepted advisory commitments

Founder-only POST /workspaces/:projectId/proposals may include
`collector: { opensAt: "<UTC ISO timestamp with milliseconds>", config: {...} }`.
The config must enable PROTECTED_COMMUNITY with the supported policy version.
The opening is a future timestamp; the existing 72-hour window begins then.
The proposal immediately commits the canonical policy hash, advisory mode
and opening to v5 collaboration terms. Partner inbox returns those exact
terms; acceptance and reservation must occur before opening. Changes require
a new proposal and new independent acceptance, not a policy override.
Reservation and locked policy creation are one transaction. Existing
immediate-open proposals, marketplace offers and v1–v4 terms remain unchanged.
The public receipt reports SCHEDULED before opening; registration and wallet
proof still use the existing time and authorization checks.

For these scheduled campaigns the freeze derives the advisory commitment from
the existing validated wallet candidate set, never client-provided IDs.
Assessment freshness is evaluated at the final millisecond before closing,
with a five-minute maximum assessment TTL and the same evidence provenance
checks. The latest pre-close assessment is selected by observedAt descending,
then assessment ID ascending. Missing, stale, mismatched, unrecognized or
unresolved evidence is pending, not eligible. Appeals must be resolved before
the exclusive closing deadline; no retrospective override. The commitment
contains policy version/hash, cutoff, prospective eligible IDs, pending and
ineligible counts and a digest of the underlying decisions. No raw assessment
payload, identity, wallet, or appeal text is disclosed. The receipt hash
appends a versioned advisory commitment while the existing snapshotHash,
candidate order, beacon plan, witness and settlement allocation stay unchanged.
Draw evidence and settlement reconstruct and compare the commitment using
immutable historical evidence. Database guards reject scheduled policy
changes and post-freeze entry/proof/assessment/appeal writes. Serializable
freeze detects concurrent scheduled writes via the campaign row.

**Release boundary.** The Slice 4 witness and browser originally supported
only the legacy format. Slice 5 adds advisory verification in source. The
default-off COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED flag remains restricted
to non-production environments with snapshot, evidence and settlement workers
disabled. No previously frozen advisory campaign may be promoted into a live
draw by turning on those workers. No runtime configuration has been changed.

Advisory mode is NOT eligibility enforcement.
There is NO configured humanity or automation provider and no candidate is
treated as collector-eligible merely because of registration or wallet proof.
The actual protected draw uses its original candidate set (including pending
advisory participants) and existing prior-award duplicate rules. Do not
advertise an eligibility-filtered mint or activate these changes in production.
A real, independently reviewed provider and an explicitly versioned
enforcing draw protocol, reviewer/UI flow, independent witness compatibility
review, and end-to-end staging validation are still required before filtering
live winners. No provider spend or deployment is authorized by this slice.

CI includes schedule/commitment unit tests and disposable database tests for
scheduled reservation, policy/partner binding, races, legacy behavior,
missing evidence, tampering and frozen writes, in addition to full typecheck,
build and prior protected draw/wallet/settlement tests. At the Slice 4 checkpoint the pinned frontend
lint baseline was 53 errors and 60 warnings. Slice 5 resolves the errors in a
separate commit. The 60 warnings remain documented. The same lint rules and
CI guard still apply, and changing web files requires a successful full lint.

## Slice 5 — verifying a frozen receipt

The standalone observer in `scripts/collab-witness.mjs` uses only Node built-ins.
It checks the queue against the public receipt, the ordered candidate list,
wallet commitments, allocation counts, exact timestamps, pinned Quicknet
parameters and its independent observation window. It writes one Ed25519
record per campaign using exclusive file creation. A queue item and receipt
with conflicting policy hashes, unknown versions or unexpected fields fail.

The legacy hash input stays byte-for-byte unchanged. For an advisory snapshot
append two elements to the existing receipt array before hashing its JSON:
`"collector-advisory"` and the canonical JSON **string** of the flat v1
commitment (keys in ascending lexicographic order). Never append null or a
placeholder to legacy receipts. Advisory v1 accepts only the two supported
protected-community policy hashes, an empty eligible list (no automation
provider), and counts that account for every candidate. The cutoff is one
millisecond before close. The public API replays frozen evidence and accepted
terms without exposing assessment records or appeal text.

At `/collabs/proofs/<campaignId>`, check the frozen hashes or verify a
completed draw using a witness public key obtained outside Raven. The key
is processed locally. The browser checks the Ed25519 record, signed time
window, Quicknet round and BLS signature, derived randomness, original
ranking, settlement counts, releases and award tiers. A receipt-supplied
key alone cannot earn a trusted result. A hash-only match does not establish
independent publication, applicant eligibility or completeness of registration.

Private user, Discord and wallet matches cannot be independently established
from the public commitments. The API rechecks the exact exclusions against
chronologically earlier project awards before returning a settlement. The
browser rejects inconsistent results. A trusted result covers only the
original ranking. The witness cannot attest the status, settlement, awards
or exclusion list, including an empty list. Unavailable receipts get a
separate result. Queue polling checks the stored signature, commitment and
time window again and fails health on a disagreement without overwriting it.
Slice 5 activates no eligibility filtering. The dashboard surfaces are described below.

Collector CI uses disposable keys, the existing Quicknet round 42 vector,
temporary exclusive witness records, disposable Postgres and the built browser
page with intercepted fixture responses. Independent operator review, deployed
version compatibility, trusted key distribution and a separately authorized
staging rehearsal are still required before live use. No deployment is part of
these tests.

## Slice 5C review

Scheduled previews require an unbound project. Project locking prevents a
mint target from being added while a preview proposal or reservation is
outstanding. A founder can still cancel an unbound preview to release the
budget, including after freeze. The frozen receipt remains available as
history. Cancellation cannot replace the candidates or create awards.
Mint-bound cancellation rules and prior project award limits remain intact.
Do not promote preview databases. Any pre-existing frozen, mint-bound
advisory reservation needs operator reconciliation before reuse.

Disabling preview hides scheduled discovery and stops acceptance, registration,
wallet and assessment writes. Historical receipts stay readable. Live snapshot
and draw workers exclude scheduled agreements before applying queue limits.
Registered participants cannot access a competing appeal queue or resolve
appeals in that campaign, even with approved administrator status.
PRIOR_PROJECT_AWARD indicates an allocation limit and carries no abuse claim.

## Slice 6 — advisory dashboards

Open Collabs → Eligibility. The collector page at /collabs/eligibility shows
scheduled matches from the signed-in account’s latest 100 registrations.
A current check is a read. Refresh saves a new server assessment with a
30-second cooldown. One appeal per entry is allowed before close. Submitted
reasons are private to the collector and authorized independent review.
Closed entries show the collector’s own appeal history. Checks expire after
at most five minutes. No provider is configured. Missing or expired results
cannot grant eligibility. No client-side decision is submitted.

At /collabs/eligibility/founder, verified founders see available GTD and FCFS,
their latest scheduled proposals, exact hashes, acceptance, lock state and
registration counts. The dashboard does not list individual applicants,
wallets or appeals. Scheduling requires a project without a mint target,
available budgets, and an explicitly enabled non-production preview.
The permitted founder can propose an opening and humanity-proof preference.
After the community accepts exact terms the founder can confirm reservation
and lock the policy. Use the workspace for audited cancellation and release.
The live draw workers do not process scheduled previews.

For local verification use an isolated development database with the planning
feature available. For scheduled actions use the existing preview setting
only in that isolated environment with all live worker flags off. Never
reuse a live database. The CI browser suite intercepts all API calls and
exercises both dashboards without remote providers or deployed services.
