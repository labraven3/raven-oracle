-- Manually reviewed mint targets. No automatic on-chain ownership assertion.
CREATE TABLE "CollabMintTarget" (
  "projectId" UUID PRIMARY KEY REFERENCES "CollabWorkspace"("projectId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "chain" TEXT NOT NULL,
  "address" TEXT NOT NULL,
  "reviewedById" UUID NOT NULL,
  "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("chain","address"),
  CHECK (("chain" ~ '^eip155:[1-9][0-9]{0,14}$' AND "address" ~ '^0x[0-9a-f]{40}$') OR ("chain" = 'solana:mainnet' AND "address" ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'))
);
CREATE TRIGGER raven_collab_mint_target_locked BEFORE UPDATE OR DELETE ON "CollabMintTarget"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
ALTER TABLE "CollabAgreement" ADD COLUMN "mintChain" TEXT, ADD COLUMN "mintAddress" TEXT,
ADD CONSTRAINT "CollabAgreement_mint_pair" CHECK (("mintChain" IS NULL) = ("mintAddress" IS NULL));
CREATE OR REPLACE FUNCTION raven_collab_immutable_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."projectId",NEW."proposedById",NEW."requestId",NEW."communityId",NEW."communityName",NEW."communityUrl",NEW."gtd",NEW."fcfs",NEW."campaignPolicy",NEW."mintChain",NEW."mintAddress")
    IS DISTINCT FROM ROW(OLD."projectId",OLD."proposedById",OLD."requestId",OLD."communityId",OLD."communityName",OLD."communityUrl",OLD."gtd",OLD."fcfs",OLD."campaignPolicy",OLD."mintChain",OLD."mintAddress")
  THEN RAISE EXCEPTION 'Collaboration terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
CREATE FUNCTION raven_collab_mint_terms_match() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."mintChain" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "CollabMintTarget" t WHERE t."projectId"=NEW."projectId" AND t."chain"=NEW."mintChain" AND t."address"=NEW."mintAddress")
  THEN RAISE EXCEPTION 'Mint target does not match reviewed project binding'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_collab_mint_terms_guard BEFORE INSERT ON "CollabAgreement"
FOR EACH ROW EXECUTE FUNCTION raven_collab_mint_terms_match();
