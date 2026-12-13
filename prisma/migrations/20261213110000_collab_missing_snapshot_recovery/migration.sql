-- Deterministic no-snapshot expiry; never a manual draw override.
CREATE TABLE "ProtectedCampaignRecovery" (
  "campaignId" UUID PRIMARY KEY REFERENCES "ProtectedCollabCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "reason" TEXT NOT NULL CHECK ("reason" = 'SNAPSHOT_DEADLINE_MISSED'),
  "freezeBy" TIMESTAMP(3) NOT NULL,
  "beaconRound" INTEGER NOT NULL CHECK ("beaconRound" > 0),
  "releasedGtd" INTEGER NOT NULL CHECK ("releasedGtd" >= 0),
  "releasedFcfs" INTEGER NOT NULL CHECK ("releasedFcfs" >= 0),
  "recoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("recoveredAt" > "freezeBy")
);
CREATE TRIGGER raven_collab_recovery_locked BEFORE UPDATE OR DELETE ON "ProtectedCampaignRecovery"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE FUNCTION raven_collab_recovery_no_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM "ProtectedDrawSnapshot" WHERE "campaignId"=NEW."campaignId")
    OR EXISTS(SELECT 1 FROM "ProtectedDrawEvidence" WHERE "campaignId"=NEW."campaignId")
    OR EXISTS(SELECT 1 FROM "ProtectedCollabSettlement" WHERE "campaignId"=NEW."campaignId")
  THEN RAISE EXCEPTION 'Existing draw records prohibit expiry'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_recovery_no_snapshot BEFORE INSERT ON "ProtectedCampaignRecovery"
FOR EACH ROW EXECUTE FUNCTION raven_collab_recovery_no_snapshot();
CREATE FUNCTION raven_collab_no_snapshot_after_recovery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM "ProtectedCampaignRecovery" WHERE "campaignId"=NEW."campaignId")
  THEN RAISE EXCEPTION 'Recovered campaign cannot receive a snapshot'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_no_snapshot_after_recovery BEFORE INSERT ON "ProtectedDrawSnapshot"
FOR EACH ROW EXECUTE FUNCTION raven_collab_no_snapshot_after_recovery();
