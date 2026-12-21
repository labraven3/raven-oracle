import { defaultCover, postCover, projectCover } from "./discord-site-cover.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { env } from "../config/env.js";
import { destination, message, preview, raffleRequirements, sitePostConfig, type Source } from "./discord-site-message.js";

const app = "151111111111111111", guild = "151111111111111112", channel = "151111111111111113";
const role = "151111111111111114", botRole = "151111111111111115";
const projectId = "5a0d761a-4ed7-4773-adf6-736ca20e6014";
const options = { ...env, RAVEN_STAGING_MODE: "true", WEB_ORIGIN: "https://staging.ravenoracle.xyz",
  DISCORD_SITE_POSTS_ENABLED: "true", DISCORD_GIVEAWAY_APP_ID: app, DISCORD_CLIENT_ID: app,
  DISCORD_SITE_CHANNEL_ID: channel, DISCORD_SITE_ROLE_ID: role, DISCORD_GIVEAWAY_GUILDS: guild,
  DISCORD_SITE_PROJECT_IDS: projectId, DISCORD_BOT_TOKEN: "local-fixture-only" } as const;
const config = sitePostConfig(options)!;

test("site posts require isolated staging, project binding and an explicit guild destination", () => {
  assert.ok(config);
  for (const change of [{ RAVEN_STAGING_MODE: "false" }, { WEB_ORIGIN: "https://ravenoracle.xyz" },
    { DISCORD_SITE_POSTS_ENABLED: "false" }, { DISCORD_CLIENT_ID: guild }, { DISCORD_SITE_GUILD_ID: app },
    { DISCORD_GIVEAWAY_GUILDS: guild + "," + app }, { DISCORD_SITE_PROJECT_IDS: "*" },
    { DISCORD_SITE_CHANNEL_ID: "" }, { DISCORD_SITE_ROLE_ID: guild }, { DISCORD_BOT_TOKEN: "" },
    { COLLAB_SETTLEMENT_ENABLED: "true" }] as const)
    assert.equal(sitePostConfig({ ...options, ...change }), null);
});

test("guild, channel, member and role permission overwrites are enforced without escalation", () => {
  const roles = [
    { id: guild, permissions: "1024", name: "everyone", mentionable: false },
    { id: botRole, permissions: "51200", name: "Raven", mentionable: false },
    { id: role, permissions: "0", name: "Members", mentionable: false },
  ];
  const member = { user: { id: app, bot: true }, roles: [botRole] };
  const overwrite = { id: botRole, type: 0, allow: "131072", deny: "0" };
  const ch = { id: channel, guild_id: guild, name: "giveaways", type: 0, permission_overwrites: [overwrite] };
  const check = (changes = {}) => destination(config, { ...ch, ...changes }, roles, member);
  assert.equal(check().roleName, "Members");
  assert.equal(destination(config, { ...ch, permission_overwrites: [] }, roles, member, true).roleName, "Members");
  assert.throws(() => check({ permission_overwrites: [] }), /restricted/);
  assert.throws(() => check({ permission_overwrites: [overwrite, { id: app, type: 1, deny: "131072", allow: "0" }] }), /restricted/);
  assert.throws(() => check({ permission_overwrites: [{ ...overwrite, deny: "16384" }] }), /Embed Links/);
  assert.throws(() => check({ permission_overwrites: [{ ...overwrite, deny: "32768" }] }), /Attach Files/);
  assert.throws(() => check({ guild_id: app }));
  assert.throws(() => check({ type: 1 }));
  assert.throws(() => destination(config, ch, roles.slice(0, 2), member));
  assert.equal(destination(config, { ...ch, permission_overwrites: [] },
    roles.map(r => ({ ...r, mentionable: r.id === role })), member).channelName, "giveaways");
});

test("embed fixes destination, limits mentions, anchors join and binds preview to the displayed terms", () => {
  const source: Source = { projectId, id: "26bd41cf-11a8-4187-a13b-9e799030f8ea", kind: "raffle",
    title: "@everyone <@1234> [bad](https://evil.example) " + "🎉".repeat(300), host: "@here",
    description: "Test", endsAt: new Date("2030-01-01"), network: "Solana", type: "Raffle", spots: "2",
    requirements: raffleRequirements(config, [
      { type: "X_FOLLOW", target: "@RavenOracle_", targetUrl: "https://x.com/RavenOracle_" },
      { type: "DISCORD_JOIN", target: guild, targetUrl: config.invite },
    ], true) };
  const cover = postCover(source.id, projectId, { logoUrl: null, bannerUrl: null });
  const body = message(config, source, cover);
  assert.deepEqual(body.allowed_mentions, { parse: [], roles: [role] });
  assert.ok(body.content.startsWith("<@&" + role + ">"));
  assert.doesNotMatch(JSON.stringify(body.embeds), /@everyone|@here|<@1234>|evil.example|local-fixture/);
  assert.equal((JSON.stringify(body.embeds).match(/<@&\d+>/g) ?? []).join(""), "<@&" + role + ">");
  const embed = body.embeds[0]!;
  assert.ok(embed.title.length <= 256);
  assert.deepEqual(embed.fields.map(f => f.name), ["Description", "Type", "Spots", "Network", "Ends", "Notified role", "Requirements"]);
  assert.equal(embed.fields[4]!.value, "<t:1893456000:R> · <t:1893456000:f>");
  const requirements = embed.fields[6]!.value;
  assert.ok(requirements.includes("• [Follow @RavenOracle_ on X](https://x.com/RavenOracle_)"));
  assert.ok(requirements.includes("• [Join Discord](" + config.invite + ")"));
  assert.ok(!requirements.includes("Optional"));
  assert.ok(requirements.includes("captcha"));
  const target = { roleName: "Members", channelName: "giveaways" };
  const first = preview(config, source, target, cover);
  assert.notEqual(first.digest, preview(config, { ...source, spots: "5" }, target, cover).digest);
  assert.notEqual(first.digest, preview({ ...config, channel: guild }, source, target, cover).digest);
  const rotated = { ...config, invite: "https://discord.gg/Replacement" };
  const noTasks = { ...source, requirements: raffleRequirements(config, [], false) };
  const updated = preview(rotated, noTasks, target, cover);
  assert.notEqual(preview(config, noTasks, target, cover).digest, updated.digest);
  assert.equal(updated.optionalLinks[1]!.url, rotated.invite);
  assert.ok(updated.embed.fields[6]!.value.includes("Optional · [Raven on X]"));
  const changed = preview(config, source, target, { ...cover, filename: "a".repeat(64) + ".png" });
  assert.notEqual(first.digest, changed.digest);
  assert.match(first.embed.image.url, /^https:\/\/staging\.ravenoracle\.xyz\/omens\/(dawn|aurora)\.jpg$/);
  assert.equal(cover.mime, "image/jpeg");
  assert.ok(cover.bytes.length > 100_000);
  assert.throws(() => message(config, { ...source, requirements: Array(60).fill({ label: "A lengthy requirement" }) }, cover), /does not fit/);
  for (const kind of ["raffle", "campaign"] as const) {
    const data = message(config, { ...source, kind }, cover);
    const href = options.WEB_ORIGIN + (kind === "raffle" ? "/raffles/" : "/collabs/campaigns/") + source.id;
    assert.equal(data.components.length, 1);
    assert.deepEqual(data.components[0]!.components.map(b => "url" in b ? b.url : undefined), [href + "?join=1#join", href]);
    assert.deepEqual(data.components[0]!.components.map(b => b.label), ["Join Giveaway", "View details"]);
    assert.ok(data.components.every(row => row.components.every(button => button.style === 5)));
    assert.ok(data.embeds[0]!.author.name.startsWith("Hosted by "));
    assert.match(data.content, /omen from the Oracle/);
    assert.equal(data.embeds[0]!.image.url, "attachment://" + cover.filename);
    assert.equal(data.attachments[0]!.filename, cover.filename);
    assert.ok(data.enforce_nonce && data.nonce.length <= 25);
  }
});

test("required tasks cannot turn a lookalike address or another project into a Raven link", () => {
  const rows = raffleRequirements(config, [
    { type: "X_FOLLOW", target: "RavenOracle_", targetUrl: "https://x.com/RavenOracle_?x=bad" },
    { type: "X_FOLLOW", target: "someone_else", targetUrl: "https://x.com/RavenOracle_" },
    { type: "DISCORD_JOIN", target: guild, targetUrl: "https://discord.gg.evil.example/invite" },
    { type: "DISCORD_JOIN", target: channel, targetUrl: config.invite },
    { type: "X_LIKE", target: "@everyone", targetUrl: null },
  ], false);
  assert.ok(rows.every(r => !r.url));
  assert.doesNotMatch(JSON.stringify(rows), /@everyone|evil|someone_else/);
  const [follow, join] = raffleRequirements(config, [
    { type: "X_FOLLOW", target: "https://x.com/RavenOracle_", targetUrl: null },
    { type: "DISCORD_JOIN", target: config.invite, targetUrl: config.invite },
  ], false).slice(1);
  assert.equal(follow?.url, "https://x.com/RavenOracle_");
  assert.equal(join?.url, config.invite);
});

test("Discord invitations accept only exact invite URLs and support rotation", () => {
  for (const url of ["", "http://discord.gg/abc", "https://discord.gg/abc?x=y", "https://discord.gg.evil.example/abc",
    "https://evil.example/?discord.gg/abc", "https://discord.gg/@everyone", "https://discord.gg/abc/def"])
    assert.equal(sitePostConfig({ ...options, DISCORD_SITE_INVITE_URL: url }), null);
  const invite = "https://discord.com/invite/Example-Invite";
  assert.equal(sitePostConfig({ ...options, DISCORD_SITE_INVITE_URL: invite })?.invite, invite);
});

test("project artwork is limited to uploaded raster files and fallback art varies by giveaway", () => {
  const tiny = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAABQAAAALQCAYAAAAAAAAAAAAAAElFTkSuQmCC";
  const banner = projectCover({ bannerUrl: png, logoUrl: null });
  assert.match(banner!.filename, /^[a-f0-9]{64}\.png$/);
  assert.equal(banner!.mime, "image/png");
  for (const bad of [tiny, null, "https://example.org/track", "data:image/svg+xml;base64,PHN2Zy8+",
    png.replace("png", "jpeg"), png.slice(0, -8), "data:image/png;base64," + "a".repeat(1500000)]) {
    assert.equal(projectCover({ bannerUrl: bad, logoUrl: null }), null);
    assert.deepEqual(projectCover({ bannerUrl: bad, logoUrl: png }), banner);
  }
  const files = Array.from({ length: 32 }, (_, i) => defaultCover(String(i)));
  assert.equal(new Set(files).size, 2);
  assert.equal(files[0], defaultCover("0"));
});

test("reviewed website giveaway uses a private interaction and TEST never pings a role", () => {
  const source: Source = { projectId, id: "26bd41cf-11a8-4187-a13b-9e799030f8ea", kind: "raffle",
    title: "TEST member join", description: "TEST", host: "@everyone", endsAt: new Date("2030-01-01"),
    network: "Solana", type: "Raffle", spots: "2", direct: true, silent: true,
    requirements: raffleRequirements(config, [{ type: "DISCORD_JOIN", target: guild, targetUrl: null }], false, true) };
  const cover = postCover(source.id, projectId, { logoUrl: null, bannerUrl: null });
  const data = message(config, source, cover);
  assert.deepEqual(data.allowed_mentions, { parse: [], roles: [], users: [], replied_user: false });
  assert.doesNotMatch(JSON.stringify(data), /<@|@everyone|Notified role|Link X|wallet/i);
  assert.deepEqual(data.components[0]!.components[0], {
    type: 2, style: 1, label: "Join Giveaway", custom_id: "raven:site:" + source.id });
  assert.equal(data.components[0]!.components[1]?.style, 5);
  const dest = { channelName: "test", roleName: "test" };
  const p = preview(config, source, dest, cover);
  assert.equal(p.silent, true);
  assert.equal(p.links[0]?.url, null);
  assert.notEqual(p.digest, preview(config, { ...source, silent: false }, dest, cover).digest);
  assert.notEqual(p.digest, preview(config, { ...source, direct: false }, dest, cover).digest);
});

test("partner authority requires the matching guild owner or explicit Administrator role", async () => {
  const { guildAuthority } = await import("./collabs/discord-authority.js");
  const subject = "151111111111111117";
  const server = { id:guild, owner_id:subject, roles:[{ id:role, permissions:"8" }] };
  const member = { user:{ id:subject }, roles:[] };
  assert.equal(guildAuthority(guild, subject, server, member), "OWNER");
  assert.equal(guildAuthority(guild, subject, { ...server, owner_id:app }, { ...member, roles:[role] }), "ADMINISTRATOR");
  assert.throws(() => guildAuthority(guild, subject, { ...server, owner_id:app }, member));
  assert.throws(() => guildAuthority(guild, subject, { ...server, owner_id:app, roles:[{id:role, permissions:"32"}] }, { ...member, roles:[role] }));
  assert.throws(() => guildAuthority(channel, subject, server, member));
  assert.throws(() => guildAuthority(guild, app, server, member));
  assert.throws(() => guildAuthority(guild, subject, server, { ...member, pending:true }));
  assert.throws(() => guildAuthority(guild, subject, server, { ...member, user:{ id:subject, bot:true } }));
});
