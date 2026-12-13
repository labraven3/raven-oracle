ALTER TABLE "CollabOffer" ADD COLUMN "maxAutoCampaigns" INTEGER NOT NULL DEFAULT 0 CHECK ("maxAutoCampaigns" BETWEEN 0 AND 100);
CREATE OR REPLACE FUNCTION raven_collab_offer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Collaboration offer cannot be deleted'; END IF;
  IF ROW(NEW."id",NEW."projectId",NEW."founderId",NEW."gtd",NEW."fcfs",NEW."mintChain",NEW."mintAddress",NEW."createdAt",NEW."maxAutoCampaigns")
     IS DISTINCT FROM ROW(OLD."id",OLD."projectId",OLD."founderId",OLD."gtd",OLD."fcfs",OLD."mintChain",OLD."mintAddress",OLD."createdAt",OLD."maxAutoCampaigns")
     OR (OLD."closedAt" IS NOT NULL AND NEW."closedAt" IS DISTINCT FROM OLD."closedAt") THEN RAISE EXCEPTION 'Offer terms are immutable'; END IF;
  RETURN NEW;
END;
$$;
