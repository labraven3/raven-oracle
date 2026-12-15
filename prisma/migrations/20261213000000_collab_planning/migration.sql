-- Additive, isolated collaboration planning tables. No legacy data changes.
CREATE TYPE "CollabRole" AS ENUM ('FOUNDER','CM','AUDITOR');
CREATE TYPE "CollabTier" AS ENUM ('GTD','FCFS');
CREATE TYPE "CollabState" AS ENUM ('PROPOSED','RESERVED','CANCELLED');
CREATE TYPE "CollabLedgerAction" AS ENUM ('RESERVE','RELEASE');
CREATE TABLE "CollabWorkspace" (
  "projectId" UUID PRIMARY KEY REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "CollabMembership" (
  "projectId" UUID NOT NULL REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "role" "CollabRole" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("projectId","userId")
);
CREATE INDEX "CollabMembership_userId_idx" ON "CollabMembership"("userId");
-- One verified founder per project. Founder transfer is intentionally not exposed.
CREATE UNIQUE INDEX "CollabMembership_one_founder" ON "CollabMembership"("projectId") WHERE "role" = 'FOUNDER';
CREATE TABLE "CollabPool" (
  "projectId" UUID NOT NULL REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "tier" "CollabTier" NOT NULL,
  "total" INTEGER NOT NULL,
  "reserved" INTEGER NOT NULL DEFAULT 0,
  "distributed" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("projectId","tier"),
  CONSTRAINT "CollabPool_valid_balance" CHECK ("total" >= 0 AND "reserved" >= 0 AND "distributed" >= 0 AND "reserved"::bigint + "distributed" <= "total")
);
CREATE TABLE "CollabAgreement" (
  "id" UUID PRIMARY KEY,
  "projectId" UUID NOT NULL REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "proposedById" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestId" UUID NOT NULL,
  "communityName" TEXT NOT NULL,
  "communityUrl" TEXT NOT NULL,
  "gtd" INTEGER NOT NULL,
  "fcfs" INTEGER NOT NULL,
  "state" "CollabState" NOT NULL DEFAULT 'PROPOSED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CollabAgreement_valid_counts" CHECK ("gtd" >= 0 AND "fcfs" >= 0 AND "gtd"::bigint + "fcfs" > 0)
);
CREATE UNIQUE INDEX "CollabAgreement_projectId_requestId_key" ON "CollabAgreement"("projectId","requestId");
CREATE INDEX "CollabAgreement_projectId_state_idx" ON "CollabAgreement"("projectId","state");
CREATE TABLE "CollabLedgerEvent" (
  "id" UUID PRIMARY KEY,
  "agreementId" UUID NOT NULL REFERENCES "CollabAgreement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "tier" "CollabTier" NOT NULL,
  "action" "CollabLedgerAction" NOT NULL,
  "count" INTEGER NOT NULL CHECK ("count" > 0),
  "actorUserId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CollabLedgerEvent_agreementId_tier_action_key" ON "CollabLedgerEvent"("agreementId","tier","action");
-- Protect planning ledger events against accidental mutation through ordinary SQL.
CREATE FUNCTION raven_collab_ledger_no_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Collaboration ledger events are append-only';
END;
$$;
CREATE TRIGGER raven_collab_ledger_append_only BEFORE UPDATE OR DELETE ON "CollabLedgerEvent"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
