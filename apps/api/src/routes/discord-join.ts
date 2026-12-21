import { Router } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { joinConfig, issueIntent, readIntent, rafflePath } from "../services/discord-join-policy.js";
import { browserBinding, bindBrowser } from "../services/discord-join-oauth.js";
import { joinRaffle, unavailable } from "../services/discord-join.service.js";
import { createDiscordAuthorizationUrl } from "../services/discord-oauth.service.js";
import { createXAuthorizationUrl } from "../services/x-oauth.service.js";

const router = Router();
const input = z.strictObject({ ticket: z.string().max(600).optional(), captcha: z.string().max(2048).optional(), confirm: z.boolean().default(false) });
router.post("/:id", async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  if (!joinConfig()) return res.sendStatus(404);
  if (!req.is("application/json") || req.get("origin") !== env.WEB_ORIGIN) return res.sendStatus(403);
  const parsed = input.safeParse(req.body), id = z.uuid().safeParse(req.params.id);
  if (!parsed.success || !id.success) return res.sendStatus(400);
  const raffle = id.data;
  let discord: string | null = null;
  if (parsed.data.ticket !== undefined) {
    try { discord = readIntent(parsed.data.ticket, raffle).discord; }
    catch { return res.status(400).json({ status: "expired", message: "Invalid or expired join link. Click Join Giveaway again in Discord." }); }
  }
  try {
    const { session } = await browserBinding(req);
    if (session && !await prisma.user.findFirst({ where: { id: session, status: "ACTIVE", deletedAt: null } }))
      return res.json({ status: "ineligible", message: "An active Raven account is required." });
    // An intent is never a login. Signed-out visitors always prove ownership
    // via OAuth, even if the signed Discord identity is already connected.
    const result = await joinRaffle(raffle, session ? { discord, userId: session, captcha: parsed.data.captcha } : { discord: null },
      !!session && (parsed.data.confirm || !!discord));
    if (result.status !== "auth" || !result.provider) return res.json(result);
    const provider = result.provider;
    if (provider === "x" && !discord && session) {
      discord = (await prisma.socialAccount.findFirst({ where: { userId: session, isActive: true, provider: "DISCORD" },
        orderBy: { updatedAt: "desc" } }))?.providerAccountId ?? null;
      if (!discord) return res.status(409).json(unavailable);
    }
    const join = { ticket: issueIntent(raffle, discord), provider };
    const makeUrl = provider === "discord" ? createDiscordAuthorizationUrl : createXAuthorizationUrl;
    const authorizationUrl = makeUrl(session, rafflePath(raffle), join);
    bindBrowser(res, authorizationUrl);
    return res.json({ ...result, authorizationUrl });
  } catch { return res.status(503).json(unavailable); }
});
export default router;
