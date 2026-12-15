-- Verified communities and immutable partner acceptance. Existing planning rows
-- remain visible and cancellable but cannot gain verified status retroactively.
CREATE TABLE "CollabCommunity" (
  "id" UUID PRIMARY KEY,
  "name" TEXT NOT NULL,
  "officialUrl" TEXT NOT NULL,
  "discordGuildId" TEXT NOT NULL UNIQUE,
  "representativeId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "representativeDiscordId" TEXT NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3)
);
CREATE INDEX "CollabCommunity_representativeId_idx" ON "CollabCommunity"("representativeId");
ALTER TABLE "CollabAgreement" ADD COLUMN "communityId" UUID REFERENCES "CollabCommunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "CollabAgreement_communityId_state_idx" ON "CollabAgreement"("communityId","state");
CREATE TABLE "CollabAcceptance" (
  "agreementId" UUID PRIMARY KEY REFERENCES "CollabAgreement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "acceptedById" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "termsHash" TEXT NOT NULL CHECK ("termsHash" ~ '^[0-9a-f]{64}$'),
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER raven_collab_acceptance_append_only BEFORE UPDATE OR DELETE ON "CollabAcceptance"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE FUNCTION raven_collab_immutable_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."projectId", NEW."proposedById", NEW."requestId", NEW."communityId", NEW."communityName", NEW."communityUrl", NEW."gtd", NEW."fcfs")
     IS DISTINCT FROM ROW(OLD."projectId", OLD."proposedById", OLD."requestId", OLD."communityId", OLD."communityName", OLD."communityUrl", OLD."gtd", OLD."fcfs")
  THEN RAISE EXCEPTION 'Collaboration terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_terms_locked BEFORE UPDATE ON "CollabAgreement"
FOR EACH ROW EXECUTE FUNCTION raven_collab_immutable_terms();
