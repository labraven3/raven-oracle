import { siteButton, finishSiteButton } from "../services/discord-join-interaction.js";
import { createPublicKey, verify } from "node:crypto";
import express from "express";
import { env } from "../config/env.js";
import { parseRequest, snowflake } from "../services/discord-giveaway.js";
import { executeGiveaway, reply } from "../services/discord-giveaway.service.js";

export function giveawayConfig(e: typeof env) {
  if (e.DISCORD_GIVEAWAYS_ENABLED !== "true" || e.RAVEN_STAGING_MODE !== "true" ||
      e.WEB_ORIGIN !== "https://staging.ravenoracle.xyz" ||
      Object.entries(e).some(([k, v]) => /^COLLAB_.*_ENABLED$/.test(k) && k !== "COLLAB_PLANNING_ENABLED" && v === "true"))
    return null;
  const app = e.DISCORD_GIVEAWAY_APP_ID;
  const key = e.DISCORD_GIVEAWAY_PUBLIC_KEY;
  const guilds = (e.DISCORD_GIVEAWAY_GUILDS ?? "").split(",").map(g => g.trim());
  if (!app || !snowflake.safeParse(app).success || (e.DISCORD_CLIENT_ID && e.DISCORD_CLIENT_ID !== app) ||
      !key || !/^[a-f0-9]{64}$/i.test(key) || guilds.some(g => !snowflake.safeParse(g).success)) return null;
  return { app, guilds, key: createPublicKey({ format: "jwk", key: {
    kty: "OKP", crv: "Ed25519", x: Buffer.from(key, "hex").toString("base64url"),
  } }) };
}

export function discordInteractions(config = giveawayConfig(env), dispatch = executeGiveaway) {
  const router = express.Router();
  if (!config) {
    router.post("/", (_req, res) => { res.sendStatus(404); });
    return router;
  }
  router.post("/", express.raw({ type: "application/json", limit: "64kb", inflate: false }), async (req, res) => {
    const ts = req.get("x-signature-timestamp") ?? "", sig = req.get("x-signature-ed25519") ?? "";
    if (!Buffer.isBuffer(req.body) || !/^[0-9]{10}$/.test(ts) || !/^[a-f0-9]{128}$/i.test(sig) ||
        Math.abs(Math.floor(Date.now() / 1000) - Number(ts)) > 300 ||
        !verify(null, Buffer.concat([Buffer.from(ts), req.body]), config.key, Buffer.from(sig, "hex"))) {
      res.sendStatus(401);
      return;
    }
    let body: unknown;
    try { body = JSON.parse(req.body.toString("utf8")); }
    catch { res.sendStatus(400); return; }
    if (!body || typeof body !== "object" || !("type" in body)) { res.sendStatus(400); return; }
    if ("application_id" in body && body.application_id !== config.app) { res.sendStatus(401); return; }
    if (body.type === 1) { res.json({ type: 1 }); return; }
    const site = siteButton(body);
    if (site) {
      res.once("finish", () => {
        void finishSiteButton(site).catch(() => console.warn("Could not deliver private giveaway response", site.id));
      });
      res.json({ type: 5, data: { flags: 64 } });
      return;
    }
    const r = parseRequest(body, config.app, config.guilds);
    if (typeof r === "string") { res.json(reply(r)); return; }
    if (env.RAVEN_STAGING_MODE === "true" &&
        (r.channel !== env.DISCORD_SITE_CHANNEL_ID || r.guild !== (env.DISCORD_SITE_GUILD_ID ||
          (config.guilds.length === 1 ? config.guilds[0] : undefined)))) {
      res.json(reply("Use the approved staging test channel."));
      return;
    }
    try { res.json(await dispatch(r)); }
    catch {
      // Never log interaction tokens or database values. No follow-up webhooks.
      res.json(reply("Raven could not confirm this action. Check the result before retrying."));
    }
  });
  return router;
}
