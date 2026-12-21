import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { snowflake } from "./discord-giveaway.js";
import { sitePostConfig } from "./discord-site-message.js";

export const mode = "DISCORD_VERIFIED_V1";
export function verifiedGiveaway(input: unknown) {
  return !!input && typeof input === "object" && "joinMode" in input && input.joinMode === mode;
}

export function joinConfig() {
  const c = sitePostConfig();
  if (!c || env.DISCORD_GIVEAWAYS_ENABLED !== "true" || env.DISCORD_CLIENT_ID !== c.app ||
      !env.DISCORD_CLIENT_SECRET || !env.DISCORD_REDIRECT_URI ||
      !/^[0-9a-f]{64}$/i.test(env.DISCORD_GIVEAWAY_PUBLIC_KEY ?? "")) return null;
  return c;
}

export function projectEntryRules(projectId: string) {
  return joinConfig()?.projects.includes(projectId)
    ? { joinMode: mode, walletRequired: false, socialRequired: true } : {};
}

const intentSchema = z.strictObject({
  action: z.literal("join"), raffle: z.uuid(), discord: snowflake.nullable(),
  expires: z.int(), nonce: z.string().regex(/^[a-f0-9]{32}$/),
});
function signature(body: string) {
  return createHmac("sha256", env.JWT_SECRET).update("raven:staging:raffle-join:v1:").update(body).digest();
}
export function issueIntent(raffle: string, discord: string | null, now = Date.now()) {
  const data = intentSchema.parse({ action: "join", raffle, discord,
    expires: now + 10 * 60_000, nonce: randomBytes(16).toString("hex") });
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return body + "." + signature(body).toString("hex");
}
export function readIntent(raw: string, expected?: string, now = Date.now()) {
  if (raw.length > 600 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(raw)) throw Error("Invalid join link");
  const [body, mac] = raw.split(".");
  if (!timingSafeEqual(signature(body!), Buffer.from(mac!, "hex"))) throw Error("Invalid join link");
  const intent = intentSchema.parse(JSON.parse(Buffer.from(body!, "base64url").toString()));
  if (intent.expires <= now || (expected && expected !== intent.raffle)) throw Error("Expired or mismatched join link");
  return intent;
}
export const rafflePath = (id: string) => "/raffles/" + id + "?join=1";
export const intentPath = (token: string) => rafflePath(readIntent(token).raffle) + "#intent=" + token;
