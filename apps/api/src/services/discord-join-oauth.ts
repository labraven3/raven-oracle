import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { verifyAuthToken } from "./auth.service.js";
import { intentPath, issueIntent, readIntent, joinConfig } from "./discord-join-policy.js";

export type JoinState = { ticket: string; provider: "discord" | "x" };
export type BrowserBinding = { cookie: string | undefined; session: string | null };
const name = "__Host-raven-join";
const fingerprint = (state: string) => createHash("sha256").update(state).digest("hex");
const options = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" };
const cookie = (req: Request, key: string) => req.headers.cookie?.split(";").map(v => v.trim())
  .find(v => v.startsWith(key + "="))?.slice(key.length + 1);

export async function browserBinding(req: Request): Promise<BrowserBinding> {
  const raw = cookie(req, "raven_token");
  const session = raw ? await verifyAuthToken(raw, "user").catch(() => null) : null;
  return { cookie: cookie(req, name), session: session?.id ?? null };
}
export function bindBrowser(res: Response, url: string) {
  const state = new URL(url).searchParams.get("state");
  if (!state) throw Error("Missing state");
  res.cookie(name, fingerprint(state), { ...options, maxAge: 600000 });
}
export function clearBinding(res: Response) { res.clearCookie(name, options); }
export async function redeemState(state: string, data: { userId: string | null; join?: JoinState },
  provider: JoinState["provider"], browser?: BrowserBinding) {
  if (!data.join) return null;
  if (!joinConfig() || data.join.provider !== provider || browser?.cookie !== fingerprint(state) ||
      browser.session !== data.userId || (provider === "x" && !data.userId)) throw Error("Return to the original browser and retry.");
  const intent = readIntent(data.join.ticket);
  const nonce = await prisma.discordGiveawayRequest.createMany({
    data: [{ id: "oauth:" + fingerprint(state) }], skipDuplicates: true,
  });
  if (!nonce.count) throw Error("Join callback already used.");
  if (provider === "x" && (!intent.discord || !await prisma.socialAccount.findFirst({
    where: { userId: data.userId!, providerAccountId: intent.discord, provider: "DISCORD", isActive: true },
  }))) throw Error("Discord connection changed. Retry from Discord.");
  return intent;
}

export function resumePath(ticket: string, discord: string) {
  const prior = readIntent(ticket);
  if (prior.discord && prior.discord !== discord) throw Error("Use the Discord account that clicked Join Giveaway.");
  return intentPath(issueIntent(prior.raffle, discord));
}

// Match a provider subject, never email or username. An update must not
// transfer an existing provider identity to a racing signup.
export async function saveOAuthIdentity(input: {
  provider: "X" | "DISCORD"; subject: string; userId: string | null; username: string | null;
  name: string | null; avatar: string | null; access: string; refresh: string | null;
  expires: Date | null; scopes: string | null; join: boolean;
}) {
  return prisma.$transaction(async tx => {
    const unique = { provider: input.provider, providerAccountId: input.subject };
    const existing = await tx.socialAccount.findUnique({ where: { provider_providerAccountId: unique } });
    if (existing && input.userId && existing.userId !== input.userId)
      throw Error("This social account is connected to another Raven account.");
    // Pre-OAuth profile imports are not login credentials. Link from a
    // verified Raven session first, even if the provider subject matches.
    if (existing && !existing.accessTokenEncrypted && !input.userId)
      throw Error("Sign in to the existing Raven account first.");
    const owner = existing?.userId ?? input.userId;
    const user = owner ? await tx.user.findUniqueOrThrow({ where: { id: owner } }) :
      await tx.user.create({ data: { status: "ACTIVE", username: input.username &&
        !await tx.user.findUnique({ where: { username: input.username } }) ? input.username : null,
        displayName: input.name ?? input.username, avatarUrl: input.avatar } });
    if (user.deletedAt || user.status === "BANNED" || user.status === "DELETED" ||
        (input.join && user.status !== "ACTIVE")) throw Error("Account unavailable.");
    const values = { providerUsername: input.username, displayName: input.name, avatarUrl: input.avatar,
      accessTokenEncrypted: input.access, tokenExpiresAt: input.expires, isActive: true,
      grantedScopes: input.scopes, disconnectedAt: null };
    const select = { id: true, userId: true, provider: true, providerAccountId: true, providerUsername: true,
      displayName: true, avatarUrl: true, isActive: true, connectedAt: true };
    const account = existing ? await tx.socialAccount.update({
      where: { id: existing.id, userId: user.id }, select,
      data: { ...values, ...(input.refresh ? { refreshTokenEncrypted: input.refresh } : {}) },
    }) : await tx.socialAccount.create({ data: { ...unique, ...values, userId: user.id,
      refreshTokenEncrypted: input.refresh }, select });
    return { user, account };
  });
}
