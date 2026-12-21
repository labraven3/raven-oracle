import type { PostCover } from "./discord-site-cover.js";
import { createHash } from "node:crypto";
import { z } from "zod";
import { env } from "../config/env.js";
import { snowflake } from "./discord-giveaway.js";

const origin = "https://staging.ravenoracle.xyz";
export type Kind = "campaign" | "raffle";
type Requirement = { label: string; url?: string };
type Task = { type: "X_FOLLOW" | "X_LIKE" | "X_REPOST" | "DISCORD_JOIN"; target: string; targetUrl: string | null };
const ravenX = "https://x.com/RavenOracle_";
export type Source = { kind: Kind; id: string; projectId: string; host: string; title: string;
  description: string; type: string; spots: string; endsAt: Date; network: string; requirements: Requirement[];
  direct?: boolean; silent?: boolean; tasks?: Task[] };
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

export function destination(c: Config, channelBody: unknown, roleBody: unknown, memberBody: unknown, silent = false) {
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
    if (!(effective & 32768n))
      throw new SitePostError(409, "The bot needs Attach Files in this channel for the giveaway cover. Nothing sent.");
    if (!silent && !target.mentionable && !(effective & 131072n))
      throw new SitePostError(409, "The configured role is restricted. Ask a server manager to review mention permissions. Nothing sent.");
  }
  return { channelName: channel.name, roleName: target.name };
}

const base = "https://discord.com/api/v10";
function request(c: Config, path: string, body?: FormData) {
  // Fetch sets the multipart boundary, including for the binary file part.
  return fetch(base + path, { method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(body ? 15000 : 6500),
    headers: { Authorization: "Bot " + c.token }, ...(body ? { body } : {}) });
}
export async function inspectDestination(c: Config, silent = false) {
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
    return destination(c, ch, roles, member, silent);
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
// Only link curated destinations when the required task actually points there.
// A role mention identifies the audience, never a new eligibility condition.
export function raffleRequirements(c: Config, tasks: Task[], captcha: boolean, direct = false): Requirement[] {
  const rows: Requirement[] = [{ label: direct && !tasks.some(t => t.type.startsWith("X_")) ? "Link Discord to your Raven account" : "Link X and Discord to your Raven account" }];
  if (captcha) rows.push({ label: "Complete the captcha" });
  const labels = { X_FOLLOW: "Follow on X", X_LIKE: "Like on X", X_REPOST: "Repost on X", DISCORD_JOIN: "Join Discord" };
  const isRaven = (s: string) => /^(?:@?|https:\/\/(?:www\.)?(?:x|twitter)\.com\/)RavenOracle_\/?$/i.test(s);
  for (const task of tasks) {
    const target = task.target.trim(), url = task.targetUrl?.trim();
    if (task.type === "X_FOLLOW" && isRaven(target) && (!url || isRaven(url))) {
      rows.push({ label: "Follow @RavenOracle_ on X", url: ravenX });
    } else if (task.type === "DISCORD_JOIN" && (target === c.guild || target === c.invite) && (!url || url === c.invite)) {
      rows.push({ label: "Join Discord", url: c.invite });
    } else {
      rows.push({ label: labels[task.type] + " via the giveaway page" });
    }
  }
  return rows;
}

function communityLinks(c: Config, rows: Requirement[]) {
  // Keep Raven's resources available without claiming every project requires both tasks.
  return [{ label: "Raven on X", url: ravenX }, { label: "Raven Discord", url: c.invite }]
    .filter(link => !rows.some(row => row.url === link.url));
}

function requirementsField(c: Config, rows: Requirement[]) {
  const render = (r: Requirement) => r.url ? "[" + r.label + "](" + r.url + ")" : r.label;
  const links = communityLinks(c, rows);
  const value = rows.map(r => "• " + render(r)).join("\n") +
    (links.length ? "\n\nOptional · " + links.map(render).join(" · ") : "");
  if (!value || value.length > 1024)
    throw new SitePostError(409, "The requirement list does not fit in a Discord post. Nothing sent.");
  return value;
}

export function message(c: Config, s: Source, cover: PostCover) {
  const url = origin + (s.kind === "raffle" ? "/raffles/" : "/collabs/campaigns/") + s.id;
  const field = (name: string, value: string, inline = true) => ({ name, value, inline });
  const deadline = Math.floor(s.endsAt.getTime() / 1000);
  const embed = {
    author: { name: "Hosted by " + plain(s.host, 95) },
    title: plain(s.title, 125), url, color: 0x62cdbb,
    fields: [
      field("Description", plain(s.description, 500), false),
      field("Type", s.type),
      field("Spots", s.spots),
      field("Network", plain(s.network, 90)),
      field("Ends", "<t:" + deadline + ":R> · <t:" + deadline + ":f>"),
      ...(s.silent ? [] : [field("Notified role", "<@&" + c.role + ">")]),
      field("Requirements", requirementsField(c, s.requirements), false),
    ],
    image: { url: "attachment://" + cover.filename },
    footer: { text: "Raven Oracle  ·  Staging test  ·  No mint rights" },
  };
  const link = (label: string, href: string) => ({ type: 2, style: 5, label, url: href });
  return {
    content: s.silent ? "TEST · Raven Oracle staging · No prizes or mint rights." : "<@&" + c.role + ">  ✦  A new omen from the Oracle. Entries are open.",
    allowed_mentions: s.silent ? { parse: [], roles: [], users: [], replied_user: false } : { parse: [], roles: [c.role] }, embeds: [embed],
    attachments: [{ id: 0, filename: cover.filename, description: "Giveaway cover" }],
    components: [{ type: 1, components: [
      s.direct && s.kind === "raffle"
        ? { type: 2, style: 1, label: "Join Giveaway", custom_id: "raven:site:" + s.id }
        : link("Join Giveaway", url + "?join=1#join"),
      link("View details", url),
    ] }],
    nonce: hash([c.app, s.kind, s.id]).slice(0, 24), enforce_nonce: true,
  };
}
export function preview(c: Config, source: Source, target: Awaited<ReturnType<typeof inspectDestination>>, cover: PostCover) {
  const payload = message(c, source, cover);
  const digest = hash([c.guild, c.channel, target, source.projectId, source.tasks, cover.path, payload]);
  const embed = { ...payload.embeds[0]!, image: { url: origin + cover.path } };
  return { ...target, silent: !!source.silent, digest, requirements: source.requirements, optionalLinks: communityLinks(c, source.requirements),
    embed, endsAt: source.endsAt.toISOString(),
    announcement: payload.content.slice(payload.content.indexOf(">") + 1).trim(),
    links: payload.components[0]!.components.map(button => ({ label: button.label, url: "url" in button ? button.url : null })) };
}

// Discord may accept a message before it has populated image metadata.
// Never retry a successful post or store expiring attachment URLs in the audit log.
function imageReceipt(body: unknown, cover: PostCover) {
  const image = z.object({ url: z.string(), proxy_url: z.string().optional(), content_type: z.string().optional(),
    width: z.number().int().positive(), height: z.number().int().positive() });
  const parsed = z.object({ embeds: z.array(z.object({ image })).length(1) }).safeParse(body);
  const result = parsed.success ? parsed.data.embeds[0]?.image : null;
  const matches = (url: string) => {
    try {
      const link = new URL(url);
      return ["https://cdn.discordapp.com", "https://media.discordapp.net"].includes(link.origin) &&
        link.pathname.endsWith("/" + cover.filename);
    } catch { return false; }
  };
  if (!result || (result.content_type && result.content_type !== cover.mime) || !matches(result.url)) return null;
  return { width: result.width, height: result.height, proxy: !!result.proxy_url && matches(result.proxy_url) };
}

export async function send(c: Config, payload: ReturnType<typeof message>, cover: PostCover) {
  try {
    const approved = sitePostConfig();
    const mentions = payload.allowed_mentions;
    if (!approved || approved.channel !== c.channel || approved.guild !== c.guild || approved.app !== c.app ||
        approved.token !== c.token || !payload.content.startsWith("TEST · ") ||
        mentions.parse.length || mentions.roles.length || mentions.users?.length !== 0 ||
        mentions.replied_user !== false || /<@|@everyone|@here/i.test(JSON.stringify(payload)))
      return { state: "REJECTED", messageId: null, media: null } as const;
    const form = new FormData();
    form.set("payload_json", JSON.stringify(payload));
    form.set("files[0]", new Blob([new Uint8Array(cover.bytes)], { type: cover.mime }), cover.filename);
    const response = await request(c, "/channels/" + c.channel + "/messages", form);
    if ([400, 401, 403, 404, 429].includes(response.status))
      return { state: "REJECTED", messageId: null, media: null } as const;
    if (response.ok) {
      const raw: unknown = await response.json();
      const body = z.object({ id: snowflake, channel_id: snowflake, author: z.object({ id: snowflake }) }).parse(raw);
      if (body.channel_id === c.channel && body.author.id === c.app)
        return { state: "SENT", messageId: String(body.id), media: imageReceipt(raw, cover) } as const;
    }
  } catch { /* A timeout after dispatch cannot be safely retried. */ }
  return { state: "UNKNOWN", messageId: null, media: null } as const;
}
