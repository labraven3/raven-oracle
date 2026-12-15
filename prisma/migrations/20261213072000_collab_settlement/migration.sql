ALTER TABLE "CollabLedgerEvent" ALTER COLUMN "actorUserId" DROP NOT NULL;
CREATE TABLE "ProtectedCollabSettlement" (
  "campaignId" UUID PRIMARY KEY REFERENCES "ProtectedCollabCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "receiptHash" TEXT NOT NULL CHECK ("receiptHash" ~ '^[0-9a-f]{64}$'),
  "evidenceHash" TEXT NOT NULL CHECK ("evidenceHash" ~ '^[0-9a-f]{64}$'),
  "algorithmVersion" TEXT NOT NULL CHECK ("algorithmVersion" = 'raven-settlement-v1'),
  "excludedEntryIds" JSONB NOT NULL CHECK (jsonb_typeof("excludedEntryIds") = 'array'),
  "gtdCount" INTEGER NOT NULL CHECK ("gtdCount" >= 0),
  "fcfsCount" INTEGER NOT NULL CHECK ("fcfsCount" >= 0),
  "releasedGtd" INTEGER NOT NULL CHECK ("releasedGtd" >= 0),
  "releasedFcfs" INTEGER NOT NULL CHECK ("releasedFcfs" >= 0),
  "settledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE "ProtectedCollabAward" (
  "entryId" UUID PRIMARY KEY,
  "campaignId" UUID NOT NULL REFERENCES "ProtectedCollabSettlement"("campaignId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "projectId" UUID NOT NULL REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" UUID NOT NULL,
  "discordAccountId" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "tier" "CollabTier" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("entryId","campaignId") REFERENCES "ProtectedCollabEntry"("id","campaignId") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("entryId","campaignId"),
  UNIQUE ("projectId","userId"),
  UNIQUE ("projectId","discordAccountId"),
  UNIQUE ("projectId","address")
);
CREATE TRIGGER raven_collab_settlement_locked BEFORE UPDATE OR DELETE ON "ProtectedCollabSettlement" FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE TRIGGER raven_collab_award_locked BEFORE UPDATE OR DELETE ON "ProtectedCollabAward" FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE FUNCTION raven_collab_award_match() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM "ProtectedCollabEntry" e JOIN "ProtectedWalletProof" w ON w."entryId"=e."id" JOIN "ProtectedCollabCampaign" c ON c."id"=e."campaignId" JOIN "CollabAgreement" a ON a."id"=c."agreementId"
    WHERE e."id"=NEW."entryId" AND e."campaignId"=NEW."campaignId" AND e."userId"=NEW."userId" AND e."discordAccountId"=NEW."discordAccountId" AND w."address"=NEW."address" AND a."projectId"=NEW."projectId" AND a."mintChain" IS NOT NULL)
  THEN RAISE EXCEPTION 'Award must match bound entry and wallet proof'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_award_match BEFORE INSERT ON "ProtectedCollabAward" FOR EACH ROW EXECUTE FUNCTION raven_collab_award_match();
CREATE FUNCTION raven_collab_settlement_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status"::text IN ('SETTLED','CANCELLED') AND NEW."status" <> OLD."status" THEN RAISE EXCEPTION 'Protected campaign is terminal'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_settlement_state_guard BEFORE UPDATE ON "ProtectedCollabCampaign" FOR EACH ROW EXECUTE FUNCTION raven_collab_settlement_state_guard();
