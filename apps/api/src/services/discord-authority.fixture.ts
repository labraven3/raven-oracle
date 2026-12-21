import { createHash, createCipheriv, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { verifyCommunity } from "./collabs/community.service.js";

export const fixtureApp = "112222222222222221";
const channel = "112222222222222222", role = "112222222222222223";
export function mockPartner(path: string, guild: string, subject: string, admin: boolean) {
  const prefix = "/api/v10/guilds/" + guild;
  if (path === "/api/v10/oauth2/@me") return Response.json({ user: { id: subject },
    application: { id: fixtureApp }, scopes: ["identify","guilds"], expires: new Date(Date.now()+600000).toISOString() });
  if (path === prefix) return Response.json({ id: guild, owner_id: "112222222222222226", roles: [{ id: role, permissions: "8" }] });
  if (path === prefix + "/members/" + subject) return Response.json({ user: { id: subject }, roles: admin ? [role] : [] });
  return null;
}

// CI-only HTTP double. The same application checks and database transaction run
// as on staging. No network fallback and no credentials from the operator.
export async function verifyTestPartner(adminId: string, projectId: string, input: Parameters<typeof verifyCommunity>[1]) {
  assert.equal(process.env.RAVEN_COLLAB_TEST_DB, "disposable-ci");
  assert.equal(process.env.DATABASE_URL, "postgresql://ci:ci@localhost:5432/raven_oracle");
  const native = globalThis.fetch, saved = { ...env }, guild = input.discordGuildId;
  const account = await prisma.socialAccount.findFirstOrThrow({ where: { userId: input.representativeId, provider: "DISCORD" } });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", createHash("sha256").update(env.JWT_SECRET).digest(), iv);
  const bytes = Buffer.concat([cipher.update("disposable-authority"), cipher.final()]);
  const encrypted = [iv,cipher.getAuthTag(),bytes].map(b => b.toString("base64url")).join(".");
  await prisma.socialAccount.update({ where: { id: account.id }, data: { accessTokenEncrypted: encrypted,
    tokenExpiresAt: new Date(Date.now()+3600000) } });
  try {
    Object.assign(env, { RAVEN_STAGING_MODE: "true", WEB_ORIGIN: "https://staging.ravenoracle.xyz",
      COLLAB_PLANNING_ENABLED: "true", COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED: "false",
      DISCORD_BOT_TOKEN: "fixture", DISCORD_GIVEAWAY_APP_ID: fixtureApp, DISCORD_CLIENT_ID: fixtureApp,
      DISCORD_GIVEAWAY_GUILDS: guild, DISCORD_SITE_POSTS_ENABLED: "true", DISCORD_SITE_PROJECT_IDS: projectId,
      DISCORD_SITE_CHANNEL_ID: channel, DISCORD_SITE_ROLE_ID: role });
    let admin = false;
    globalThis.fetch = async (url, init) => {
      const u = new URL(String(url));
      assert.equal(u.origin, "https://discord.com");
      assert.equal(init?.redirect, "error");
      assert.equal(new Headers(init?.headers).get("authorization"),
        u.pathname.endsWith("/oauth2/@me") ? "Bearer disposable-authority" : "Bot fixture");
      const answer = mockPartner(u.pathname, guild, account.providerAccountId, admin);
      if (answer) return answer;
      if (u.pathname.endsWith("/users/@me")) return Response.json({ id: fixtureApp, bot: true });
      if (u.pathname.endsWith("/members/" + fixtureApp)) return Response.json({ roles: [], user: { id: fixtureApp, bot: true } });
      if (u.pathname.endsWith("/roles")) return Response.json([
        { id: guild, name:"everyone", permissions:"52224", mentionable:false },
        { id: role, name:"test", permissions:"0", mentionable:false }]);
      assert.equal(u.pathname, "/api/v10/channels/" + channel);
      return Response.json({ id:channel, guild_id:guild, type:0, name:"test", permission_overwrites:[] });
    };
    await assert.rejects(verifyCommunity(adminId, input), /DISCORD_OWNER_OR_ADMIN_REQUIRED/);
    assert.equal(await prisma.collabCommunity.count({ where: { discordGuildId:guild } }), 0);
    admin = true;
    const community = await verifyCommunity(adminId, input);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { entityId:community.id, entityType:"CollabCommunity" } });
    assert.match(JSON.stringify(audit.metadata), /ADMINISTRATOR/);
    return community;
  } finally {
    globalThis.fetch = native;
    for (const key of Object.keys(env)) if (!(key in saved)) Reflect.deleteProperty(env, key);
    Object.assign(env, saved);
  }
}
