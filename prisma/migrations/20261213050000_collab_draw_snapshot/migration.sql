-- Immutable, pseudonymous draw preview. No awards are issued.
CREATE TABLE "ProtectedDrawSnapshot" (
  "campaignId" UUID PRIMARY KEY REFERENCES "ProtectedCollabCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "algorithmVersion" TEXT NOT NULL CHECK ("algorithmVersion" = 'raven-draw-preview-v1'),
  "snapshotHash" TEXT NOT NULL CHECK ("snapshotHash" ~ '^[0-9a-f]{64}$'),
  "receiptHash" TEXT NOT NULL CHECK ("receiptHash" ~ '^[0-9a-f]{64}$'),
  "candidateCount" INTEGER NOT NULL CHECK ("candidateCount" BETWEEN 0 AND 10000),
  "candidates" JSONB NOT NULL CHECK (jsonb_typeof("candidates") = 'array' AND jsonb_array_length("candidates") = "candidateCount"),
  "gtd" INTEGER NOT NULL CHECK ("gtd" >= 0),
  "fcfs" INTEGER NOT NULL CHECK ("fcfs" >= 0),
  "beaconChainHash" TEXT NOT NULL CHECK ("beaconChainHash" = '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971'),
  "beaconRound" INTEGER NOT NULL CHECK ("beaconRound" > 0),
  "beaconAt" TIMESTAMP(3) NOT NULL,
  "frozenAt" TIMESTAMP(3) NOT NULL,
  CHECK ("frozenAt" <= "beaconAt" - INTERVAL '5 minutes')
);
CREATE TRIGGER raven_protected_draw_snapshot_locked BEFORE UPDATE OR DELETE ON "ProtectedDrawSnapshot"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
