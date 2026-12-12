-- Solana message proofs only. No mint rights or awards.
ALTER TABLE "ProtectedCollabEntry" ADD CONSTRAINT "ProtectedCollabEntry_id_campaignId_key" UNIQUE ("id","campaignId");
CREATE TABLE "ProtectedWalletChallenge" (
  "id" UUID PRIMARY KEY,
  "entryId" UUID NOT NULL REFERENCES "ProtectedCollabEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "address" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "nonce" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '5 minutes')
);
CREATE INDEX "ProtectedWalletChallenge_entryId_expiresAt_idx" ON "ProtectedWalletChallenge"("entryId","expiresAt");
CREATE TABLE "ProtectedWalletProof" (
  "entryId" UUID PRIMARY KEY,
  "campaignId" UUID NOT NULL,
  "challengeId" UUID NOT NULL UNIQUE REFERENCES "ProtectedWalletChallenge"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "address" TEXT NOT NULL,
  "signature" TEXT NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("entryId","campaignId") REFERENCES "ProtectedCollabEntry"("id","campaignId") ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE ("campaignId","address"),
  UNIQUE ("entryId","campaignId")
);
CREATE TRIGGER raven_protected_wallet_challenge_locked BEFORE UPDATE OR DELETE ON "ProtectedWalletChallenge"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE TRIGGER raven_protected_wallet_proof_locked BEFORE UPDATE OR DELETE ON "ProtectedWalletProof"
FOR EACH ROW EXECUTE FUNCTION raven_collab_ledger_no_mutation();
CREATE FUNCTION raven_protected_wallet_proof_consistent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "ProtectedWalletChallenge" c WHERE c."id" = NEW."challengeId" AND c."entryId" = NEW."entryId"
      AND c."address" = NEW."address" AND NEW."verifiedAt" >= c."createdAt" AND NEW."verifiedAt" < c."expiresAt"
  ) THEN RAISE EXCEPTION 'Wallet proof does not match its challenge'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER raven_protected_wallet_proof_match BEFORE INSERT ON "ProtectedWalletProof"
FOR EACH ROW EXECUTE FUNCTION raven_protected_wallet_proof_consistent();
