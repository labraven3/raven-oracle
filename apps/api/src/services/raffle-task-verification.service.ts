import type { SocialAccount, RaffleTask } from "@prisma/client";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { decrypt } from "./discord-oauth.service.js";
import { joinConfig, verifiedGiveaway } from "./discord-join-policy.js";
import { checkXTask } from "./raffle-x-task-verification.service.js";
import { snowflake } from "./discord-giveaway.js";

export class NeedAuth extends Error {
  constructor(public provider: "discord" | "x") {
    super(provider === "discord" ? "Connect or renew Discord." : "Connect or renew X.");
  }
}
type Task = Pick<RaffleTask, "type" | "target" | "targetUrl" | "id">;
const api = "https://discord.com/api/v10";
async function discord(path: string, authorization: string) {
  return fetch(api + path, { headers: { Authorization: authorization }, redirect: "error",
    signal: AbortSignal.timeout(4500) });
}
export function validAccount(account: SocialAccount | undefined, provider: "discord" | "x"): asserts account is SocialAccount {
  if (!account?.isActive || account.disconnectedAt || !account.accessTokenEncrypted ||
      !account.tokenExpiresAt || account.tokenExpiresAt.getTime() <= Date.now()) throw new NeedAuth(provider);
}

// A saved profile is not proof of a current grant. Verify issuer, subject,
// scope and expiry against Discord before using the bot's membership view.
export async function discordGrant(account: SocialAccount) {
  validAccount(account, "discord");
  let access: string;
  try { access = decrypt(account.accessTokenEncrypted!); } catch { throw new NeedAuth("discord"); }
  const response = await discord("/oauth2/@me", "Bearer " + access);
  if (response.status === 401 || response.status === 403) throw new NeedAuth("discord");
  if (!response.ok) throw Error("Discord is unavailable");
  const grant = await response.json() as { user?: { id: string }; application?: { id: string }; scopes?: string[]; expires?: string };
  if (!env.DISCORD_CLIENT_ID || grant.application?.id !== env.DISCORD_CLIENT_ID ||
      grant.user?.id !== account.providerAccountId || !(Date.parse(grant.expires ?? "") > Date.now()) ||
      !Array.isArray(grant.scopes) || !grant.scopes.includes("identify") || !grant.scopes.includes("guilds"))
    throw new NeedAuth("discord");
}
async function guildFor(task: Task) {
  const target = task.target.trim();
  if (snowflake.safeParse(target).success) return target;
  const code = /^https:\/\/(?:discord\.gg\/|discord\.com\/invite\/)([A-Za-z0-9_-]{2,64})$/.exec(target)?.[1];
  if (!code) return null;
  const invite = await fetch(api + "/invites/" + code, { redirect: "error", signal: AbortSignal.timeout(4500) });
  if (!invite.ok) return null;
  const body = await invite.json() as { guild?: { id: string } };
  return snowflake.safeParse(body.guild?.id).data ?? null;
}
export async function checkRequirements(tasks: Task[], account: SocialAccount, x?: SocialAccount) {
  await discordGrant(account);
  const config = joinConfig();
  if (!config) throw Error("Discord entry disabled");
  const missing: string[] = [];
  const required = new Set(tasks.map(t => t.type));
  if (env.X_GIVEAWAY_NONMETERED_READS === "true" && tasks.some(t => t.type !== "DISCORD_JOIN")) {
    validAccount(x, "x");
    const scopes = x.grantedScopes?.split(/\s+/) ?? [];
    if (!["users.read", "tweet.read", ...(required.has("X_FOLLOW") ? ["follows.read"] : []),
      ...(required.has("X_LIKE") ? ["like.read"] : [])].every(s => scopes.includes(s))) throw new NeedAuth("x");
  }
  for (const task of tasks) {
    if (task.type === "DISCORD_JOIN") {
      const guild = await guildFor(task);
      if (!guild || guild !== config.guild) {
        missing.push("The host must set a verifiable Discord server or invite.");
        continue;
      }
      const member = await discord("/guilds/" + guild + "/members/" + account.providerAccountId, "Bot " + config.token);
      if (member.status === 404) { missing.push("Join Discord server " + guild + "."); continue; }
      if (!member.ok) throw Error("Cannot confirm server membership");
      const m = await member.json() as { user?: { id: string; bot?: boolean }; pending?: boolean };
      if (m.user?.id !== account.providerAccountId || m.user.bot) throw Error("Unexpected Discord member");
      if (m.pending) missing.push("Finish Discord membership screening in " + guild + ".");
      continue;
    }
    const label = { X_FOLLOW: "Follow", X_REPOST: "Repost", X_LIKE: "Like" }[task.type];
    const target = task.target.replace(/^https:\/\/(?:www\.)?(x|twitter)\.com\//i, "").replace(/[^a-zA-Z0-9_/]/g, "").slice(0,55);
    if (env.X_GIVEAWAY_NONMETERED_READS !== "true") {
      missing.push("X verification unavailable on staging (" + label + " " + target + ").");
      continue;
    }
    try {
      const result = await checkXTask(x!, task);
      if (!result.verified) missing.push(label + " " + target + " on X. " + (result.reason ?? ""));
    } catch (error) {
      if (error instanceof Error && error.message === "X_REAUTH") throw new NeedAuth("x");
      throw error;
    }
  }
  return missing;
}

export async function verifyRaffleTask(taskId: string, entryId: string, userId: string) {
  const entry = await prisma.raffleEntry.findFirst({ where: { id: entryId, userId }, include: { raffle: true } });
  if (!entry || verifiedGiveaway(entry.raffle.entryRules) || entry.raffle.status !== "ACTIVE" ||
      entry.raffle.endsAt <= new Date() || entry.raffle.startsAt > new Date() ||
      !["PENDING", "INELIGIBLE"].includes(entry.status)) return { verified: false, reason: "Entry unavailable." };
  const task = await prisma.raffleTask.findFirstOrThrow({ where: { id: taskId, raffleId: entry.raffleId } });
  const accounts = await prisma.socialAccount.findMany({ where: { userId, isActive: true }, orderBy: { updatedAt: "desc" } });
  const d = accounts.find(a => a.provider === "DISCORD");
  try {
    validAccount(d, "discord");
    const missing = await checkRequirements([task], d, accounts.find(a => a.provider === "X"));
    if (missing.length) return { verified: false, reason: missing.join(" ") };
  } catch (e) {
    return { verified: false, reason: e instanceof NeedAuth ? e.message : "Provider verification unavailable. Retry later." };
  }
  const proof = { status: "VERIFIED" as const, verifiedAt: new Date(), failureReason: null, evidence: { method: "provider_v1" } };
  await prisma.raffleTaskVerification.upsert({
    where: { raffleTaskId_entryId: { raffleTaskId: taskId, entryId } },
    create: { raffleTaskId: taskId, entryId, userId, ...proof }, update: proof,
  });
  return { verified: true };
}
