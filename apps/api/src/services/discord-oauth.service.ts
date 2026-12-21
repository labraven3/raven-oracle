import crypto from "node:crypto";
import { redeemState, resumePath, saveOAuthIdentity, type JoinState, type BrowserBinding } from "./discord-join-oauth.js";
import { readIntent, rafflePath } from "./discord-join-policy.js";
import { env } from "../config/env.js";
import { createAuthToken } from "./auth.service.js";

const DISCORD_AUTHORIZE_URL = "https://discord.com/oauth2/authorize";
const DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token";
const DISCORD_ME_URL = "https://discord.com/api/users/@me";
const SCOPES = ["identify", "email", "guilds"];
function encryptionKey() { return crypto.createHash("sha256").update(env.JWT_SECRET).digest(); }
function encrypt(value: string) { const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv); const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]); return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join("."); }
function decrypt(value: string) { const [ivRaw, tagRaw, encryptedRaw] = value.split("."); if (!ivRaw || !tagRaw || !encryptedRaw) throw new Error("Invalid encrypted value"); const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivRaw, "base64url")); decipher.setAuthTag(Buffer.from(tagRaw, "base64url")); return Buffer.concat([decipher.update(Buffer.from(encryptedRaw, "base64url")), decipher.final()]).toString("utf8"); }
function safeReturnTo(value: string | null | undefined) { if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null; return value; }
function encryptState(payload: { userId: string | null; join?: JoinState; createdAt: number; nonce: string; returnTo: string | null }) { return encrypt(JSON.stringify({ ...payload, provider: "discord" })); }
function decryptState(state: string) { const parsed = JSON.parse(decrypt(state)) as { provider?: string; userId: string | null; join?: JoinState; createdAt: number; nonce: string; returnTo?: string | null }; if (!parsed.createdAt || !parsed.nonce || parsed.createdAt + 10 * 60 * 1000 < Date.now()) throw new Error("Discord OAuth state expired"); if (parsed.provider !== "discord") throw Error("Wrong OAuth provider"); return { ...parsed, returnTo: safeReturnTo(parsed.returnTo) }; }
function validateDiscordOAuthConfig() { if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET || !env.DISCORD_REDIRECT_URI) throw new Error("Discord authentication is not available."); }
export function createDiscordAuthorizationUrl(userId: string | null = null, returnTo: string | null = null, join?: JoinState) { validateDiscordOAuthConfig(); const state = encryptState({ userId, ...(join ? { join } : {}), createdAt: Date.now(), nonce: crypto.randomBytes(24).toString("base64url"), returnTo: safeReturnTo(returnTo) }); const params = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID!, redirect_uri: env.DISCORD_REDIRECT_URI!, response_type: "code", scope: SCOPES.join(" "), state }); return `${DISCORD_AUTHORIZE_URL}?${params.toString()}`; }
async function exchangeCode(code: string) { validateDiscordOAuthConfig(); const body = new URLSearchParams({ client_id: env.DISCORD_CLIENT_ID!, client_secret: env.DISCORD_CLIENT_SECRET!, grant_type: "authorization_code", code, redirect_uri: env.DISCORD_REDIRECT_URI! }); const response = await fetch(DISCORD_TOKEN_URL, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6000), headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }); const data = await response.json() as { scope?: string; access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string }; if (!response.ok || !data.access_token) throw new Error(data.error_description || data.error || "Discord token exchange failed"); return data; }
async function getDiscordUser(accessToken: string) { const response = await fetch(DISCORD_ME_URL, { redirect: "error", signal: AbortSignal.timeout(6000), headers: { Authorization: `Bearer ${accessToken}` } }); const data = await response.json() as { id: string; username?: string; global_name?: string | null; avatar?: string | null; email?: string | null; verified?: boolean }; if (!response.ok || !data.id) throw new Error("Unable to retrieve Discord profile"); return data; }
function discordAvatarUrl(userId: string, avatar: string | null | undefined) { return avatar ? `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png` : null; }

export async function connectDiscordAccount(code: string, state: string, browser?: BrowserBinding) {
  const stateData = decryptState(state);
  const intent = await redeemState(state, stateData, "discord", browser);

  const token = await exchangeCode(code);
  const discordUser = await getDiscordUser(token.access_token!);

  const returnTo = stateData.join && intent
    ? resumePath(stateData.join.ticket, discordUser.id) : stateData.returnTo;
  const { account, user } = await saveOAuthIdentity({
    provider: "DISCORD", subject: discordUser.id, userId: stateData.userId, username: discordUser.username ?? null,
    name: discordUser.global_name ?? discordUser.username ?? null, avatar: discordAvatarUrl(discordUser.id, discordUser.avatar),
    access: encrypt(token.access_token!), refresh: token.refresh_token ? encrypt(token.refresh_token) : null,
    expires: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
    scopes: token.scope ?? null, join: !!intent,
  });
  const authToken = await createAuthToken(user.id);
  return { account, user, authToken, emailRequired: !user.emailVerifiedAt, login: !stateData.userId, returnTo, joinedFlow: !!intent };
}
export function discordJoinRetry(state: string) {
  try {
    const join = decryptState(state).join;
    if (join?.provider === "discord") return rafflePath(readIntent(join.ticket).raffle) + "&retry=1#intent=" + join.ticket;
  } catch { /* Invalid states have no trusted destination. */ }
  return null;
}
export { decrypt };
