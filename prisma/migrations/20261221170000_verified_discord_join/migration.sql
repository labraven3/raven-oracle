-- Existing draws retain their original wallet requirement. Verified social
-- giveaways have no payout address and must never export a fabricated one.
ALTER TABLE "RaffleWinner" ALTER COLUMN "walletAddressSnapshot" DROP NOT NULL;
ALTER TABLE "SocialAccount" ADD COLUMN "grantedScopes" TEXT;
