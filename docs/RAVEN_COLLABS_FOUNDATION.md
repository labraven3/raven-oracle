# Raven Collabs / Raven Guard — phase 1 foundation

Status: development preview only. The homepage and Collabs product page are UI work; the pure allocation policy is not yet connected to the database or API. Existing raffles are unchanged. No production migration or release is part of this draft.

## Product goal
Remove discretionary whitelist custody from collaboration managers and community representatives. A CM negotiates a collaboration but cannot reserve, distribute, replace, or export winner wallets. A fair draw is not sufficient if the entrant pool can be rigged.

## Required protected workflow
1. Founder establishes separate GTD and FCFS budgets per project. Verify founder authority independently of catalog submission.
2. CM proposes a collaboration with an independently verified community and quantities. Community representative accepts the same terms.
3. Founder or a narrowly scoped internal policy worker approves immutable terms and reserves the exact budget in a database transaction.
4. System creates protected raffle(s) with fixed eligibility, deadline, quantities and community identifiers. Reuse the existing raffle engine only after protected-mode guards are applied to all mutation paths.
5. Participants verify linked accounts and sign a fresh, domain-bound, expiring wallet challenge before the eligibility deadline.
6. System locks the eligible-entry snapshot and draws with publicly verifiable randomness, or uses a declared immutable FCFS ordering. Do not confuse GTD mint priority with a raffle's method of selecting winners.
7. System atomically records awards and ledger settlement. Unclaimed or unfilled spots return or go to predeclared alternates, never to a CM.
8. Founder obtains the canonical allowlist and integrity commitment. A supported mint contract or mint provider must enforce that commitment; exported spreadsheets alone cannot guarantee end-to-end integrity.

## Proposed data and enforcement
- ProjectMember: project-scoped membership, founder, CM and auditor permissions; partner membership is scoped to the community.
- AllocationPool: project and prize tier; total, reserved and distributed with database CHECK constraints.
- Collaboration: project, partner, proposed quantities, immutable accepted terms and state.
- AllocationEvent: append-only event, actor, agreement ID, prize tier, count, idempotency key and audit metadata.
- ProtectedRaffle: server-owned link to agreement and tier, with a unique constraint and immutable terms.
- AllocationAward: unique award per agreed policy and campaign; bound to verified participant and wallet.
- WalletVerification and AllowlistCommitment: challenge lifecycle and final canonical list digest.

The pure policy in apps/api/src/services/collabs/allocation-policy.ts validates arithmetic and actor classes. It does not authorize a request, persist a balance, enforce concurrency, or prove randomness. Never accept role or balance values from an HTTP caller. A transactional service must resolve membership and lock rows (or use serializable transactions with retries), enforce per-collaboration and project-wide limits, and record idempotent events. Settlement and raffle winner writes must share a transaction or use a durable reconciled outbox. Every existing creator/admin mutation path must enforce protected mode centrally; admin break-glass should be explicit, separately authorized and audited.

## Abuse cases and acceptance tests before release
- CM receives authority for 50 spots but tries to keep 10: rejected by backend, ledger remains unchanged.
- CM tries to change accepted quantities or select friends as winners: rejected, even by direct HTTP calls.
- Two concurrent 30-spot reservations against 50 available: cannot both succeed.
- Replayed reservation/draw/settlement request: cannot duplicate allocation.
- Fake community, restricted friends-only entrant pool, shared wallets, compromised partner, multiple accounts: independently verify community eligibility, review risk signals and disclose conflicts; no claim of perfect detection.
- Founder or platform admin bypasses protected rules via legacy route: rejected or recorded through controlled break-glass.
- Worker failure after closure: retry safely, no duplicate winners or lost reservations.
- Tampered exported list: commitment mismatch; supported mint integration rejects mismatched list.
- Regression: existing unprotected raffles, project approval, auth, CAPTCHA, winner export, Discord promotion, light/dark mode and mobile layout still work.

## Build and release gate
Follow docs/GOLDEN_RULES.md. Run existing CI, typecheck and build, plus policy tests (from apps/api: npx tsx --test src/services/collabs/allocation-policy.test.ts). Verify both themes and mobile/desktop manually. Do not deploy or describe Collabs as live until the transactional API, authorization, persistence, tests, audit and mint handoff are complete.


## Implemented planning slice (phase 2)
The additive Prisma migration and feature-gated API implement admin-verified founder provisioning, project-scoped membership, immutable starting budgets, proposal-only CM access, founder reservation/cancellation, and transactional per-tier ledger events. All writes lock the project row first. Proposal request IDs are idempotent and immutable; repeated reservations/cancellations do not reapply ledger events. The API never accepts an actor role from the caller. The SQL migration protects ledger events from UPDATE/DELETE, not from privileged database administrators. The API is disabled unless COLLAB_PLANNING_ENABLED=true. Enable only in staging after applying the migration and testing.

These are internal planning reservations, not partner-accepted allocations. Community verification and partner acceptance are NOT implemented. No endpoint can allocate a wallet, publish a protected raffle or settle winners. Distribution is intentionally unavailable until those requirements and legacy-path guards are enforced. Existing raffles remain independent. The initial budget cannot be resized and founder transfer is not exposed; audited amendment and recovery processes need a separate design. Project/user hard deletion is restricted where new foreign keys reference them; verify administrative deletion and privacy workflows before release.

Routes (all user routes require an active account):
- POST /api/admin/collabs/workspaces/:projectId/provision — full active ADMIN, founderId and independently verified evidence note (manual review).
- GET /api/collabs/workspaces — caller memberships.
- GET /api/collabs/workspaces/:projectId — member-only snapshot.
- POST .../:projectId/budget — founder initializes gtd/fcfs once.
- POST .../:projectId/members — founder grants CM/AUDITOR using userId.
- DELETE .../:projectId/members/:userId — founder revokes non-founder.
- POST .../:projectId/proposals — CM/founder submits requestId, communityName, communityUrl, gtd, fcfs.
- POST .../:projectId/proposals/:agreementId/decision — founder RESERVE or CANCEL.

Before release: run PostgreSQL integration tests for concurrency, transaction rollback across tiers, revoked/cross-project roles, replays, invalid requests, admin provisioning and legacy regression. The CI policy tests are not a substitute for integration tests.

The staging-only planning UI is available at /collabs/workspace and full-admin provisioning at /admin/collabs. The backend feature flag remains authoritative; the pages cannot activate it. The UI exposes member grants, budget initialization, proposals, reservation/cancellation, and recent ledger events. Verify actual page rendering and API authentication before enabling staging.


## Phase 3A — independent partner acceptance
A full active administrator must manually verify a Discord guild and its representative via independent official channels, then register a unique guild ID with the representative’s linked Discord account. Linking Discord alone is not proof of guild ownership. No automated guild-control or community-quality check is implemented. Self-verification by an admin is blocked. Admin revocation prevents future reservations and acceptance; existing reservations remain visible and can be cancelled by the founder. Representative rotation/re-verification requires a separate audited recovery workflow.

New proposals select verified community IDs, never a CM-supplied free-text recipient. The server snapshots the exact project, community, proposer, GTD and FCFS terms and computes a versioned SHA-256 digest. A separate authenticated representative accepts those exact terms; a proposer or any current project member cannot act as partner. Reservation checks current community status, linked Discord account, role separation and acceptance digest under transaction locks. Adding a representative to a project with an active agreement is blocked. Acceptance and agreement terms have database mutation guards. This does not detect secret personal relationships or alternate accounts. Legacy planning proposals have no verified community ID and must be cancelled/recreated. No mint grant or protected raffle publication is enabled.

Partner inbox: /collabs/partner. Admin verification/revocation: /admin/collab-communities. Searchable community directory in /collabs/workspace. API remains off by default. Before release: test concurrent accept/reserve/revoke, revoked accounts, unlink/relink, self-dealing, cross-project access, exact terms and legacy proposal cancellation. A complete PostgreSQL integration test suite is still required.


## Phase 3B — isolated protected campaign registration
New proposals bind the versioned policy into the accepted terms digest. After independent acceptance and founder reservation, a dedicated ProtectedCollabCampaign is created atomically with the reservation and its ledger events. Both GTD and FCFS refer to mint-access tiers; neither is an early-click giveaway. The fixed v1 policy opens for 72 hours, requires guild membership at least 7 days before opening, and excludes the proposer, community representative and current project members. Older proposals without the policy must be cancelled/recreated. The founder can cancel a reservation and close the campaign in the same transaction; this remains a planning/registration preview, not a live draw.

Protected records intentionally do not use the legacy Raffle/RaffleEntry tables: creator/admin legacy mutation paths must not reach them. Registration checks the linked Discord identity via the bot's authenticated guild-member endpoint, fails closed on service failure, rechecks identity and policy under project/community locks, and prevents duplicate Raven/Discord entries per campaign. It is a **registration of interest**, not a final eligible-wallet entry. The bot must be installed in the partner guild with appropriate access; external API and membership behavior require staging tests. Membership can change after verification and must be rechecked or handled by a declared snapshot policy before draws. No private keys, arbitrary wallet uploads, selected winners, wallet grants, or mint commitments exist in this slice. No claim of full anti-Sybil protection.

Authenticated preview pages: /collabs/campaigns and /collabs/campaigns/:id. API: GET /api/collabs/campaigns, GET /api/collabs/campaigns/:id, POST /api/collabs/campaigns/:id/register. The existing feature flag remains off by default. Before any real distribution, implement chain-specific wallet signature verification, immutable eligible snapshot, independently verifiable randomness, project-wide award limits, atomic settlement and unused allocation return, and final allowlist enforcement. The existing public raffle pages remain unchanged.

### CI integration gate
A new disposable PostgreSQL CI job applies the repository migrations and runs the protected campaign integration test. It exercises concurrent reservations, replay protection, missing/incorrect partner approval, role restrictions, duplicate registrations, append-only entry guard, cancellation/release and isolation from legacy raffles. Discord is mocked in this test, not contacted; a real staging guild test is still required. The test refuses non-CI database configuration. A clean migration run is required before deployment.


## Phase 3C — Solana ownership proof and deterministic draw foundation
Authenticated registered participants can request a five-minute server-generated Solana Ed25519 message challenge, bound to origin, exact terms, entry, campaign, user, address and unique nonce. The server verifies the exact UTF-8 message using Node crypto and stores a single immutable proof; duplicate addresses in a campaign are rejected. Challenges and proofs are not transactions, grants or wallet-connect permissions. Project/community/role/linked Discord checks and campaign time are enforced again. Solana proof is an experimental identity feature only; no verified mint-chain binding exists yet. Do not use it for EVM or any real awards. EVM and contract-wallet support require audited libraries and chain policy. Guild membership can change after registration and must be accounted for in the final eligibility snapshot. No private key or seed phrase is requested.

The pure draw-policy module canonicalizes a candidate snapshot and deterministically ranks entries using a supplied 32-byte seed. GTD is selected first, FCFS from remaining participants, with shortages reported. This is not an independently verified draw yet: an external future beacon, publicly committed snapshot and round, chain-specific proof eligibility, project-wide duplicate award controls, and atomic settlement are still required. There is no live draw endpoint or winner creation in this slice. Never choose a seed manually or substitute a server-chosen seed for the planned beacon.

The campaign detail UI supports injected Solana wallets (including Phantom) with message signing only. The integration fixture uses real generated Ed25519 signatures and checks invalid signatures, replay/idempotency, cross-account challenge reuse, duplicate wallet rejection and proof immutability. Real browser wallet and Discord tests remain outstanding.


## Phase 3D — immutable draw snapshot and public receipt preview
Pinned drand Quicknet chain parameters are sourced from https://docs.drand.love/blog/2023/10/16/quicknet-is-live/. A fixed future round is derived from the immutable campaign close (first round at or after close + 30 minutes). A feature-gated server worker freezes only after close and at least five minutes before the chosen round. Missed deadlines fail closed; there is no alternate-round or manual-seed API. The worker uses a serializable project transaction, checks partner acceptance and current active account/linked identity/project roles, revalidates Solana proof against the original exact message, and creates an immutable snapshot. It checks Discord membership at original registration, not at snapshot time. If candidate capacity is exceeded or proof consistency fails, the snapshot is not published. Zero candidates are valid for the preview.

Public receipt: GET /api/collabs/proofs/:campaignId, page /collabs/proofs/:campaignId. Candidate IDs are random entry UUIDs and wallet commitments are salted with private challenge nonces; no public wallet addresses, signatures, Raven user IDs, or Discord IDs are returned. The snapshot hash commits to the canonical candidate list; the receipt hash additionally binds campaign, terms, close, freeze time, quantities, count and exact beacon plan. These are pseudonymous data, not guaranteed anonymity; before production disclose public receipt behavior at entry and review privacy/retention. External timestamp or transparency anchoring is NOT implemented. This preview alone cannot establish that the platform published the snapshot before the beacon. BLS signature verification and beacon retrieval are also NOT implemented; do not trust an API randomness value without cryptographic verification. The local package registry is unavailable in the current development environment, so no unverified dependency or hand-written BLS code was introduced. No actual awards or final eligibility are authorized. EVM and verified mint-chain binding, project-wide award limits, independent anchoring, automatic settlement, and real staging tests remain release blockers.

The snapshot worker is off by default and additionally requires COLLAB_SNAPSHOT_ENABLED=true alongside COLLAB_PLANNING_ENABLED=true. Existing production raffle behavior is unchanged. New policy tests cover the fixed round, window, privacy projection and commitment integrity.

The public receipt page performs local SHA-256 consistency checks and provides JSON export and entry-ID inclusion lookup; it does not verify external anchoring or beacon signatures. The disposable integration test covers premature freeze rejection, a backdated fixture, idempotent snapshots, exclusion of unsigned entries, public privacy projection, database immutability and cancellation without distribution.


## Phase 3E — EVM EOA proofs and manually reviewed mint targets
Pinned ethers 6.16.0 is used for EIP-191 personal message signature recovery (not a custom secp256k1 or Keccak implementation). An admin, distinct from the verified founder, manually reviews and locks one mint target per project: EVM chain ID and contract address, or Solana mainnet and collection identifier. This is manual evidence review, NOT on-chain proof of contract control, mint eligibility or deployed contract validity. A target cannot be amended in this preview; a future audited recovery process is required. No chain RPC, transactions, funds or private keys are used. EVM smart-contract wallets (ERC-1271), account abstraction, and non-injected mobile wallets are not supported yet.

New proposals snapshot the target into their exact terms hash; partner acceptance, campaign proof and snapshot verification all bind those terms. The server chooses the permitted address family from the accepted agreement, not client input. Unbound campaigns remain Solana-only identity previews, never real mint campaigns. Old commitments remain valid. Bound EVM addresses are canonicalized to lowercase, so casing cannot bypass duplicate detection. Signature proof does not assert that the wallet is on the intended network or that the contract grants mint rights. All awards are still disabled. Dependency installation and lockfile regeneration must be verified in CI/review because the local npm registry was unreachable; the existing CI uses npm install, not npm ci.

The admin founder page includes the independent mint-target review form, and founder/partner/campaign pages disclose the locked target or unbound-preview status. EVM injected-wallet UI checks the selected chain before and after personal_sign, but the backend independently verifies the signature and agreement's chain binding; client network checks are only UX. The disposable integration fixture covers mint target locking, CM rejection, cross-family rejection, real EVM signatures and duplicate address normalization. Real browser testing, npm lockfile regeneration and CI verification are pending.


## Phase 3F — independently witnessed, signature-verified draw evidence (preview only)
Official drand-client 1.4.2 is pinned. The code validates the Quicknet chain parameters and exact round and derives randomness from the verified signature. It never falls back to an alternate seed. A separately operated witness is required: its HTTPS endpoint must return a signed record {campaignId,receiptHash,beaconRound,witnessedAt,signature}; signature is Ed25519 over UTF-8 JSON.stringify(["raven-independent-witness-v1",campaignId,receiptHash,beaconRound,witnessedAt]). The key is a pinned raw 32-byte public key hex. The witness must independently monitor public receipts and refuse to sign after the freeze deadline or sign multiple commitments for a campaign. The timestamp is trusted only relative to that independent operator; this is not a decentralized timestamp guarantee. No witness service or public key has been provisioned. Flags are off by default; the worker verifies only the fixed scheduled round after it is due and stores immutable pseudonymous results. No award is created. Production cancellation rules, project-wide duplicate elimination and final mint enforcement remain required. CI uploads its resolved lockfile for review; installation is not confirmed locally. No external service has been contacted or configured by this change.


## Phase 4 — internal settlement and canonical allowlist
A separately gated worker verifies the stored witness record and fetches the exact verified beacon again. Bound campaigns settle under the project lock in close-time/ID order; prior awards exclude the same Raven user, Discord identity or wallet across the entire project. Ranking preserves the original snapshot hash; published excluded entry IDs explain the resulting ranking, though outside observers cannot fully verify the private cross-account identity relation. Database uniqueness and append-only guards protect awards. Both tiers, unused returns, system ledger entries and terminal status commit together. No manual award endpoint exists. Founder-only allowlist export is a canonical, hashed *current* list, not a Merkle root enforced by a mint contract or a final sealed list. No wallet receives on-chain rights or automatic transactions. Settlement flag is off by default. Bound campaigns cannot be cancelled after close, to limit selective aborts; an earlier failed campaign blocks subsequent settlement until an independently reviewed recovery protocol is implemented. No production enablement until witness independence, complete live integration testing, eligibility policy review and mint-provider enforcement are established.


## Phase 5 — direct collaboration marketplace and insider history
A verified founder with a reviewed mint target publishes one open, immutable per-community offer. A verified community representative applies directly, using the exact founder-authorized terms. The application creates one proposal per offer/community, with the founder as the preauthorizing proposer. Partner acceptance is still a separate explicit step, and the founder still reserves actual budget. A public offer is not a guaranteed reservation; current budget fit is indicative and approval rechecks it transactionally. Closing stops new applications, not existing proposals. No CM is needed. Search and budget-fit matching are deterministic, not AI quality scoring. No automated external outreach or scraping.

An append-only project insider record is populated by membership writes. Former CMs cannot evade entry or partner restrictions by leaving a role. New team membership grants are blocked while an active protected campaign is reserved to reduce discretionary exclusions. The migration backfills current roles, not every historical removed role from preexisting staging data; do not use pre-migration campaigns for real distribution. This does not detect alternate accounts or undisclosed personal relationships. Integration fixtures cover direct applications, role restrictions, repeated requests, explicit acceptance and removed-CM rejection.


## Marketplace, analytics and independent witness UI
Founder workspace displays database-derived agreement state totals, current budgets, offer publishing/closing and founder-only JSON export. Marketplace page /collabs/marketplace uses the actual authenticated API with search, chain and current budget-fit filtering. Partner inbox remains the exact-terms acceptance step. Campaign and receipt pages distinguish internal awards from actual mint rights. All pages remain previews, no fake metrics.

Independent operator reference: scripts/collab-witness.mjs. Run on a separately controlled host behind HTTPS using an independent Ed25519 private key, reliable UTC clock, persistent backed-up record directory and public API access. Generate the key on that host, never in the Raven application, and publish/pin the public key through an independently authenticated channel. The script polls the public pending-receipts endpoint, verifies canonical snapshot/receipt hash and fixed round, signs at local observation time before the deadline, and writes once per campaign with exclusive file creation. It serves GET /receipt?campaignId=...&receiptHash=... . Configure Raven COLLAB_WITNESS_URL to that independently operated HTTPS endpoint and COLLAB_WITNESS_PUBLIC_KEY to the authenticated raw key hex. No witness infrastructure is deployed by this commit. This is a trusted external witness, not permissionless anchoring; real operator independence, secure deployment and load/clock/failure testing are essential.

All flags stay false by default. The CI build emits a resolved dependency lockfile artifact for review and logs the lockfile diff. No real mint provider, AI outreach account or production secrets have been configured.


## Final internal allowlist seal and EVM mint manifest
A founder may seal only a nonempty settled award list with no open marketplace offers, no proposed or reserved agreements, no reserved balances, and exact distributed-to-award reconciliation. The project transaction locks the seal against subsequent proposals/offers/awards. Founder export returns a current list until sealed, then the immutable manifest with optional EVM root and per-wallet sorted-pair proofs. Winners can request their own proof through authenticated GET /api/collabs/awards/:projectId/proof. EVM leaves use OpenZeppelin-compatible sorted-pair proof processing, double hashing of abi.encode(chainId,mintContract,wallet,tier), tier 1=GTD and 2=FCFS; odd nodes are promoted. This is a custom leaf schema, not compatible with arbitrary mint contracts. The proof is not itself a mint authorization. Integrators must implement or explicitly adapt their contract, set the root once by independently verified authority, enforce per-wallet mint limits/tier and price, and verify the deployed contract/chain/root against the sealed manifest. Solana export remains canonical SHA-256 JSON only pending a supported provider. No contracts, funds, or transactions are deployed by this repository change.
