-- Advisory collector assessments cannot change the existing draw/award tables.
CREATE TYPE "CollectorDecisionStatus" AS ENUM ('ELIGIBLE', 'PENDING_REVIEW', 'INELIGIBLE');
CREATE TABLE "CollectorAssessment" (
  "id" UUID NOT NULL,
  "entryId" UUID NOT NULL,
  "campaignId" UUID NOT NULL,
  "policyVersion" TEXT NOT NULL,
  "policyHash" TEXT NOT NULL,
  "status" "CollectorDecisionStatus" NOT NULL,
  "reasons" JSONB NOT NULL,
  "evidence" JSONB NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CollectorAssessment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CollectorAssessment_valid_window" CHECK ("expiresAt" > "observedAt"),
  CONSTRAINT "CollectorAssessment_entryId_campaignId_fkey" FOREIGN KEY ("entryId","campaignId") REFERENCES "ProtectedCollabEntry"("id","campaignId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "CollectorAssessment_entryId_observedAt_idx" ON "CollectorAssessment"("entryId","observedAt");
CREATE TABLE "CollectorAppeal" (
  "entryId" UUID NOT NULL,
  "campaignId" UUID NOT NULL,
  "initialAssessmentId" UUID NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolutionAssessmentId" UUID,
  "reviewedById" UUID,
  "reviewReason" TEXT,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "CollectorAppeal_pkey" PRIMARY KEY ("entryId"),
  CONSTRAINT "CollectorAppeal_resolution_complete" CHECK (
    ("resolvedAt" IS NULL AND "resolutionAssessmentId" IS NULL AND "reviewedById" IS NULL AND "reviewReason" IS NULL)
    OR ("resolvedAt" IS NOT NULL AND "resolutionAssessmentId" IS NOT NULL AND "reviewedById" IS NOT NULL AND "reviewReason" IS NOT NULL)
  ),
  CONSTRAINT "CollectorAppeal_entryId_campaignId_fkey" FOREIGN KEY ("entryId","campaignId") REFERENCES "ProtectedCollabEntry"("id","campaignId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollectorAppeal_initialAssessmentId_fkey" FOREIGN KEY ("initialAssessmentId") REFERENCES "CollectorAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollectorAppeal_resolutionAssessmentId_fkey" FOREIGN KEY ("resolutionAssessmentId") REFERENCES "CollectorAssessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CollectorAppeal_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CollectorAppeal_entryId_campaignId_key" ON "CollectorAppeal"("entryId","campaignId");
CREATE UNIQUE INDEX "CollectorAppeal_initialAssessmentId_key" ON "CollectorAppeal"("initialAssessmentId");
CREATE UNIQUE INDEX "CollectorAppeal_resolutionAssessmentId_key" ON "CollectorAppeal"("resolutionAssessmentId");
CREATE INDEX "CollectorAppeal_campaignId_resolvedAt_createdAt_idx" ON "CollectorAppeal"("campaignId","resolvedAt","createdAt");
CREATE FUNCTION "collector_assessment_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'COLLECTOR_ASSESSMENT_IMMUTABLE';
END;
$$;
CREATE TRIGGER "CollectorAssessment_immutable" BEFORE UPDATE OR DELETE ON "CollectorAssessment"
FOR EACH ROW EXECUTE FUNCTION "collector_assessment_immutable"();
CREATE FUNCTION "collector_appeal_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'COLLECTOR_APPEAL_IMMUTABLE'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."resolvedAt" IS NOT NULL OR NEW."resolvedAt" IS NULL OR
       ROW(OLD."entryId",OLD."campaignId",OLD."initialAssessmentId",OLD."reason",OLD."createdAt")
       IS DISTINCT FROM ROW(NEW."entryId",NEW."campaignId",NEW."initialAssessmentId",NEW."reason",NEW."createdAt")
    THEN RAISE EXCEPTION 'COLLECTOR_APPEAL_IMMUTABLE'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "CollectorAssessment" a WHERE a."id"=NEW."initialAssessmentId" AND a."entryId"=NEW."entryId" AND a."campaignId"=NEW."campaignId") OR
     (NEW."resolutionAssessmentId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "CollectorAssessment" a WHERE a."id"=NEW."resolutionAssessmentId" AND a."entryId"=NEW."entryId" AND a."campaignId"=NEW."campaignId"))
  THEN RAISE EXCEPTION 'COLLECTOR_APPEAL_ASSESSMENT_SCOPE'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "CollectorAppeal_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CollectorAppeal"
FOR EACH ROW EXECUTE FUNCTION "collector_appeal_guard"();
