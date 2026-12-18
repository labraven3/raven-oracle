ALTER TABLE "CollabAgreement" ADD COLUMN "collectorTerms" JSONB;
ALTER TABLE "ProtectedDrawSnapshot" ADD COLUMN "collectorCommitment" JSONB;

CREATE FUNCTION raven_collector_agreement_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."collectorTerms" IS DISTINCT FROM OLD."collectorTerms" THEN
    RAISE EXCEPTION 'COLLECTOR_TERMS_IMMUTABLE';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collector_agreement_guard BEFORE UPDATE ON "CollabAgreement"
FOR EACH ROW EXECUTE FUNCTION raven_collector_agreement_guard();

-- The scheduled policy is created atomically with reservation, already locked.
-- Legacy policy rows retain their existing service semantics.
CREATE FUNCTION raven_scheduled_collector_policy_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE terms JSONB; opening TIMESTAMP(3);
BEGIN
  IF TG_OP <> 'INSERT' AND EXISTS(SELECT 1 FROM "ProtectedCollabCampaign" c JOIN "CollabAgreement" a ON a.id=c."agreementId"
    WHERE c.id=OLD."campaignId" AND a."collectorTerms" IS NOT NULL) THEN
    RAISE EXCEPTION 'SCHEDULED_COLLECTOR_POLICY_IMMUTABLE';
  END IF;
  SELECT a."collectorTerms",c."opensAt" INTO terms,opening
    FROM "ProtectedCollabCampaign" c JOIN "CollabAgreement" a ON a.id=c."agreementId"
    WHERE c.id=CASE WHEN TG_OP='DELETE' THEN OLD."campaignId" ELSE NEW."campaignId" END;
  IF terms IS NULL THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'SCHEDULED_COLLECTOR_POLICY_IMMUTABLE'; END IF;
  IF NEW."lockedAt" IS NULL OR NEW."lockedAt">=opening OR NEW."policyHash" IS DISTINCT FROM terms->>'policyHash'
    OR NEW."enabled" IS DISTINCT FROM TRUE OR NEW."allocationMode"::text IS DISTINCT FROM 'PROTECTED_COMMUNITY'
    OR NEW."policyVersion" IS DISTINCT FROM terms->'config'->>'policyVersion'
    OR NEW."policy" IS DISTINCT FROM terms->'config'->'policy'
    OR ((terms->>'opensAt')::timestamptz AT TIME ZONE 'UTC') IS DISTINCT FROM opening
  THEN RAISE EXCEPTION 'INVALID_SCHEDULED_COLLECTOR_POLICY'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_scheduled_collector_policy_guard BEFORE INSERT OR UPDATE OR DELETE ON "CollectorEligibilityPolicy"
FOR EACH ROW EXECUTE FUNCTION raven_scheduled_collector_policy_guard();

-- Scheduled writes touch the immutable campaign row (without changing its
-- terms). A serializable freeze that started before a concurrent write must
-- retry rather than silently read an older registration/assessment snapshot.
CREATE FUNCTION raven_collector_frozen_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scheduled BOOLEAN;
BEGIN
  SELECT a."collectorTerms" IS NOT NULL INTO scheduled FROM "ProtectedCollabCampaign" c
    JOIN "CollabAgreement" a ON a.id=c."agreementId" WHERE c.id=NEW."campaignId";
  IF scheduled THEN
    UPDATE "ProtectedCollabCampaign" SET status=status WHERE id=NEW."campaignId";
    IF EXISTS(SELECT 1 FROM "ProtectedDrawSnapshot" s WHERE s."campaignId"=NEW."campaignId") THEN
      RAISE EXCEPTION 'COLLECTOR_SNAPSHOT_FROZEN';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collector_assessment_frozen BEFORE INSERT ON "CollectorAssessment"
FOR EACH ROW EXECUTE FUNCTION raven_collector_frozen_guard();
CREATE TRIGGER raven_collector_appeal_frozen BEFORE INSERT OR UPDATE ON "CollectorAppeal"
FOR EACH ROW EXECUTE FUNCTION raven_collector_frozen_guard();
CREATE TRIGGER raven_collector_entry_frozen BEFORE INSERT ON "ProtectedCollabEntry"
FOR EACH ROW EXECUTE FUNCTION raven_collector_frozen_guard();
CREATE TRIGGER raven_collector_proof_frozen BEFORE INSERT ON "ProtectedWalletProof"
FOR EACH ROW EXECUTE FUNCTION raven_collector_frozen_guard();

CREATE FUNCTION raven_collector_snapshot_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE terms JSONB;
BEGIN
  SELECT a."collectorTerms" INTO terms FROM "ProtectedCollabCampaign" c JOIN "CollabAgreement" a ON a.id=c."agreementId"
    WHERE c.id=NEW."campaignId";
  IF terms IS NOT NULL AND (NEW."collectorCommitment" IS NULL OR
      NEW."collectorCommitment"->>'policyHash' IS DISTINCT FROM terms->>'policyHash' OR
      NEW."collectorCommitment"->>'mode' IS DISTINCT FROM 'ADVISORY' OR
      NEW."collectorCommitment"->'enforcementActive' IS DISTINCT FROM 'false'::jsonb)
    THEN RAISE EXCEPTION 'INVALID_COLLECTOR_SNAPSHOT'; END IF;
  IF terms IS NULL AND NEW."collectorCommitment" IS NOT NULL THEN RAISE EXCEPTION 'UNEXPECTED_COLLECTOR_SNAPSHOT'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collector_snapshot_insert_guard BEFORE INSERT ON "ProtectedDrawSnapshot"
FOR EACH ROW EXECUTE FUNCTION raven_collector_snapshot_insert_guard();
