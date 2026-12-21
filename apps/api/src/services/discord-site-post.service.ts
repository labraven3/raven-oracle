import { proveAuthority, checkAuthority } from "./collabs/discord-authority.js";
import { verifiedGiveaway, joinConfig } from "./discord-join-policy.js";
import { postCover } from "./discord-site-cover.js";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getProjectChains } from "./chain-config.service.js";
import { activeUser, ensureIndependentPartner, lockCommunity, membership } from "./collabs/workspace.service.js";
import { collabTermsHash } from "./collabs/partner-policy.js";
import { campaignIsOpen, MIN_MEMBERSHIP_DAYS, PROTECTED_POLICY } from "./collabs/protected-policy.js";
import { inspectDestination, message, preview, raffleRequirements, send, SitePostError, type Config, type Kind, type Source } from "./discord-site-message.js";

type Tx = Prisma.TransactionClient;
type Target = { projectId: string; kind: Kind; sourceId: string };
function reject(): never { throw new SitePostError(409, "This giveaway is not open for Discord posting."); }
function rules(json: Prisma.JsonValue) {
  return json && typeof json === "object" && !Array.isArray(json) ? json : {};
}
function posted(json: Prisma.JsonValue) {
  return Boolean(rules(rules(json).discordPromotion ?? null).messageId);
}

async function authorize(tx: Tx, c: Config, actor: string, projectId: string) {
  if (!c.projects.includes(projectId)) throw new SitePostError(403, "This project cannot post to this server.");
  await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId}::uuid FOR UPDATE`;
  const p = await tx.project.findFirst({ where: { id: projectId, status: "APPROVED", deletedAt: null },
    select: { name: true, category: true, submittedByUserId: true, collabWorkspace: { select: { projectId: true } } } });
  if (!p) reject();
  if (p.collabWorkspace) await membership(tx, projectId, actor, ["FOUNDER", "CM"]);
  else {
    await activeUser(tx, actor);
    if (p.submittedByUserId !== actor) throw new SitePostError(403, "Project ownership required.");
  }
  return p;
}

export async function listSitePosts(c: Config, actor: string, projectId: string) {
  return prisma.$transaction(async tx => {
    const p = await authorize(tx, c, actor, projectId);
    const now = new Date();
    const raffles = await tx.raffle.findMany({ where: { projectId, status: "ACTIVE", cancelledAt: null,
      ...(!p.collabWorkspace ? { createdByUserId: actor } : {}), startsAt: { lte: now }, endsAt: { gt: now } },
      select: { id: true, title: true, entryRules: true }, orderBy: { createdAt: "desc" }, take: 100 });
    const campaigns = c.planning && p.collabWorkspace && p.category === "NFT"
      ? await tx.protectedCollabCampaign.findMany({ where: {
        status: "OPEN", opensAt: { lte: now }, closesAt: { gt: now },
        agreement: { projectId, state: "RESERVED", collectorTerms: { equals: Prisma.DbNull },
          community: { discordGuildId: c.guild, revokedAt: null } },
      }, select: { id: true, agreement: { select: { communityName: true } } }, orderBy: { opensAt: "desc" }, take: 100 })
      : [];
    const items = [
      ...raffles.filter(r => !posted(r.entryRules)).map(r => ({ kind: "raffle", id: r.id, title: r.title })),
      ...campaigns.map(r => ({ kind: "campaign", id: r.id, title: p.name + " × " + r.agreement.communityName })),
    ];
    const history = await tx.discordSitePost.findMany({ where: { projectId, sourceId: { in: items.map(i => i.id) } } });
    return items.map(item => {
      const record = history.find(r => r.kind === item.kind && r.sourceId === item.id);
      return { ...item, state: record?.state ?? "READY" };
    });
  });
}

async function source(tx: Tx, c: Config, actor: string, target: Target, chain: string): Promise<Source> {
  const { projectId, kind, sourceId: id } = target;
  const p = await authorize(tx, c, actor, projectId);
  const common = { projectId, kind, id, host: p.name };
  if (kind === "raffle") {
    await tx.$queryRaw`SELECT id FROM "Raffle" WHERE id = ${id}::uuid AND "projectId" = ${projectId}::uuid FOR UPDATE`;
    const r = await tx.raffle.findFirst({ where: { id, projectId, status: "ACTIVE", cancelledAt: null },
      include: { tasks: { where: { isRequired: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
        select: { type: true, target: true, targetUrl: true } } } });
    if (!r || (!p.collabWorkspace && r.createdByUserId !== actor) || posted(r.entryRules) ||
        !campaignIsOpen(r.startsAt, r.endsAt, new Date())) reject();
    const config = rules(r.entryRules);
    const direct = verifiedGiveaway(config);
    if (direct && !joinConfig()) throw new SitePostError(409, "Discord entry is unavailable. Check staging OAuth and interaction settings.");
    const silent = true; // Staging never sends role notifications.
    const fcfs = config.raffleType === "FCFS";
    if (fcfs && await tx.raffleEntry.count({ where: { raffleId: id, status: { in: ["PENDING", "ELIGIBLE"] } } }) >= r.winnerCount) reject();
    return { ...common, direct, silent, title: r.title, description: ["Prize: " + r.prizeName, r.description].filter(Boolean).join(" · "),
      type: fcfs ? "First come, first served" : "Raffle", spots: String(r.winnerCount), endsAt: r.endsAt,
      network: chain, tasks: r.tasks, requirements: raffleRequirements(c, r.tasks, config.captchaRequired === true, direct) };
  }
  if (!c.planning || p.category !== "NFT" || !p.collabWorkspace) reject();
  const row = await tx.protectedCollabCampaign.findFirst({ where: { id, status: "OPEN",
    agreement: { projectId, state: "RESERVED", collectorTerms: { equals: Prisma.DbNull } } },
    include: { agreement: { include: { acceptance: true } } } });
  if (!row || !row.agreement.communityId || !campaignIsOpen(row.opensAt, row.closesAt, new Date())) reject();
  const a = row.agreement;
  const community = await lockCommunity(tx, row.agreement.communityId);
  await ensureIndependentPartner(tx, projectId, a.proposedById, community.representativeId);
  if (community.discordGuildId !== c.guild || a.acceptance?.acceptedById !== community.representativeId ||
      a.campaignPolicy !== PROTECTED_POLICY || row.policyVersion !== PROTECTED_POLICY ||
      row.termsHash !== a.acceptance.termsHash || row.termsHash !== collabTermsHash(a)) reject();
  return { ...common, silent: true, title: p.name + " × " + a.communityName, type: "Whitelist campaign",
    description: "Register interest for " + a.communityName + ". Registration does not guarantee a spot.",
    spots: a.gtd + " GTD · " + a.fcfs + " FCFS", endsAt: row.closesAt, network: a.mintChain ?? chain,
    requirements: [
      { label: "Link your Discord account" },
      { label: "Joined this server at least " + MIN_MEMBERSHIP_DAYS + " days before opening" },
      { label: "Project team, proposer and partner representative excluded" },
    ] };
}

// Only the committed claim holder may make the remote write. A crash leaves PENDING for manual reconciliation.
export async function sitePost(c: Config, actor: string, target: Target, confirmation?: string) {
  const { kind, sourceId, projectId } = target;
  const key = { kind_sourceId: { kind, sourceId } };
  const review = async (tx: Tx, network: string) => {
    const s = await source(tx, c, actor, target, network);
    const existing = await tx.discordSitePost.findUnique({ where: key });
    if (existing && existing.state !== "REJECTED") {
      if (existing.state === "SENT") return { state: "SENT" as const };
      throw new SitePostError(409, "Delivery is pending or unconfirmed. Check the channel before contacting the operator.");
    }
    return { state: "READY" as const, s };
  };
  const initial = await prisma.$transaction(tx => review(tx, ""));
  if (initial.state === "SENT") return initial;
  const partner = kind === "campaign" ? (await prisma.protectedCollabCampaign.findFirstOrThrow({
    where: { id: sourceId, agreement: { projectId } }, select: { agreement: { select: { community: true } } },
  })).agreement.community : null;
  if (kind === "campaign" && !partner) reject();
  const proof = partner && await proveAuthority(partner.representativeId, partner.discordGuildId);
  const [destination, chains] = await Promise.all([inspectDestination(c, true), getProjectChains([projectId])]);
  const network = chains[0]?.chainName || "Not specified";
  const claim = await prisma.$transaction(async tx => {
    const current = await review(tx, network);
    if (current.state === "SENT") return current;
    if (proof && partner) {
      const locked = await lockCommunity(tx, partner.id);
      await checkAuthority(tx, proof, locked);
      if (!await tx.protectedCollabCampaign.count({ where: { id: sourceId, agreement: { communityId: partner.id, projectId } } })) reject();
    }
    // Resolve artwork under the project lock only on the final review. Keep
    // image bytes out of the preview JSON, audit log and remote POST body.
    const artwork = await tx.project.findUniqueOrThrow({ where: { id: projectId },
      select: { bannerUrl: true, logoUrl: true } });
    const cover = postCover(current.s.id, projectId, artwork);
    const data = preview(c, current.s, destination, cover);
    if (confirmation === undefined) return { state: "PREVIEW" as const, ...data };
    if (confirmation !== data.digest) throw new SitePostError(409, "Giveaway or destination changed. Review the new preview.");
    const fields = { actorId: actor, guildId: c.guild, channelId: c.channel, roleId: c.role,
      digest: data.digest, state: "PENDING" };
    await tx.discordSitePost.upsert({ where: key, create: { ...target, ...fields }, update: fields });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "ADMIN_ACTION", entityType: "DiscordSitePost",
      entityId: sourceId, summary: "Discord giveaway post requested", metadata: { projectId, kind, ...fields } } });
    return { state: "CLAIMED" as const, payload: message(c, current.s, cover), cover };
  });
  if (claim.state !== "CLAIMED") return claim;
  const { media, ...result } = await send(c, claim.payload, claim.cover);
  await prisma.$transaction(async tx => {
    await tx.discordSitePost.update({ where: key, data: result });
    await tx.auditLog.create({ data: { actorUserId: actor, action: "ADMIN_ACTION", entityType: "DiscordSitePost",
      entityId: sourceId, summary: "Discord giveaway delivery " + result.state, metadata: { kind, projectId, ...result, media } } });
  });
  if (result.state === "REJECTED") throw new SitePostError(502, "Discord rejected the post. Check channel permissions or rate limits and preview again.");
  if (result.state === "UNKNOWN") throw new SitePostError(502, "Delivery unconfirmed. Check Discord. Further sends are blocked.");
  return { state: "SENT" as const, messageId: result.messageId, media };
}
