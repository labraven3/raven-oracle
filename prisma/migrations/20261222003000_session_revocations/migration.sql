ALTER TABLE "SocialAccount" ADD COLUMN "oauthVerifiedAt" TIMESTAMP(3);
CREATE TABLE "SessionRevocation" (
    "digest" CHAR(64) PRIMARY KEY,
    "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "SessionRevocation_expiresAt_idx" ON "SessionRevocation"("expiresAt");
CREATE TABLE "EmailOtpRequest" (
    "userId" UUID PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    "digest" CHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "EmailOtpRequest_expiresAt_idx" ON "EmailOtpRequest"("expiresAt");
