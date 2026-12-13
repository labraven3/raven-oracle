CREATE TABLE "CollabInsider" (
  "projectId" UUID NOT NULL REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("projectId","userId")
);
INSERT INTO "CollabInsider" ("projectId","userId","createdAt") SELECT "projectId","userId","createdAt" FROM "CollabMembership" ON CONFLICT DO NOTHING;
CREATE TRIGGER raven_collab_insider_locked BEFORE UPDATE OR DELETE ON "CollabInsider" FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE FUNCTION raven_collab_record_insider() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "CollabInsider" ("projectId","userId") VALUES (NEW."projectId",NEW."userId") ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_membership_history AFTER INSERT OR UPDATE ON "CollabMembership" FOR EACH ROW EXECUTE FUNCTION raven_collab_record_insider();
CREATE TABLE "CollabOffer" (
  "id" UUID PRIMARY KEY,
  "projectId" UUID NOT NULL REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "founderId" UUID NOT NULL,
  "gtd" INTEGER NOT NULL CHECK ("gtd" >= 0),
  "fcfs" INTEGER NOT NULL CHECK ("fcfs" >= 0),
  "mintChain" TEXT NOT NULL,
  "mintAddress" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  CHECK ("gtd"::bigint+"fcfs" > 0)
);
CREATE INDEX "CollabOffer_projectId_closedAt_idx" ON "CollabOffer"("projectId","closedAt");
CREATE UNIQUE INDEX "CollabOffer_one_open" ON "CollabOffer"("projectId") WHERE "closedAt" IS NULL;
ALTER TABLE "CollabAgreement" ADD COLUMN "offerId" UUID REFERENCES "CollabOffer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "CollabAgreement_offerId_communityId_key" ON "CollabAgreement"("offerId","communityId");
CREATE FUNCTION raven_collab_offer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Collaboration offer cannot be deleted'; END IF;
  IF ROW(NEW."id",NEW."projectId",NEW."founderId",NEW."gtd",NEW."fcfs",NEW."mintChain",NEW."mintAddress",NEW."createdAt")
     IS DISTINCT FROM ROW(OLD."id",OLD."projectId",OLD."founderId",OLD."gtd",OLD."fcfs",OLD."mintChain",OLD."mintAddress",OLD."createdAt")
     OR (OLD."closedAt" IS NOT NULL AND NEW."closedAt" IS DISTINCT FROM OLD."closedAt") THEN RAISE EXCEPTION 'Offer terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_offer_locked BEFORE UPDATE OR DELETE ON "CollabOffer" FOR EACH ROW EXECUTE FUNCTION raven_collab_offer_guard();
CREATE OR REPLACE FUNCTION raven_collab_immutable_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."projectId",NEW."proposedById",NEW."requestId",NEW."communityId",NEW."communityName",NEW."communityUrl",NEW."gtd",NEW."fcfs",NEW."campaignPolicy",NEW."mintChain",NEW."mintAddress",NEW."offerId")
    IS DISTINCT FROM ROW(OLD."projectId",OLD."proposedById",OLD."requestId",OLD."communityId",OLD."communityName",OLD."communityUrl",OLD."gtd",OLD."fcfs",OLD."campaignPolicy",OLD."mintChain",OLD."mintAddress",OLD."offerId")
  THEN RAISE EXCEPTION 'Collaboration terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
CREATE FUNCTION raven_collab_offer_agreement_match() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."offerId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "CollabOffer" o WHERE o."id"=NEW."offerId" AND o."closedAt" IS NULL AND o."projectId"=NEW."projectId" AND o."founderId"=NEW."proposedById" AND o."gtd"=NEW."gtd" AND o."fcfs"=NEW."fcfs" AND o."mintChain"=NEW."mintChain" AND o."mintAddress"=NEW."mintAddress")
  THEN RAISE EXCEPTION 'Application terms must match open offer'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_offer_match BEFORE INSERT ON "CollabAgreement" FOR EACH ROW EXECUTE FUNCTION raven_collab_offer_agreement_match();
