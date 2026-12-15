CREATE TABLE "CollabAiDraftQuota" (
 "day" TEXT PRIMARY KEY CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 "count" INTEGER NOT NULL DEFAULT 0 CHECK ("count" >= 0)
);
