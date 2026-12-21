import { env } from "../config/env.js";
import type { SocialAccount } from "@prisma/client";
import { decrypt as decryptXToken } from "./x-oauth.service.js";

type VerificationResult = {
  verified: boolean;
  reason?: string;
  evidence?: Record<string, unknown>;
};

async function xRequest(accessToken: string, path: string) {
  if (env.X_GIVEAWAY_NONMETERED_READS !== "true" || env.RAVEN_STAGING_MODE !== "true" ||
      env.WEB_ORIGIN !== "https://staging.ravenoracle.xyz") throw Error("X reads disabled");
  const response = await fetch("https://api.x.com/2" + path, {
    signal: AbortSignal.timeout(4500), redirect: "error",
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  if (response.status === 401 || response.status === 403) throw Error("X_REAUTH");
  if (!response.ok) throw Error("X_UNAVAILABLE");
  return response;
}

function extractXUsername(value: string) {
  const raw = value.trim();
  if (/^\d+$/.test(raw)) return raw;
  const at = raw.match(/@([A-Za-z0-9_]{1,15})/);
  if (at?.[1]) return at[1];
  try {
    const url = new URL(raw);
    if (!["x.com", "www.x.com", "twitter.com", "www.twitter.com"].includes(url.hostname.toLowerCase())) return null;
    const first = url.pathname.split("/").filter(Boolean)[0];
    return first && /^[A-Za-z0-9_]{1,15}$/.test(first) ? first : null;
  } catch {
    return /^[A-Za-z0-9_]{1,15}$/.test(raw) ? raw : null;
  }
}

function extractTweetId(value: string) {
  const raw = value.trim();
  if (/^\d+$/.test(raw)) return raw;
  const match = raw.match(/(?:https?:\/\/)?(?:www\.)?(?:x\.com|twitter\.com)\/[^/]+\/status\/(\d+)/i);
  return match?.[1] ?? null;
}

type Token = { account: SocialAccount; accessToken: string };

async function verifyFollow(token: Token, target: string, fallback?: string | null): Promise<VerificationResult> {

  const targetValue = [target, fallback ?? ""].find((value) => extractXUsername(value));
  const username = targetValue ? extractXUsername(targetValue) : null;
  if (!username) return { verified: false, reason: "This Follow task has no valid X profile URL or handle" };

  let targetUserId = username;
  if (!/^\d+$/.test(username)) {
    const response = await xRequest(token.accessToken, `/users/by/username/${encodeURIComponent(username)}`);
    const data = await response.json().catch(() => null) as { data?: { id?: string; username?: string } } | null;
    if (!data?.data?.id) return { verified: false, reason: "The required X account could not be found", evidence: { target: targetValue } };
    targetUserId = data.data.id;
  }

  let page = 0;
  let paginationToken: string | undefined;
  do {
    const qs = new URLSearchParams({ max_results: "1000", "user.fields": "username" });
    if (paginationToken) qs.set("pagination_token", paginationToken);
    const response = await xRequest(token.accessToken, `/users/${encodeURIComponent(token.account.providerAccountId)}/following?${qs.toString()}`);
    const data = await response.json().catch(() => null) as { data?: Array<{ id: string; username?: string }>; meta?: { next_token?: string } } | null;
    if (data?.data?.some((item) => item.id === targetUserId)) {
      return { verified: true, evidence: { targetUserId, providerAccountId: token.account.providerAccountId } };
    }
    paginationToken = data?.meta?.next_token;
    page += 1;
  } while (paginationToken && page < 20);

  if (paginationToken) throw Error("Incomplete X result");
  return { verified: false, reason: "The connected X account does not follow the required account", evidence: { targetUserId, providerAccountId: token.account.providerAccountId } };
}

async function verifyLike(token: Token, target: string): Promise<VerificationResult> {
  const tweetId = extractTweetId(target);
  if (!tweetId) return { verified: false, reason: "This Like task has no valid X post URL" };

  let page = 0;
  let paginationToken: string | undefined;
  do {
    const qs = new URLSearchParams({ max_results: "100", "tweet.fields": "id" });
    if (paginationToken) qs.set("pagination_token", paginationToken);
    const response = await xRequest(token.accessToken, `/users/${encodeURIComponent(token.account.providerAccountId)}/liked_tweets?${qs.toString()}`);
    const data = await response.json().catch(() => null) as { data?: Array<{ id: string }>; meta?: { next_token?: string } } | null;
    if (data?.data?.some((item) => item.id === tweetId)) {
      return { verified: true, evidence: { tweetId, providerAccountId: token.account.providerAccountId } };
    }
    paginationToken = data?.meta?.next_token;
    page += 1;
  } while (paginationToken && page < 50);

  if (paginationToken) throw Error("Incomplete X result");
  return { verified: false, reason: "The connected X account has not liked the required post", evidence: { tweetId, providerAccountId: token.account.providerAccountId } };
}

async function verifyRepost(token: Token, target: string): Promise<VerificationResult> {
  const tweetId = extractTweetId(target);
  if (!tweetId) return { verified: false, reason: "This Repost task has no valid X post URL" };

  let page = 0;
  let paginationToken: string | undefined;
  do {
    const qs = new URLSearchParams({ max_results: "100", "user.fields": "username" });
    if (paginationToken) qs.set("pagination_token", paginationToken);
    const response = await xRequest(token.accessToken, `/tweets/${encodeURIComponent(tweetId)}/retweeted_by?${qs.toString()}`);
    const data = await response.json().catch(() => null) as { data?: Array<{ id: string }>; meta?: { next_token?: string } } | null;
    if (data?.data?.some((item) => item.id === token.account.providerAccountId)) {
      return { verified: true, evidence: { tweetId, providerAccountId: token.account.providerAccountId } };
    }
    paginationToken = data?.meta?.next_token;
    page += 1;
  } while (paginationToken && page < 20);

  if (paginationToken) throw Error("Incomplete X result");
  return { verified: false, reason: "The connected X account has not reposted the required post", evidence: { tweetId, providerAccountId: token.account.providerAccountId } };
}

export async function checkXTask(account: SocialAccount, task: { type: string; target: string; targetUrl: string | null }) {
  const token = { account, accessToken: decryptXToken(account.accessTokenEncrypted!) };
  const me = await (await xRequest(token.accessToken, "/users/me")).json() as { data?: { id?: string } };
  if (me.data?.id !== account.providerAccountId) throw Error("X_REAUTH");
  const raw = task.target.trim();
  const isFollow = task.type === "X_FOLLOW";
  if (isFollow && !/^(?:@?\w{1,15}|\d{16,20}|https:\/\/(?:www\.)?(?:x|twitter)\.com\/\w{1,15}\/?)$/i.test(raw))
    return { verified: false, reason: "The host must correct this X profile." };
  const target = isFollow ? extractXUsername(raw) : extractTweetId(raw);
  if (!target || (task.targetUrl && (isFollow ? extractXUsername(task.targetUrl) : extractTweetId(task.targetUrl))?.toLowerCase() !== target.toLowerCase()))
    return { verified: false, reason: "The host must correct this X target." };
  return isFollow ? verifyFollow(token, raw) : task.type === "X_LIKE" ? verifyLike(token, raw) : verifyRepost(token, raw);
}
