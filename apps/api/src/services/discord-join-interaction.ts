import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { guildEvent, snowflake } from "./discord-giveaway.js";
import { intentPath, issueIntent, joinConfig, rafflePath } from "./discord-join-policy.js";
import { joinRaffle, unavailable, type Result } from "./discord-join.service.js";

const event = guildEvent.extend({
  type: z.literal(3),
  token: z.string().regex(/^[A-Za-z0-9._-]{10,512}$/),
  message: z.object({ id: snowflake, author: z.object({ id: snowflake, bot: z.literal(true) }) }),
  data: z.object({ component_type: z.literal(2), custom_id: z.string().startsWith("raven:site:") }),
});
export function siteButton(raw: unknown) {
  const parsed = event.safeParse(raw), c = joinConfig();
  if (!parsed.success || !c) return null;
  const e = parsed.data, m = e.member;
  const id = z.uuid().safeParse(e.data.custom_id.slice("raven:site:".length));
  if (!id.success || e.application_id !== c.app || e.message.author.id !== c.app ||
      e.guild_id !== c.guild || e.authorizing_integration_owners["0"] !== c.guild ||
      e.channel_id !== c.channel || (BigInt(e.app_permissions) & 3072n) !== 3072n ||
      m.pending || m.user.bot || m.user.system) return null;
  return { id: e.id, app: c.app, token: e.token, discord: m.user.id, messageId: e.message.id, raffle: id.data };
}

export function privateResult(result: Result, raffle: string, discord: string) {
  const signIn = result.status === "auth";
  const path = signIn || result.status === "missing" ? intentPath(issueIntent(raffle, discord)) : rafflePath(raffle).split("?")[0]!;
  const label = signIn ? (result.provider === "x" ? "Verify and connect X" : "Continue with Discord") : "View giveaway";
  return { content: result.message.slice(0, 1900), allowed_mentions: { parse: [], roles: [], users: [], replied_user: false },
    components: [{ type: 1, components: [{ type: 2, style: 5, label, url: env.WEB_ORIGIN + path }] }] };
}

// Acknowledge first. PATCH only this interaction's original, already-private
// response. Never persist, print or retry with a public channel fallback.
export async function finishSiteButton(e: NonNullable<ReturnType<typeof siteButton>>) {
  const claim = await prisma.discordGiveawayRequest.createMany({ data: [{ id: e.id }], skipDuplicates: true });
  if (!claim.count) return;
  const result = await joinRaffle(e.raffle, { discord: e.discord, messageId: e.messageId }).catch(() => unavailable);
  const url = "https://discord.com/api/v10/webhooks/" + e.app + "/" + encodeURIComponent(e.token) + "/messages/@original";
  const body = JSON.stringify(privateResult(result, e.raffle, e.discord));
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, { method: "PATCH", headers: { "Content-Type": "application/json" },
      body, signal: AbortSignal.timeout(5000), redirect: "error" }).catch(() => null);
    if (response?.ok) return;
    if (response && response.status !== 404 && response.status < 500) break;
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw Error("Private delivery failed");
}
