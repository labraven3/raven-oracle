-- Additive only: opt-in collector eligibility policy per protected campaign.
-- Existing campaigns are preserved and have no policy row by default.
CREATE TYPE "CollectorAllocationMode" AS ENUM ('DIRECT_COLLECTOR', 'PROTECTED_COMMUNITY', 'HYBRID');

CREATE TABLE "CollectorEligibilityPolicy" (
    "id" UUID NOT NULL,
    "campaignId" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "allocationMode" "CollectorAllocationMode" NOT NULL DEFAULT 'PROTECTED_COMMUNITY',
    "policyVersion" TEXT NOT NULL,
    "policy" JSONB NOT NULL,
    "policyHash" TEXT NOT NULL,
    "lockedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CollectorEligibilityPolicy_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CollectorEligibilityPolicy_campaignId_key" ON "CollectorEligibilityPolicy"("campaignId");
CREATE INDEX "CollectorEligibilityPolicy_enabled_lockedAt_idx" ON "CollectorEligibilityPolicy"("enabled", "lockedAt");

ALTER TABLE "CollectorEligibilityPolicy"
    ADD CONSTRAINT "CollectorEligibilityPolicy_campaignId_fkey"
    FOREIGN KEY ("campaignId") REFERENCES "ProtectedCollabCampaign"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
