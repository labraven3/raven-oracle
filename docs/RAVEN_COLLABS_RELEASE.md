# Raven Collabs release runbook

## Status
Development implementation only. Keep every COLLAB_*_ENABLED flag false in production until the release gates below are signed off. Internal awards and Merkle proofs do not themselves grant mint rights. The witness is a trusted, separately operated observer, not a permissionless timestamping network. The automatic approval system is deterministic, not an LLM. No social outreach is enabled.

## Isolated staging
1. Create an isolated staging app, PostgreSQL database and OAuth/bot credentials. Never use production records for integration fixtures. Back up the database and verify restore before applying migrations.
2. On this feature branch run npm ci, npm run build, npm run typecheck, and CI. Apply npx prisma migrate deploy to staging only.
3. Set COLLAB_PLANNING_ENABLED=true and exercise founder/admin/CM/partner permissions with separate accounts and a real Discord test guild. Review historical insider coverage before accepting live allocations.
4. Enable COLLAB_SNAPSHOT_ENABLED=true. Use test projects only. Observe a full 72-hour campaign, freeze timing, candidate commitment and public receipt. Check server clock synchronization, outage and retry behavior.

## Independent witness
A separate operator controls the host, clock, signing key, and records. Generate the Ed25519 key on that host (openssl genpkey -algorithm Ed25519 -out witness.pem), restrict file access, and keep a durable protected backup of the append-only record directory. Run scripts/collab-witness.mjs with RAVEN_PUBLIC_API set to the staging API base including /api, WITNESS_PRIVATE_KEY_FILE pointing to the key, and WITNESS_DATA_DIR set to a persistent private directory. The listener binds localhost; expose /receipt via a TLS reverse proxy. Authenticate the public key out of band and pin it in Raven as COLLAB_WITNESS_PUBLIC_KEY. Set COLLAB_WITNESS_URL to the independently operated HTTPS receipt endpoint. Do not generate or store the private key on Raven's app host. Review clock, polling capacity, TLS, key rotation, and recovery independently.

## Settlement and automation
5. Enable COLLAB_EVIDENCE_ENABLED=true only after observing signed pre-beacon receipts. Verify real Quicknet signatures, exact round, replay rejection and invalid evidence rejection.
6. Enable COLLAB_SETTLEMENT_ENABLED=true in staging; exercise multiple campaigns, duplicate exclusion, concurrent reservation, released shortages, ledger reconciliation and immutable final allowlist. Simulated historical CI fixtures do not replace this full live integration test.
7. Enable COLLAB_AUTO_APPROVAL_ENABLED=true only after testing accepted-time ordering, cap, budget limits, closed offers and revocations. The founder explicitly chooses a cap; 0 means manual approval.
8. Close offers, resolve every proposal/campaign and seal a test allowlist. Exercise export authorization, proof download, and replay/tampering rejection.

## Mint integration
For EVM, the sealed root uses sorted-pair Keccak-256 proofs and leaves keccak256(keccak256(abi.encode(uint256 chainId,address mintContract,address wallet,uint8 tier))), 1=GTD, 2=FCFS. The compatible reviewed mint contract must verify this exact encoding with its own chain ID, address, caller, tier and the pinned root; enforce supply, price and per-wallet limits separately. Never claim on-chain enforcement until a testnet contract/provider integration has been independently verified. Solana currently has a sealed canonical JSON manifest only; an actual mint-provider integration remains required.

## Production release gates (not satisfied merely by CI)
- Independent witness deployment, key authentication, and real full-duration staging draw.
- Security and privacy review, access-control and load testing, browser/mobile visual QA and real Discord/EVM/Solana wallet testing.
- Review eligibility and identity policy; collusion and multiple independently verified identities cannot be guaranteed absent.
- Review and stage the deterministic missing-snapshot expiry worker (COLLAB_RECOVERY_ENABLED defaults false). Only a bound reservation with no snapshot, evidence, settlement or awards may expire after its immutable freeze deadline. Snapshot-present witness/beacon failures deliberately remain blocked; never hand-edit records or substitute a later beacon. Establish a separately reviewed incident procedure for these remaining cases before live distribution.
- Compatible mint provider/contract enforcement, documented operator procedures, backup/restore and incident response.
- CI green on exact release commit, explicit release approval, and rollback plan. Turn off worker flags first if an incident occurs; preserve all immutable records and never rewrite a draw or an allowlist. Do not roll back migrations destructively.


## Reference EVM mint gate and read-only root observation
`contracts/raven-mint/src/RavenMintGate.sol` is an abstract admission gate, not an ERC-721 collection. The integrating NFT contract must use it directly at its final deployed address and call _consumeRavenAllocation on every protected mint path before external interactions. The immutable authority pins a nonzero root exactly once before the GTD window. GTD and FCFS windows are separate, tier and caller are bound to the chain and deployed address, and each wallet can consume one allocation. This does NOT enforce NFT supply, price, mint quantity, owner/public/reserve mint pathways or upgrade safety. Use an audited integration; do not deploy this reference as a collection. Deploy the final contract on a testnet first, review its address, build a manifest bound to that address and pin its root once. Never send a transaction using Raven's backend. A separate Foundry CI job tests the reference contract with no real funds or network.

Optional read-only observation: set COLLAB_MINT_OBSERVATION_ENABLED=true in staging with COLLAB_MINT_RPC_CHAIN and COLLAB_MINT_RPC_URL for a trusted HTTPS RPC. The founder-only endpoint reads the sealed target, checks RPC chain ID and nonempty bytecode, compares ravenRoot() at a finalized block and rechecks the block hash. It never requests wallet keys, sends transactions or changes the manifest. A matching getter is evidence of the observed value, NOT evidence that a deployed contract actually enforces proofs; a malicious contract or RPC can misrepresent state. No claim of on-chain enforcement is made. Solana remains JSON-only. Testnet deployment, independent code review, final mint-path audit and provider selection are still mandatory.


## Raven Intelligence
The authenticated /collabs/intelligence preview provides deterministic matching against the first 100 name-matched verified communities, with own-project history and current budget fit, not an AI community quality score. It excludes active/previous project insiders, disconnected or revoked representatives, and communities with unresolved proposals. No recommendation reserves spots. Founder-only draft generation supports a local template or an explicitly requested, optional OpenAI Responses API text draft. Only public project/community names and proposed quantities are sent, with store:false; no wallet, private user IDs, social credentials, agreement history or external outreach. Configure COLLAB_AI_DRAFT_ENABLED=true, COLLAB_AI_API_KEY, COLLAB_AI_MODEL and COLLAB_AI_DAILY_LIMIT (default 20, max 100) only after privacy/cost review and separate test. The global PostgreSQL UTC-day cap counts attempted provider calls across replicas, including failures; no paid calls occur while disabled. User must review and copy drafts manually. Real provider testing is pending; no API key is committed.


## Operations readiness and navigation
Full active administrators can inspect /admin/collab-readiness even when planning is disabled. The endpoint returns boolean feature/configuration indicators, counts, and up to ten campaign samples per queue. No keys, tokens, URLs or participant identities are returned. Configuration presence is not connectivity, service independence, live worker health or production readiness. Queues are approximate, may overlap, and have a five-minute grace for evidence/settlement. No write, retry or override endpoint exists. The API env example contains default-off flags only. The shared Collabs navigation makes marketplace, intelligence, workspace, inbox and campaign pages accessible on narrow screens without changing legacy raffle routes. Actual browser/mobile visual QA remains required.

CI now also exercises an explicitly mocked AI draft request, checks its restricted public-name/quantity payload and store:false, verifies the daily database cap prevents a second provider call, and confirms local template generation is unaffected by the AI quota. This is not live OpenAI API validation.


## Browser release check
The collab-browser CI job uses a new disposable PostgreSQL database, real Express and Next servers, and separate fixture identities with real scoped JWTs. Chromium exercises founder offer publishing, community discovery/template drafting, mobile partner application and exact acceptance, CM reservation denial, founder reservation, public receipt, mobile theme and the legacy home API. Screenshots contain only fabricated test project data and are uploaded as CI artifacts. Browser external requests are blocked. This does not test real Discord OAuth, real wallet extensions, live beacon/witness availability or a mint transaction. Browser fixture creation requires the CI-only environment marker, localhost CI database and explicit output file. Do not run it on staging with real accounts.


## Disposable local preview (no production data)
Use a **fresh checkout** of the development branch on a machine with Node 24+, Docker and npm. Run `bash scripts/collab-local-preview.sh --disposable-local`. The launcher refuses existing environment files or occupied local ports, clears inherited provider credentials and flags, creates a fresh loopback-only PostgreSQL container on 55432, applies migrations to that isolated database, builds and starts API/web on loopback. Planning is enabled; snapshot, evidence, recovery, settlement, automatic approvals, mint observation and AI are disabled. Visit http://127.0.0.1:3000/collabs. It starts with an empty database and no real authentication credentials. Ctrl-C stops the preview and removes its disposable database; never use this launcher to host real data. It is not a deployment script and does not configure real OAuth, witness or mint infrastructure. API_BIND_HOST is optional; existing deployment behavior remains unchanged when omitted.

## Participant history
The authenticated /collabs/my-registrations page shows the latest 100 of the caller's own registrations, including past campaign outcomes, their locked wallet, pseudonymous receipt reference and sealed proof access. It never returns other participants' private identity or wallet records. Revoked/deleted projects remain visible as historical records, but protected campaign and proof availability follow current access rules. The integration fixture verifies the awarded and non-awarded states and privacy projection.


## Dedicated persistent staging stack
The repository contains deploy/staging/compose.yml and a guarded launcher. On a separate staging host with Docker Compose, Node 24, curl and OpenSSL, run:
```bash
bash deploy/staging/staging.sh init https://YOUR-STAGING-HOST
bash deploy/staging/staging.sh up
bash deploy/staging/staging.sh status
bash deploy/staging/staging.sh admin YOUR-STAGING-ADMIN-EMAIL
```
Use a fresh checkout and a distinct HTTPS hostname. The generated .env.staging file is ignored by Git and excluded from Docker build context. The launcher uses a dedicated Compose project, DB name and volume, with no published DB/API port and a loopback-only web port 3300. Configure a private/restricted TLS reverse proxy on the staging host, forwarding to 127.0.0.1:3300; no production DNS or proxy changes are automated. Set separate staging Discord credentials and the exact staging callback in the private configuration, then rerun up. Do not reuse production secrets. Stage startup checks database and origin, and staging CORS allows only the configured origin. Legacy automatic raffle draws and paid AI drafts are disabled. Mint target review is restricted to Ethereum Sepolia and Base Sepolia in this stack; Solana mainnet settlement is not a staging option. Noindex is not access control.
The administrator bootstrap creates the first staging-only admin with a randomly generated password, refuses existing admins/emails, and prints the password once. Run privately, not in a recorded CI log. Do not share it. Use existing user OAuth login for separate founder/community test identities. Use `bash deploy/staging/staging.sh backup /private/path/staging.dump` for a private custom-format database backup; it refuses existing files. The CI staging-stack job exercises migration, proxied API, noindex, auth refusal, backup and a restore into a new disposable CI database. No destructive restore command is provided for the actual staging database. `stop` retains data. Independently review capacity, backups, TLS and isolation before exposing the host.
The witness service template in deploy/witness is for a **different operator and host**. Install the script and service there, create the dedicated user, private key and data directory, restrict access, enable time sync, set the independent HTTPS reverse proxy, and authenticate its public key out of band. The staging Compose stack intentionally does not include the witness. Neither stack has been deployed by this change.


### Read-only staging provider preflight
Run `bash deploy/staging/staging.sh preflight` after separately configuring staging-only credentials. It checks Discord bot authentication, a recent witness poll with the pinned public key, and the configured EVM testnet RPC's chain ID and finalized block. Missing providers report NOT_CONFIGURED, failed checks exit nonzero. No OAuth session, guild membership, signed receipt, independence, mint contract or production readiness is proven. The independent witness exposes a minimal /health route with public key and last successful queue poll time; its operator must explicitly proxy both /receipt and /health over HTTPS. A distinct URL alone does not establish operator independence. The CI checks use mocked provider responses, exercise actual admin bootstrap/login/readiness, and never make paid or live provider calls.


## Release validation additions
The staging web startup now uses the same workspace start command as successful browser CI, adds container startup grace, and emits CI container diagnostics on failure. The earlier failure reported unhealthy but did not preserve web logs; the exact root cause remains unconfirmed until the corrected run passes. The Caddy example is a reverse-proxy template only, requiring an actual staging DNS record, TLS and access restrictions; do not copy it onto the production server. New mint-manifest-chain CI uses an isolated Anvil node, compiles the reference gate, deploys the harness, constructs the actual Raven Merkle manifest, compares Solidity and TypeScript leaf hashes, submits local claim transactions and tests invalid wallet, wrong window and duplicate rejection. This tests actual EVM execution but not public testnet deployment, complete NFT collection code or real mint enforcement.
