-- Additive. Discord snowflakes are strings throughout to avoid JS precision loss.
CREATE TABLE "DiscordGiveaway" (
  "id" TEXT PRIMARY KEY,
  "applicationId" TEXT NOT NULL,
  "guildId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "hostId" TEXT NOT NULL,
  "prize" TEXT NOT NULL,
  "winners" INTEGER NOT NULL CHECK ("winners" BETWEEN 1 AND 10),
  "requiredRoleId" TEXT,
  "minDays" INTEGER NOT NULL CHECK ("minDays" BETWEEN 0 AND 365),
  "createdAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "seed" TEXT NOT NULL,
  "commitment" TEXT NOT NULL,
  "endedAt" TIMESTAMP(3),
  "endedBy" TEXT,
  "snapshotHash" TEXT,
  CHECK ("endsAt" > "createdAt"),
  CHECK (("endedAt" IS NULL AND "endedBy" IS NULL AND "snapshotHash" IS NULL)
    OR ("endedAt" IS NOT NULL AND "endedAt" >= "endsAt" AND "endedBy" IS NOT NULL AND "snapshotHash" IS NOT NULL))
);
CREATE INDEX "DiscordGiveaway_guildId_channelId_endsAt_idx" ON "DiscordGiveaway" ("guildId","channelId","endsAt");

CREATE TABLE "DiscordGiveawayEntry" (
  "giveawayId" TEXT NOT NULL REFERENCES "DiscordGiveaway"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "ticket" TEXT NOT NULL,
  "enteredAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("giveawayId","userId")
);
CREATE UNIQUE INDEX "DiscordGiveawayEntry_giveawayId_ticket_key" ON "DiscordGiveawayEntry" ("giveawayId","ticket");

CREATE TABLE "DiscordGiveawayReroll" (
  "giveawayId" TEXT NOT NULL REFERENCES "DiscordGiveaway"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "ordinal" INTEGER NOT NULL CHECK ("ordinal" BETWEEN 1 AND 10),
  "priorId" TEXT NOT NULL,
  "nextId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "reason" TEXT NOT NULL CHECK (length(trim("reason")) BETWEEN 5 AND 160),
  "createdAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("giveawayId","ordinal"),
  CHECK ("priorId" <> "nextId")
);
CREATE UNIQUE INDEX "DiscordGiveawayReroll_giveawayId_priorId_key" ON "DiscordGiveawayReroll" ("giveawayId","priorId");
CREATE UNIQUE INDEX "DiscordGiveawayReroll_giveawayId_nextId_key" ON "DiscordGiveawayReroll" ("giveawayId","nextId");

CREATE TABLE "DiscordGiveawayRequest" (
  "id" TEXT PRIMARY KEY,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "DiscordGiveawayRequest_receivedAt_idx" ON "DiscordGiveawayRequest" ("receivedAt");
