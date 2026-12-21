import crypto from "node:crypto";
import { env } from "../config/env.js";
import { redeemState, resumePath, saveOAuthIdentity, type JoinState, type BrowserBinding } from "./discord-join-oauth.js";
import { readIntent, rafflePath } from "./discord-join-policy.js";
import { createAuthToken } from "./auth.service.js";

const X_AUTHORIZE_URL = "https://twitter.com/i/oauth2/authorize";
const X_TOKEN_URL = "https://api.x.com/2/oauth2/token";
const X_ME_URL = "https://api.x.com/2/users/me";
const SCOPES = ["users.read", "tweet.read", "follows.read", "like.read", "offline.access"];

function encryptionKey() { return crypto.createHash("sha256").update(env.JWT_SECRET).digest(); }
function encrypt(value: string) { const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv); const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]); return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join("."); }
export function decrypt(value: string) { const [ivRaw, tagRaw, encryptedRaw] = value.split("."); if (!ivRaw || !tagRaw || !encryptedRaw) throw new Error("Invalid encrypted token"); const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivRaw, "base64url")); decipher.setAuthTag(Buffer.from(tagRaw, "base64url")); return Buffer.concat([decipher.update(Buffer.from(encryptedRaw, "base64url")), decipher.final()]).toString("utf8"); }
function base64Url(value: Buffer) { return value.toString("base64url"); }
function createPkce() { const codeVerifier = base64Url(crypto.randomBytes(48)); const codeChallenge = base64Url(crypto.createHash("sha256").update(codeVerifier).digest()); return { codeVerifier, codeChallenge }; }
function safeReturnTo(value: string | null | undefined) { if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null; return value; }
function encryptState(payload: { userId: string | null; join?: JoinState; codeVerifier: string; createdAt: number; returnTo: string | null }) { return encrypt(JSON.stringify({ ...payload, provider: "x" })); }
function decryptState(state: string) { const parsed = JSON.parse(decrypt(state)) as { provider?: string; userId: string | null; join?: JoinState; codeVerifier: string; createdAt: number; returnTo?: string | null }; if (parsed.userId === undefined || !parsed.codeVerifier || !parsed.createdAt) throw new Error("Invalid OAuth state"); if (Date.now() - parsed.createdAt > 10 * 60 * 1000) throw new Error("OAuth state expired"); if (parsed.provider !== "x") throw Error("Wrong OAuth provider"); return { ...parsed, returnTo: safeReturnTo(parsed.returnTo) }; }
function validateXOAuthConfig() { if (env.RAVEN_STAGING_MODE === "true" && env.X_GIVEAWAY_NONMETERED_READS !== "true") throw Error("X profile reads disabled"); if (!env.X_CLIENT_ID || !env.X_CLIENT_SECRET || !env.X_REDIRECT_URI) throw new Error("X authentication is not available."); }
export function createXAuthorizationUrl(userId: string | null = null, returnTo: string | null = null, join?: JoinState) { validateXOAuthConfig(); const { codeVerifier, codeChallenge } = createPkce(); const state = encryptState({ userId, ...(join ? { join } : {}), codeVerifier, createdAt: Date.now(), returnTo: safeReturnTo(returnTo) }); const params = new URLSearchParams({ response_type: "code", client_id: env.X_CLIENT_ID!, redirect_uri: env.X_REDIRECT_URI!, scope: SCOPES.join(" "), state, code_challenge: codeChallenge, code_challenge_method: "S256" }); return `${X_AUTHORIZE_URL}?${params.toString()}`; }
async function exchangeCode(code: string, codeVerifier: string) { validateXOAuthConfig(); const body = new URLSearchParams({ code, grant_type: "authorization_code", client_id: env.X_CLIENT_ID!, redirect_uri: env.X_REDIRECT_URI!, code_verifier: codeVerifier }); const credentials = Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString("base64"); const response = await fetch(X_TOKEN_URL, { method: "POST", redirect: "error", signal: AbortSignal.timeout(6000), headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${credentials}` }, body }); const data = await response.json() as { scope?: string; access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string }; if (!response.ok || !data.access_token) throw new Error(data.error_description || data.error || "X token exchange failed"); return data; }
async function getXUser(accessToken: string) { const response = await fetch(`${X_ME_URL}?user.fields=profile_image_url,name,username`, { redirect: "error", signal: AbortSignal.timeout(6000), headers: { Authorization: `Bearer ${accessToken}` } }); const data = await response.json() as { data?: { id: string; name?: string; username?: string; profile_image_url?: string }; title?: string; detail?: string }; if (!response.ok || !data.data?.id) throw new Error(data.detail || data.title || "Unable to retrieve X profile"); return data.data; }

export async function connectXAccount(code: string, state: string, browser?: BrowserBinding) {
  const stateData = decryptState(state);
  const intent = await redeemState(state, stateData, "x", browser);
  const token = await exchangeCode(code, stateData.codeVerifier); const xUser = await getXUser(token.access_token!);
  const returnTo = stateData.join && intent
    ? resumePath(stateData.join.ticket, intent.discord!) : stateData.returnTo;
  const { account, user } = await saveOAuthIdentity({
    provider: "X", subject: xUser.id, userId: stateData.userId, username: xUser.username ?? null,
    name: xUser.name ?? null, avatar: xUser.profile_image_url ?? null,
    access: encrypt(token.access_token!), refresh: token.refresh_token ? encrypt(token.refresh_token) : null,
    expires: token.expires_in ? new Date(Date.now() + token.expires_in * 1000) : null,
    scopes: token.scope ?? null, join: !!intent,
  });
  const authToken = await createAuthToken(user.id);
  return { account, user, authToken, emailRequired: !user.emailVerifiedAt, login: !stateData.userId, returnTo, joinedFlow: !!intent };
}
export function xJoinRetry(state: string) {
  try {
    const join = decryptState(state).join;
    if (join?.provider === "x") return rafflePath(readIntent(join.ticket).raffle) + "&retry=1#intent=" + join.ticket;
  } catch { /* Invalid states have no trusted destination. */ }
  return null;
}
