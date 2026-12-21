import { randomBytes } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { commitment, entryIssue, ranking, terms, type Request } from "./discord-giveaway.js";

export function reply(content: string, privateReply = true, buttonsFor?: string) {
  content = (privateReply ? "" : "TEST · ") + content.replace(/<@&?(\d+)>/g, "[$1]").replace(/@(everyone|here)/gi, "$1");
  if (content.length > 2000) throw new Error("Discord response exceeded message limit");
  return { type: 4, data: { content, allowed_mentions: { parse: [], roles: [], users: [], replied_user: false },
    ...(privateReply ? { flags: 64 } : {}),
    ...(buttonsFor ? { components: [{ type: 1, components: [
      { type: 2, style: 1, label: "Enter giveaway", custom_id: "raven:enter:" + buttonsFor },
      { type: 2, style: 2, label: "Results & proof", custom_id: "raven:proof:" + buttonsFor },
    ] }] } : {}),
  } };
}
const plain = (s: string) => s.replace(/[\\*_~|[\]()#]/g, "\\$&");
const code = (s: string) => "`" + s + "`";
const time = (d: Date) => "<t:" + Math.floor(d.getTime() / 1000) + ":F>";
const unavailable = "Draw integrity check failed. Ask the staging operator to investigate.";
const capacity = 1000;

// Called only after signature, server, command and manager checks. The clock is server-side.
export function executeGiveaway(r: Request, clock: () => Date = () => new Date()) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
    const accepted = await tx.discordGiveawayRequest.createMany({ data: [{ id: r.id }], skipDuplicates: true });
    if (!accepted.count) return reply("This interaction has already been processed.");
    const a = r.action;
    if (a.kind === "create") {
      const createdAt = clock(), seed = randomBytes(32).toString("hex");
      const g = { id: r.id, applicationId: r.app, guildId: r.guild, channelId: r.channel,
        hostId: r.user, prize: a.prize, winners: a.winners, minDays: a.days, requiredRoleId: a.role ?? null,
        createdAt, endsAt: new Date(createdAt.getTime() + a.minutes * 60000) };
      const hash = commitment(g, seed);
      await tx.discordGiveaway.create({ data: { ...g, seed, commitment: hash } });
      await tx.discordGiveawayRequest.deleteMany({ where: { receivedAt: { lt: new Date(Date.now() - 86400000) } } });
      return reply([
        "**Raven giveaway · staging test** — " + plain(g.prize),
        "ID " + code(g.id) + " · Host <@" + g.hostId + "> · Up to " + g.winners + " winners",
        "Closes " + time(g.endsAt) + ". A server manager runs /giveaway end after closing.",
        g.requiredRoleId ? "Required at entry: <@&" + g.requiredRoleId + ">" : "No role required.",
        g.minDays ? "Membership at opening: at least " + g.minDays + " days." : "No minimum membership age.",
        "One entry per Discord account. Host excluded. First 1,000 entries. No mint or allowlist rights.",
        "Commitment " + code(hash),
      ].join("\n"), false, g.id);
    }

    // Serialize entries, closing and replacements on the same scoped row.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "DiscordGiveaway" WHERE id = ${a.id} AND "guildId" = ${r.guild}
        AND "channelId" = ${r.channel} AND "applicationId" = ${r.app} FOR UPDATE`;
    if (!locked.length) return reply("Giveaway not found in this channel.");
    const g = await tx.discordGiveaway.findUniqueOrThrow({ where: { id: a.id } });
    if (commitment(g, g.seed) !== g.commitment) return reply(unavailable);
    const now = clock(), giveawayId = g.id;
    const who = { giveawayId, userId: r.user };
    if (a.kind === "enter") {
      const prior = await tx.discordGiveawayEntry.findUnique({ where: { giveawayId_userId: who } });
      if (prior) return reply("Already entered. Your ticket is " + code(prior.ticket));
      if (g.endedAt) return reply("Entries have closed.");
      const problem = entryIssue(g, r, now);
      if (problem) return reply(problem);
      if (await tx.discordGiveawayEntry.count({ where: { giveawayId } }) >= capacity)
        return reply("This giveaway is full.");
      const ticket = randomBytes(16).toString("hex");
      await tx.discordGiveawayEntry.create({ data: { ...who, ticket, enteredAt: now } });
      return reply("Entered " + code(g.id) + ". Save your private ticket " + code(ticket) + " to check the draw.");
    }
    if (a.kind === "end" && g.endedAt) return reply("Already drawn. Use /giveaway proof.");
    if (!g.endedAt && (now < g.endsAt || a.kind !== "end"))
      return reply(now < g.endsAt ? "Entries close " + time(g.endsAt) + "." : "Closed. Waiting for a manager to run /giveaway end.");

    const entries = await tx.discordGiveawayEntry.findMany({ where: { giveawayId }, take: capacity + 1 });
    if (entries.length > capacity || entries.some(e => e.userId === g.hostId || e.enteredAt < g.createdAt || e.enteredAt >= g.endsAt))
      return reply(unavailable);
    const owners = new Map(entries.map(e => [e.ticket, e.userId]));
    const { snapshot, ordered, tickets } = ranking(g, g.seed, [...owners.keys()]);
    const initial = ordered.slice(0, g.winners);
    const winners = initial.map(t => "<@" + owners.get(t) + "> " + code(t)).join("\n") || "No entries.";
    const receipt = ["Draw " + code(g.id) + " · " + entries.length + " entries",
      "Seed " + code(g.seed), "Commitment " + code(g.commitment), "Snapshot " + code(snapshot)];
    if (a.kind === "end") {
      await tx.discordGiveaway.update({ where: { id: g.id }, data: { endedAt: now, endedBy: r.user, snapshotHash: snapshot } });
      return reply(["**Raven staging results** · Drawn by <@" + r.user + ">", ...receipt,
        winners, "Use /giveaway proof for terms, tickets and any replacements."].join("\n"), false);
    }
    if (snapshot !== g.snapshotHash) return reply(unavailable);
    const changes = await tx.discordGiveawayReroll.findMany({ where: { giveawayId }, orderBy: { ordinal: "asc" } });
    const original = initial.map(t => owners.get(t)!);
    if (changes.some((c, i) => c.ordinal !== i + 1 || !original.includes(c.priorId) ||
        c.nextId !== owners.get(ordered[g.winners + i]!))) return reply(unavailable);
    const changeText = (c: { ordinal: number; nextId: string; priorId: string; actorId: string; reason: string }) =>
      ["**Raven staging reroll #" + c.ordinal + "** · " + code(g.id),
        "<@" + c.priorId + "> → <@" + c.nextId + "> " + code(ordered[g.winners + c.ordinal - 1]!),
        "By <@" + c.actorId + "> · " + plain(c.reason), "Snapshot " + code(snapshot)].join("\n");
    if (a.kind === "reroll") {
      if (!original.includes(a.winner) || changes.some(c => c.priorId === a.winner))
        return reply("Only an original winner can be replaced, once.");
      const next = ordered[g.winners + changes.length];
      if (!next) return reply("No unused alternates.");
      const change = await tx.discordGiveawayReroll.create({ data: {
        giveawayId, ordinal: changes.length + 1, priorId: a.winner, nextId: owners.get(next)!,
        actorId: r.user, createdAt: now, reason: a.reason,
      } });
      return reply(changeText(change), false);
    }
    const pages = Math.ceil(tickets.length / 40);
    if (a.page !== undefined) {
      if (a.page <= pages) return reply("Tickets " + a.page + "/" + pages + " · " + code(snapshot) + "\n" +
        tickets.slice((a.page - 1) * 40, a.page * 40).join("\n"));
      const change = changes[a.page - pages - 1];
      return reply(change ? changeText(change) : "No such proof page.");
    }
    const replacements = new Map(changes.map(c => [c.priorId, c.nextId]));
    return reply([...receipt, "Terms " + code(JSON.stringify(terms(g))), "Original winners", winners,
      "Current: " + (original.map(id => "<@" + (replacements.get(id) ?? id) + ">").join(" ") || "none"),
      "Ticket pages: " + pages + ". Reroll records: " + changes.length + " (after ticket pages)."].join("\n"));
  }, { maxWait: 350, timeout: 1750 });
}
