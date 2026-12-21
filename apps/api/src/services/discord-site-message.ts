import { defaultCover } from "./discord-site-cover.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { snowflake } from "./discord-giveaway.js";

const origin = "https://staging.ravenoracle.xyz";
export type Kind = "campaign" | "raffle";
export type Source = { kind: Kind; id: string; projectId: string; host: string; title: string;
  description: string; type: string; spots: string; endsAt: Date; network: string; requirements: string;
  coverFile?: string | null };
export class SitePostError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function sitePostConfig(e: typeof env = env) {
  const app = e.DISCORD_GIVEAWAY_APP_ID, token = e.DISCORD_BOT_TOKEN;
  const allowed = (e.DISCORD_GIVEAWAY_GUILDS ?? "").split(",").map(v => v.trim());
  const guild = e.DISCORD_SITE_GUILD_ID || (allowed.length === 1 ? allowed[0] : undefined);
  const channel = e.DISCORD_SITE_CHANNEL_ID, role = e.DISCORD_SITE_ROLE_ID;
  const projects = (e.DISCORD_SITE_PROJECT_IDS ?? "").split(",").map(v => v.trim().toLowerCase());
  if (e.RAVEN_STAGING_MODE !== "true" || e.WEB_ORIGIN !== origin || e.DISCORD_SITE_POSTS_ENABLED !== "true" ||
      Object.entries(e).some(([k, v]) => /^COLLAB_.*_ENABLED$/.test(k) && k !== "COLLAB_PLANNING_ENABLED" && v === "true") ||
      !app || !token || !guild || !channel || !role || role === guild || !allowed.includes(guild) ||
      (e.DISCORD_CLIENT_ID && e.DISCORD_CLIENT_ID !== app) || projects.some(id => !z.uuid().safeParse(id).success) ||
      ![app, guild, channel, role].every(id => snowflake.safeParse(id).success)) return null;
  const invite = e.DISCORD_SITE_INVITE_URL;
  if (!/^https:\/\/(?:discord\.gg\/|discord\.com\/invite\/)[A-Za-z0-9_-]{2,64}$/.test(invite)) return null;
  return { app, token, guild, channel, role, projects, invite, planning: e.COLLAB_PLANNING_ENABLED === "true" };
}
export type Config = NonNullable<ReturnType<typeof sitePostConfig>>;
const bits = z.string().regex(/^\d{1,24}$/);
const rolesSchema = z.array(z.object({ id: snowflake, permissions: bits, mentionable: z.boolean(), name: z.string() }));
const channelSchema = z.object({ id: snowflake, guild_id: snowflake, name: z.string(), type: z.number(),
  permission_overwrites: z.array(z.object({ id: snowflake, type: z.union([z.literal(0), z.literal(1)]), allow: bits, deny: bits })) });
const memberSchema = z.object({ roles: z.array(snowflake), user: z.object({ id: snowflake, bot: z.literal(true) }) });

export function destination(c: Config, channelBody: unknown, roleBody: unknown, memberBody: unknown) {
  const channel = channelSchema.parse(channelBody), roles = rolesSchema.parse(roleBody);
  const member = memberSchema.parse(memberBody);
  const target = roles.find(r => r.id === c.role);
  if (channel.id !== c.channel || channel.guild_id !== c.guild || ![0, 5].includes(channel.type) ||
      !target || member.user.id !== c.app || !roles.some(r => r.id === c.guild))
    throw new SitePostError(409, "Check the staging app, server, channel and role.");
  const assigned = new Set(member.roles);
  let effective = roles.filter(r => r.id === c.guild || assigned.has(r.id))
    .reduce((p, r) => p | BigInt(r.permissions), 0n);
  if (!(effective & 8n)) {
    // Discord applies everyone, union of matching role overwrites, then the bot's personal overwrite.
    const apply = (rows: typeof channel.permission_overwrites) => {
      const deny = rows.reduce((p, r) => p | BigInt(r.deny), 0n);
      const allow = rows.reduce((p, r) => p | BigInt(r.allow), 0n);
      effective = (effective & ~deny) | allow;
    };
    const rows = channel.permission_overwrites;
    apply(rows.filter(r => r.type === 0 && r.id === c.guild));
    apply(rows.filter(r => r.type === 0 && assigned.has(r.id) && r.id !== c.guild));
    apply(rows.filter(r => r.type === 1 && r.id === c.app));
    if ((effective & 19456n) !== 19456n)
      throw new SitePostError(409, "Raven needs View Channel, Send Messages and Embed Links in this channel.");
    if (!target.mentionable && !(effective & 131072n))
      throw new SitePostError(409, "The configured role is restricted. Ask a server manager to review mention permissions. Nothing sent.");
  }
  return { channelName: channel.name, roleName: target.name };
}

const base = "https://discord.com/api/v10";
function request(c: Config, path: string, payload?: unknown) {
  return fetch(base + path, { method: payload ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(6500),
    headers: { Authorization: "Bot " + c.token, "Content-Type": "application/json" },
    ...(payload ? { body: JSON.stringify(payload) } : {}) });
}
export async function inspectDestination(c: Config) {
  try {
    const get = async (path: string) => {
      const res = await request(c, path);
      if (!res.ok) throw new Error();
      return res.json();
    };
    const me = z.object({ id: snowflake, bot: z.boolean() }).parse(await get("/users/@me"));
    if (me?.id !== c.app || me.bot !== true) throw new SitePostError(409, "Wrong staging bot identity.");
    const guild = "/guilds/" + c.guild;
    const [ch, roles, member] = await Promise.all([
      get("/channels/" + c.channel), get(guild + "/roles"), get(guild + "/members/" + c.app),
    ]);
    return destination(c, ch, roles, member);
  } catch (e) {
    if (e instanceof SitePostError) throw e;
    throw new SitePostError(503, "Discord could not confirm the channel and role. Check bot access and try again.");
  }
}

const hash = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
// No user-controlled links, mentions or markdown in the notification.
const plain = (s: string, limit: number) => Array.from(s.replace(/(?:https?:\/\/|www\.)\S+/gi, "")
  .replace(/[@<>*_~`|\[\]\\\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim())
  .slice(0, limit).join("") || "See giveaway details";
export function message(c: Config, s: Source) {
  const url = origin + (s.kind === "raffle" ? "/raffle/" : "/collabs/campaigns/") + s.id;
  const field = (name: string, value: string, inline = true) => ({ name, value, inline });
  const image = s.coverFile && /^[a-f0-9]{64}\.(png|jpg|webp)$/.test(s.coverFile)
    ? "/api/discord/site-posts/covers/" + s.projectId + "/" + s.coverFile : defaultCover(s.id);
  const deadline = Math.floor(s.endsAt.getTime() / 1000);
  const embed = {
    author: { name: plain(s.host, 95) + "  ·  " + s.type },
    title: plain(s.title, 125), url, description: plain(s.description, 620), color: 0x62cdbb,
    fields: [
      field("Entry window", "Closes <t:" + deadline + ":R>"),
      field("On offer", s.spots + (s.kind === "raffle" ? (s.spots === "1" ? " spot" : " spots") : "")),
      field("Chain", plain(s.network, 90)),
      field("Before you enter", plain(s.requirements, 450), false),
    ],
    image: { url: origin + image },
    footer: { text: "Raven Oracle  ·  Staging test  ·  No mint rights" },
  };
  const link = (label: string, href: string) => ({ type: 2, style: 5, label, url: href });
  return {
    content: "<@&" + c.role + ">  ✦  A new omen from the Oracle. Entries are open.",
    allowed_mentions: { parse: [], roles: [c.role] }, embeds: [embed],
    // Discord embed footers are plain text. Keep navigation in a separate link row.
    components: [
      { type: 1, components: [link("Enter on Raven", url + "#join"), link("View details", url)] },
      { type: 1, components: [link("Raven Oracle", origin), link("X", "https://x.com/RavenOracle_"), link("Discord", c.invite)] },
    ],
    nonce: hash([c.app, s.kind, s.id]).slice(0, 24), enforce_nonce: true,
  };
}
export function preview(c: Config, source: Source, target: Awaited<ReturnType<typeof inspectDestination>>) {
  const payload = message(c, source);
  const digest = hash([c.guild, c.channel, target, source.projectId, payload]);
  return { ...target, digest, embed: payload.embeds[0]!, endsAt: source.endsAt.toISOString(),
    announcement: payload.content.slice(payload.content.indexOf(">") + 1).trim(),
    links: payload.components.map(row => row.components.map(({ label, url }) => ({ label, url }))) };
}
export async function send(c: Config, payload: ReturnType<typeof message>) {
  try {
    const response = await request(c, "/channels/" + c.channel + "/messages", payload);
    if ([400, 401, 403, 404, 429].includes(response.status))
      return { state: "REJECTED", messageId: null } as const;
    if (response.ok) {
      const body = z.object({ id: snowflake, channel_id: snowflake, author: z.object({ id: snowflake }) }).parse(await response.json());
      if (body.channel_id === c.channel && body.author.id === c.app)
        return { state: "SENT", messageId: String(body.id) } as const;
    }
  } catch { /* A timeout after dispatch cannot be safely retried. */ }
  return { state: "UNKNOWN", messageId: null } as const;
}
