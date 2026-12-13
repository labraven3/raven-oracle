import { env } from "./config/env.js";
import { createApp } from "./lib/app.js";
import { startAutomaticRaffleDrawWorker } from "./jobs/raffle-auto-draw.js";
import { startCampaignRecoveryWorker } from "./jobs/collab-recovery.js";
import { startProtectedSnapshotWorker } from "./jobs/protected-snapshot.js";
import { startCollabApprovalWorker } from "./jobs/collab-auto-approval.js";
import { startDrawEvidenceWorker } from "./jobs/draw-evidence.js";

const app = createApp();

app.listen(env.PORT, env.API_BIND_HOST ?? "0.0.0.0", () => {
  console.log(`
Raven Oracle API
-------------------------
Server: http://localhost:${env.PORT}
Health: http://localhost:${env.PORT}/api/health
  `);
  if(env.RAVEN_STAGING_MODE!=="true")startAutomaticRaffleDrawWorker();
  startProtectedSnapshotWorker();
  startCampaignRecoveryWorker();
  startDrawEvidenceWorker();
  startCollabApprovalWorker();
});
