-- Verified draw evidence, not an award or mint grant.
CREATE TABLE "ProtectedDrawEvidence" (
  "campaignId" UUID PRIMARY KEY REFERENCES "ProtectedCollabCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "receiptHash" TEXT NOT NULL CHECK ("receiptHash" ~ '^[0-9a-f]{64}$'),
  "beaconRound" INTEGER NOT NULL CHECK ("beaconRound" > 0),
  "beaconSignature" TEXT NOT NULL CHECK ("beaconSignature" ~ '^[0-9a-f]{96}$'),
  "randomness" TEXT NOT NULL CHECK ("randomness" ~ '^[0-9a-f]{64}$'),
  "witnessKey" TEXT NOT NULL CHECK ("witnessKey" ~ '^[0-9a-f]{64}$'),
  "witnessSignature" TEXT NOT NULL CHECK ("witnessSignature" ~ '^[0-9a-f]{128}$'),
  "witnessedAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "result" JSONB NOT NULL
);
CREATE TRIGGER raven_collab_draw_evidence_locked BEFORE UPDATE OR DELETE ON "ProtectedDrawEvidence"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
