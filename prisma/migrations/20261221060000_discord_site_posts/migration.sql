CREATE TABLE "DiscordSitePost" (
  "kind" TEXT NOT NULL CHECK ("kind" IN ('raffle', 'campaign')),
  "sourceId" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "guildId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "digest" TEXT NOT NULL,
  "state" TEXT NOT NULL CHECK ("state" IN ('PENDING', 'SENT', 'UNKNOWN', 'REJECTED')),
  "messageId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("kind", "sourceId"),
  CHECK (("state" = 'SENT') = ("messageId" IS NOT NULL))
);
CREATE UNIQUE INDEX "DiscordSitePost_messageId_key" ON "DiscordSitePost"("messageId");
CREATE INDEX "DiscordSitePost_projectId_idx" ON "DiscordSitePost"("projectId");
