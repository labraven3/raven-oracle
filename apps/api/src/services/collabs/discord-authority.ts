import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { sitePostConfig, inspectDestination, SitePostError } from "../discord-site-message.js";
import { snowflake } from "../discord-giveaway.js";
import { discordGrant, NeedAuth } from "../raffle-task-verification.service.js";
import { CollabError } from "./workspace.service.js";

const guildSchema = z.object({ id: snowflake, owner_id: snowflake, roles: z.array(z.object({
  id: snowflake, permissions: z.string().regex(/^\d{1,24}$/),
})) });
const memberSchema = z.object({ user: z.object({ id: snowflake, bot: z.boolean().optional(),
  system: z.boolean().optional() }), roles: z.array(snowflake), pending: z.boolean().optional() });

export function guildAuthority(guildId: string, subject: string, server: unknown, membership: unknown) {
  const guild = guildSchema.parse(server), member = memberSchema.parse(membership);
  if (guild.id !== guildId || member.user.id !== subject || member.user.bot || member.user.system || member.pending)
    throw new CollabError(403, "DISCORD_MEMBER_REQUIRED");
  if (guild.owner_id === subject) return "OWNER" as const;
  if (guild.roles.some(role => role.id !== guildId && member.roles.includes(role.id) &&
      (BigInt(role.permissions) & 8n) === 8n)) return "ADMINISTRATOR" as const;
  throw new CollabError(403, "DISCORD_OWNER_OR_ADMIN_REQUIRED");
}

// The only target is the operator-configured guild/channel. The representative
// must still hold a matching OAuth grant AND have authority in that guild.
export async function proveAuthority(userId: string, guildId: string) {
  const accounts = await prisma.socialAccount.findMany({ where: { userId, provider: "DISCORD",
    isActive: true, disconnectedAt: null, accessTokenEncrypted: { not: null } }, take: 2 });
  const account = accounts[0];
  if (!account || accounts.length !== 1 || !snowflake.safeParse(account.providerAccountId).success)
    throw new CollabError(409, "ONE_LINKED_DISCORD_ACCOUNT_REQUIRED");
  const c = sitePostConfig();
  if (!c || c.guild !== guildId || !c.planning || env.DISCORD_CLIENT_ID !== c.app)
    throw new CollabError(409, "DISCORD_DESTINATION_NOT_APPROVED");
  const subject = account.providerAccountId;
  const get = async (suffix: string) => {
    const res = await fetch("https://discord.com/api/v10/guilds/" + c.guild + suffix, {
      headers: { Authorization: "Bot " + c.token }, redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new CollabError(res.status === 404 ? 403 : 503, "DISCORD_AUTHORITY_UNAVAILABLE");
    return res.json();
  };
  try {
    await discordGrant(account);
    const [guild, member] = await Promise.all([get(""), get("/members/" + subject), inspectDestination(c, true)]);
    return { authority: guildAuthority(guildId, subject, guild, member), subject, guildId, userId,
      channelId: c.channel, checkedAt: new Date(), accountId: account.id, updatedAt: account.updatedAt };
  } catch (error) {
    if (error instanceof CollabError) throw error;
    if (error instanceof NeedAuth) throw new CollabError(409, "DISCORD_REAUTH_REQUIRED");
    if (error instanceof SitePostError) throw new CollabError(409, "DISCORD_CHANNEL_PERMISSIONS_REQUIRED");
    throw new CollabError(503, "DISCORD_AUTHORITY_UNAVAILABLE");
  }
}

export type Authority = Awaited<ReturnType<typeof proveAuthority>>;
export async function checkAuthority(tx: Prisma.TransactionClient, proof: Authority,
    community: { representativeId: string; discordGuildId: string; representativeDiscordId: string }) {
  await tx.$queryRaw`SELECT id FROM "SocialAccount" WHERE id = ${proof.accountId}::uuid FOR SHARE`;
  if (proof.userId !== community.representativeId || proof.guildId !== community.discordGuildId ||
      proof.subject !== community.representativeDiscordId || Date.now() - +proof.checkedAt > 30000 ||
      !await tx.socialAccount.findFirst({ where: { id: proof.accountId, userId: proof.userId,
        providerAccountId: proof.subject, updatedAt: proof.updatedAt, tokenExpiresAt: { gt: new Date() },
        provider: "DISCORD", disconnectedAt: null, isActive: true, accessTokenEncrypted: { not: null } } }))
    throw new CollabError(409, "DISCORD_AUTHORITY_CHANGED");
}

// Refresh at the staging trust boundaries, outside the project lock. Historical
// planning records in the offline rehearsal have no staging Discord destination.
export async function agreementAuthority(projectId: string, agreementId: string, representativeId?: string) {
  if (env.RAVEN_STAGING_MODE !== "true") return null;
  const row = await prisma.collabAgreement.findFirst({ where: { id: agreementId, projectId,
    community: { revokedAt: null, ...(representativeId ? { representativeId } : {}) } },
    select: { community: true } });
  if (!row?.community) throw new CollabError(404, "AGREEMENT_NOT_FOUND");
  return proveAuthority(row.community.representativeId, row.community.discordGuildId);
}
