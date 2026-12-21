import { prisma } from "../lib/prisma.js";
import { projectCover } from "../services/discord-site-cover.js";
import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { requireAuth, requireActiveAccount } from "../middleware/auth.js";
import { CollabError } from "../services/collabs/workspace.service.js";
import { SitePostError, sitePostConfig } from "../services/discord-site-message.js";
import { listSitePosts, sitePost } from "../services/discord-site-post.service.js";

const router = Router();
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!sitePostConfig()) { res.status(404).json({ success: false, message: "Posting unavailable." }); return; }
  next();
});
const uuid = z.uuid().transform(s => s.toLowerCase());
// Discord's media proxy has no Raven session. Only already-public artwork from
// an approved, explicitly enabled project is readable by exact content hash.
router.get("/covers/:projectId/:filename", async (req, res) => {
  const config = sitePostConfig();
  const id = uuid.safeParse(req.params.projectId);
  const name = req.params.filename;
  if (!id.success || !config?.projects.includes(id.data) || !/^[a-f0-9]{64}\.(jpg|png|webp)$/.test(name)) {
    res.sendStatus(404); return;
  }
  const project = await prisma.project.findFirst({ where: { id: id.data, status: "APPROVED", deletedAt: null },
    select: { bannerUrl: true, logoUrl: true } });
  const cover = project && projectCover(project);
  if (!cover || cover.filename !== name) { res.sendStatus(404); return; }
  res.set({ "Cache-Control": "public, max-age=300", "Content-Type": cover.mime,
    "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin",
    "Content-Security-Policy": "default-src 'none'; sandbox" }).send(cover.bytes);
});
router.use(requireAuth, requireActiveAccount);
const confirm = z.strictObject({ digest: z.string().regex(/^[0-9a-f]{64}$/) });
router.all(["/:projectId", "/:projectId/:kind/:sourceId"], async (req, res) => {
  try {
    const config = sitePostConfig();
    if (!config || !req.userId) throw new SitePostError(403, "Posting unavailable.");
    const projectId = uuid.parse(req.params.projectId);
    if (req.method === "GET" && !req.params.kind) {
      res.json({ success: true, items: await listSitePosts(config, req.userId, projectId) });
      return;
    }
    const kind = z.enum(["campaign", "raffle"]).parse(req.params.kind);
    const sourceId = uuid.parse(req.params.sourceId);
    let digest: string | undefined;
    if (req.method === "POST") {
      if (!req.is("application/json") || req.get("origin") !== env.WEB_ORIGIN)
        throw new SitePostError(403, "Publish from the staging website.");
      digest = confirm.parse(req.body).digest;
    } else if (req.method !== "GET") throw new SitePostError(405, "Method not allowed.");
    const result = await sitePost(config, req.userId, { projectId, kind, sourceId }, digest);
    res.json({ success: true, ...result });
  } catch (e) {
    if (e instanceof SitePostError) res.status(e.status).json({ success: false, message: e.message });
    else if (e instanceof CollabError) res.status(e.status).json({ success: false, message: "Project access or campaign approval changed." });
    else if (e instanceof z.ZodError) res.status(400).json({ success: false, message: "Invalid giveaway request." });
    else res.status(503).json({ success: false, message: "Cannot confirm delivery. Reload to check status." });
  }
});
export default router;
