import { createHash } from "node:crypto";
import { z } from "zod";

export const snowflake = z.string().regex(/^[1-9][0-9]{16,19}$/);
const idOption = { type: 3, name: "id", description: "Giveaway ID shown on the post", required: true };
export const command = {
  type: 1, name: "giveaway", description: "Run Raven giveaways in this server",
  options: [
    { type: 1, name: "create", description: "Post a giveaway in this channel (Manage Server)", options: [
      { type: 3, name: "prize", description: "Prize description, plain text", required: true, max_length: 120 },
      { type: 4, name: "minutes", description: "Entry duration in minutes", required: true, min_value: 1, max_value: 10080 },
      { type: 4, name: "winners", description: "Number of winners, default 1", min_value: 1, max_value: 10 },
      { type: 8, name: "role", description: "Optional role required at entry" },
      { type: 4, name: "days", description: "Minimum days in this server before the giveaway opened", min_value: 0, max_value: 365 },
    ] },
    { type: 1, name: "enter", description: "Enter once in the original channel", options: [idOption] },
    { type: 1, name: "end", description: "Draw after the posted deadline (Manage Server)", options: [idOption] },
    { type: 1, name: "reroll", description: "Replace one original winner with the next alternate (Manage Server)", options: [
      idOption,
      { type: 3, name: "winner", description: "Original winner's Discord user ID", required: true },
      { type: 3, name: "reason", description: "Public reason for replacement", min_length: 5, max_length: 160, required: true },
    ] },
    { type: 1, name: "proof", description: "Check the result and anonymous tickets in the original channel", options: [
      idOption, { type: 4, name: "page", description: "Ticket or reroll page, omit for summary", min_value: 1, max_value: 35 },
    ] },
  ],
};

const plain = z.string().trim().regex(/^[^@<>\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069\x60]+$/);
const action = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("create"), prize: plain.min(1).max(120),
    minutes: z.int().min(1).max(10080), winners: z.int().min(1).max(10).default(1),
    role: snowflake.optional(), days: z.int().min(0).max(365).default(0) }),
  z.strictObject({ kind: z.literal("enter"), id: snowflake }),
  z.strictObject({ kind: z.literal("end"), id: snowflake }),
  z.strictObject({ kind: z.literal("reroll"), id: snowflake, winner: snowflake, reason: plain.min(5).max(160) }),
  z.strictObject({ kind: z.literal("proof"), id: snowflake, page: z.int().min(1).max(35).optional() }),
]);
const bits = z.string().regex(/^[0-9]{1,22}$/);
export const guildEvent = z.object({
  id: snowflake, application_id: snowflake, guild_id: snowflake, channel_id: snowflake,
  authorizing_integration_owners: z.object({ "0": snowflake }),
  app_permissions: bits, type: z.number(), data: z.unknown(),
  channel: z.object({ type: z.union([z.literal(0), z.literal(5)]) }),
  member: z.object({ user: z.object({ id: snowflake, bot: z.boolean().optional(), system: z.boolean().optional() }),
    roles: z.array(snowflake), joined_at: z.string().nullable(), permissions: bits, pending: z.boolean().optional() }),
});
const slash = z.object({
  type: z.literal(1), name: z.literal("giveaway"), guild_id: snowflake.optional(),
  options: z.array(z.object({ type: z.literal(1), name: z.string(),
    options: z.array(z.object({ name: z.string(), type: z.number(), value: z.union([z.string(), z.number()]) })),
  })).length(1),
});
const button = z.object({ component_type: z.literal(2), custom_id: z.string() });

export type Request = {
  id: string; app: string; guild: string; channel: string; user: string;
  roles: string[]; joinedAt: number; action: z.infer<typeof action>;
};

export function parseRequest(body: unknown, app: string, guilds: readonly string[]): Request | string {
  const envelope = guildEvent.safeParse(body);
  if (!envelope.success) return "Use a server text channel with Raven installed.";
  const e = envelope.data, m = e.member;
  if (e.application_id !== app || e.authorizing_integration_owners["0"] !== e.guild_id || !guilds.includes(e.guild_id))
    return "Giveaways are unavailable in this server.";
  if (m.user.bot || m.user.system || m.pending) return "Bots and members with pending screening cannot participate.";
  if ((BigInt(e.app_permissions) & 3072n) !== 3072n) return "Raven needs View Channel and Send Messages here.";
  const bad = "Invalid giveaway. Check the ID and options. Use plain text without mentions or code blocks.";
  let input: unknown;
  if (e.type === 2) {
    const parsed = slash.safeParse(e.data);
    if (!parsed.success || (parsed.data.guild_id && parsed.data.guild_id !== e.guild_id)) return bad;
    const sub = parsed.data.options[0]!;
    const specs = command.options.find(o => o.name === sub.name);
    if (!specs || new Set(sub.options.map(o => o.name)).size !== sub.options.length ||
        sub.options.some(o => !specs.options.some(spec => spec.name === o.name && spec.type === o.type))) return bad;
    input = { kind: sub.name, ...Object.fromEntries(sub.options.map(o => [o.name, o.value])) };
  } else if (e.type === 3) {
    const parsed = button.safeParse(e.data);
    if (!parsed.success) return bad;
    const match = /^raven:(enter|proof):([0-9]+)$/.exec(parsed.data.custom_id);
    if (!match) return bad;
    input = { kind: match[1], id: match[2] };
  } else return bad;
  const parsed = action.safeParse(input);
  if (!parsed.success) return bad;
  const a = parsed.data;
  if (a.kind === "create" && a.role === e.guild_id) return "Choose a role other than @everyone.";
  if (a.kind !== "enter" && a.kind !== "proof" && !(BigInt(m.permissions) & (8n | 32n)))
    return "Manage Server is required for this command.";
  return { id: e.id, app, guild: e.guild_id, channel: e.channel_id, user: m.user.id,
    roles: m.roles, joinedAt: Date.parse(m.joined_at ?? ""), action: a };
}

export type Terms = {
  id: string; applicationId: string; guildId: string; channelId: string; hostId: string; prize: string;
  createdAt: Date; endsAt: Date; winners: number; requiredRoleId: string | null; minDays: number;
};
export function entryIssue(g: Terms, r: Request, now: Date): string | null {
  if (now >= g.endsAt) return "Entries have closed.";
  if (r.user === g.hostId) return "The host cannot enter their own giveaway.";
  if (g.requiredRoleId && !r.roles.includes(g.requiredRoleId)) return "You need the required role to enter.";
  if (!Number.isFinite(r.joinedAt) || r.joinedAt > now.getTime()) return "Discord membership date unavailable.";
  if (g.minDays > 0 && r.joinedAt > g.createdAt.getTime() - g.minDays * 86400000)
    return "You joined too recently for this giveaway.";
  return null;
}

export function terms(g: Terms) {
  return ["raven-v1", g.applicationId, g.guildId, g.channelId, g.id, g.hostId, g.prize,
    g.createdAt.toISOString(), g.endsAt.toISOString(), g.winners, g.requiredRoleId, g.minDays];
}
const hash = (values: unknown[]) => createHash("sha256").update(JSON.stringify(values)).digest("hex");
export const commitment = (g: Terms, seed: string) => hash([...terms(g), seed]);
export function ranking(g: Terms, seed: string, entries: readonly string[]) {
  const tickets = [...entries].sort();
  const snapshot = hash([commitment(g, seed), tickets]);
  const ordered = tickets.map(ticket => ({ ticket, score: hash([seed, snapshot, ticket]) }))
    .sort((a, b) => a.score < b.score ? -1 : a.score > b.score ? 1 : a.ticket < b.ticket ? -1 : a.ticket > b.ticket ? 1 : 0)
    .map(row => row.ticket);
  return { tickets, snapshot, ordered };
}
