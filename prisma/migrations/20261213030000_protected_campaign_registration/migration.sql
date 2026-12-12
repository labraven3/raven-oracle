-- Separate protected campaigns from legacy raffle mutation paths.
ALTER TABLE "CollabAgreement" ADD COLUMN "campaignPolicy" TEXT;
CREATE TYPE "ProtectedCollabStatus" AS ENUM ('OPEN','CANCELLED');
CREATE TABLE "ProtectedCollabCampaign" (
  "id" UUID PRIMARY KEY,
  "agreementId" UUID NOT NULL UNIQUE REFERENCES "CollabAgreement"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "termsHash" TEXT NOT NULL CHECK ("termsHash" ~ '^[0-9a-f]{64}$'),
  "policyVersion" TEXT NOT NULL CHECK ("policyVersion" = 'raven-protected-v1'),
  "opensAt" TIMESTAMP(3) NOT NULL,
  "closesAt" TIMESTAMP(3) NOT NULL,
  "status" "ProtectedCollabStatus" NOT NULL DEFAULT 'OPEN',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("closesAt" = "opensAt" + INTERVAL '72 hours')
);
CREATE INDEX "ProtectedCollabCampaign_status_closesAt_idx" ON "ProtectedCollabCampaign"("status","closesAt");
CREATE TABLE "ProtectedCollabEntry" (
  "id" UUID PRIMARY KEY,
  "campaignId" UUID NOT NULL REFERENCES "ProtectedCollabCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "discordAccountId" TEXT NOT NULL,
  "guildJoinedAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("guildJoinedAt" <= "verifiedAt"),
  UNIQUE ("campaignId","userId"),
  UNIQUE ("campaignId","discordAccountId")
);
CREATE OR REPLACE FUNCTION raven_collab_immutable_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."projectId", NEW."proposedById", NEW."requestId", NEW."communityId", NEW."communityName", NEW."communityUrl", NEW."gtd", NEW."fcfs", NEW."campaignPolicy")
     IS DISTINCT FROM ROW(OLD."projectId", OLD."proposedById", OLD."requestId", OLD."communityId", OLD."communityName", OLD."communityUrl", OLD."gtd", OLD."fcfs", OLD."campaignPolicy")
  THEN RAISE EXCEPTION 'Collaboration terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
CREATE FUNCTION raven_protected_campaign_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Protected campaigns cannot be deleted'; END IF;
  IF ROW(NEW."id",NEW."agreementId",NEW."termsHash",NEW."policyVersion",NEW."opensAt",NEW."closesAt",NEW."createdAt")
     IS DISTINCT FROM ROW(OLD."id",OLD."agreementId",OLD."termsHash",OLD."policyVersion",OLD."opensAt",OLD."closesAt",OLD."createdAt")
  THEN RAISE EXCEPTION 'Protected campaign terms are immutable'; END IF;
  IF OLD."status" = 'CANCELLED' AND NEW."status" <> OLD."status" THEN RAISE EXCEPTION 'Cannot reopen cancelled campaign'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_protected_campaign_locked BEFORE UPDATE OR DELETE ON "ProtectedCollabCampaign"
FOR EACH ROW EXECUTE FUNCTION raven_protected_campaign_guard();
CREATE TRIGGER raven_protected_entry_append_only BEFORE UPDATE OR DELETE ON "ProtectedCollabEntry"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
