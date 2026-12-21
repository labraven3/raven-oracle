import assert from "node:assert/strict";
import { test } from "node:test";
import { env } from "../config/env.js";
import { destination, message, preview, sitePostConfig, type Source } from "./discord-site-message.js";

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
    { id: botRole, permissions: "18432", name: "Raven", mentionable: false },
    { id: role, permissions: "0", name: "Members", mentionable: false },
  ];
  const member = { user: { id: app, bot: true }, roles: [botRole] };
  const overwrite = { id: botRole, type: 0, allow: "131072", deny: "0" };
  const ch = { id: channel, guild_id: guild, name: "giveaways", type: 0, permission_overwrites: [overwrite] };
  const check = (changes = {}) => destination(config, { ...ch, ...changes }, roles, member);
  assert.equal(check().roleName, "Members");
  assert.throws(() => check({ permission_overwrites: [] }), /restricted/);
  assert.throws(() => check({ permission_overwrites: [overwrite, { id: app, type: 1, deny: "131072", allow: "0" }] }), /restricted/);
  assert.throws(() => check({ permission_overwrites: [{ ...overwrite, deny: "16384" }] }), /Embed Links/);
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
    requirements: "Join Discord" };
  const body = message(config, source);
  assert.deepEqual(body.allowed_mentions, { parse: [], roles: [role] });
  assert.ok(body.content.startsWith("<@&" + role + ">"));
  assert.doesNotMatch(JSON.stringify(body.embeds), /@|evil.example|local-fixture/);
  assert.ok(body.embeds[0]!.title.length <= 256);
  assert.deepEqual(body.embeds[0]!.fields.map(f => f.name), ["Type", "Spots", "Ends", "Network", "Requirements"]);
  const target = { roleName: "Members", channelName: "giveaways" };
  assert.notEqual(preview(config, source, target).digest, preview(config, { ...source, spots: "5" }, target).digest);
  assert.notEqual(preview(config, source, target).digest, preview({ ...config, channel: guild }, source, target).digest);
  for (const kind of ["raffle", "campaign"] as const) {
    const data = message(config, { ...source, kind });
    const href = options.WEB_ORIGIN + (kind === "raffle" ? "/raffle/" : "/collabs/campaigns/") + source.id;
    assert.deepEqual(data.components[0]!.components.map(b => b.url), [href, href + "#join"]);
    assert.ok(data.enforce_nonce && data.nonce.length <= 25);
  }
});
