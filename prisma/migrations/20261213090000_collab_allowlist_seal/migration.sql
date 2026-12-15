CREATE TABLE "CollabSealedAllowlist" (
 "projectId" UUID PRIMARY KEY REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
 "chain" TEXT NOT NULL,
 "address" TEXT NOT NULL,
 "commitment" TEXT NOT NULL CHECK ("commitment" ~ '^[0-9a-f]{64}$'),
 "merkleRoot" TEXT CHECK ("merkleRoot" ~ '^0x[0-9a-f]{64}$'),
 "entryCount" INTEGER NOT NULL CHECK ("entryCount" > 0),
 "sealedById" UUID NOT NULL,
 "sealedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER raven_collab_sealed_allowlist_locked BEFORE UPDATE OR DELETE ON "CollabSealedAllowlist" FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE FUNCTION raven_collab_reject_sealed_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM "CollabSealedAllowlist" s WHERE s."projectId"=NEW."projectId")
 THEN RAISE EXCEPTION 'Project allowlist is sealed'; END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_no_award_after_seal BEFORE INSERT ON "ProtectedCollabAward" FOR EACH ROW EXECUTE FUNCTION raven_collab_reject_sealed_insert();
CREATE TRIGGER raven_collab_no_agreement_after_seal BEFORE INSERT ON "CollabAgreement" FOR EACH ROW EXECUTE FUNCTION raven_collab_reject_sealed_insert();
CREATE TRIGGER raven_collab_no_offer_after_seal BEFORE INSERT ON "CollabOffer" FOR EACH ROW EXECUTE FUNCTION raven_collab_reject_sealed_insert();
