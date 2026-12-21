import { strict as assert } from "node:assert";
import { test } from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import express from "express";
import { env } from "../config/env.js";
import { discordInteractions, giveawayConfig } from "../routes/discord-interactions.js";
import { reply } from "./discord-giveaway.service.js";
import { commitment, entryIssue, parseRequest, ranking, terms, type Request } from "./discord-giveaway.js";

const app = "100000000000000001", guild = "100000000000000002", id = "100000000000000003";
const role = "100000000000000004", channel = "100000000000000005", user = "100000000000000006";
const now = new Date("2026-01-20T00:00:00.000Z");
const g = { id, guildId: guild, channelId: channel, hostId: app, applicationId: app,
  prize: "Studio pass", winners: 1, minDays: 2, requiredRoleId: role, createdAt: now,
  endsAt: new Date(now.getTime() + 60000) };
const member = { user: { id: user }, joined_at: "2026-01-18T00:00:00Z", permissions: "0", roles: [role] };
const button = { id, application_id: app, guild_id: guild, channel_id: channel, channel: { type: 0 },
  type: 3, member, authorizing_integration_owners: { "0": guild }, app_permissions: "3072",
  data: { component_type: 2, custom_id: "raven:enter:" + id } };
const parse = (data: unknown) => parseRequest(data, app, [guild]);
const slash = (name: string, options: readonly unknown[], permissions = "32") => ({ ...button, type: 2,
  member: { ...member, permissions }, data: { name: "giveaway", type: 1, options: [{ type: 1, name, options }] } });
const idInput = { name: "id", type: 3, value: id };

test("only authorized guild installs, text channels and non-bot members", () => {
  for (const change of [{ application_id: role }, { guild_id: role }, { guild_id: undefined },
    { authorizing_integration_owners: { "0": role } }, { channel: { type: 1 } }, { app_permissions: "1024" },
    { member: { ...member, pending: true } }, { member: { ...member, user: { id: user, bot: true } } },
    { data: { component_type: 2, custom_id: "raven:end:" + id } }])
    assert.equal(typeof parse({ ...button, ...change }), "string");
  assert.equal(typeof parseRequest(button, app, [role]), "string");
  assert.equal(typeof parse(slash("enter", [idInput], "0")), "object");
  assert.equal(typeof parse(slash("proof", [idInput], "0")), "object");
});

test("manager actions require Manage Server or Administrator and strict options", () => {
  const options = [{ name: "prize", type: 3, value: "Print" }, { name: "minutes", type: 4, value: 10 }];
  const reroll = [idInput, { name: "winner", type: 3, value: user }, { name: "reason", type: 3, value: "Declined" }];
  for (const [name, input] of [["create", options], ["end", [idInput]], ["reroll", reroll]] as const) {
    assert.match(String(parse(slash(name, input, "0"))), /Manage Server/);
    for (const perms of ["8", "32"]) assert.equal(typeof parse(slash(name, input, perms)), "object");
  }
  for (const bad of [[...options, options[1]], [options[0], { ...options[1], value: 0 }],
    [{ ...options[0], value: "@everyone" }, options[1]], [...options, { name: "role", type: 8, value: guild }],
    [...options, { name: "verified", type: 4, value: 1 }]])
    assert.equal(typeof parse(slash("create", bad)), "string");
});

test("host, role, membership at opening and exact entry cutoff", () => {
  const r = parse(button);
  if (typeof r === "string") assert.fail(r);
  assert.equal(entryIssue(g, r, now), null);
  assert.equal(entryIssue(g, r, g.endsAt), "Entries have closed.");
  for (const change of [{ user: app }, { roles: [] }, { joinedAt: NaN }, { joinedAt: r.joinedAt + 1 }])
    assert.ok(entryIssue(g, { ...r, ...change }, now));
});

test("offline verifier independently checks commitment, ticket set, winners and alternates", () => {
  const seed = "a".repeat(64), tickets = ["b", "f", "c"].map(c => c.repeat(32));
  const draw = ranking(g, seed, tickets);
  assert.deepEqual(ranking(g, seed, [...tickets].reverse()), draw);
  const receipt = { terms: terms(g), seed, tickets, snapshot: draw.snapshot, commitment: commitment(g, seed),
    winners: draw.ordered.slice(0, 1), replacements: [{ prior: draw.ordered[0], next: draw.ordered[1] }] };
  const verify = (data: unknown) => spawnSync(process.execPath, [
    fileURLToPath(new URL("../../../../scripts/discord-giveaway-verify.mjs", import.meta.url)),
  ], { input: JSON.stringify(data) }).status;
  assert.equal(verify(receipt), 0);
  for (const change of [{ terms: terms({ ...g, winners: 2 }) }, { tickets: tickets.slice(1) },
    { tickets: [...tickets, tickets[0]] }, { seed: "f".repeat(64) }, { winners: [draw.ordered[2]] },
    { replacements: [{ prior: draw.ordered[0], next: draw.ordered[2] }] }])
    assert.notEqual(verify({ ...receipt, ...change }), 0);
});

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const options = { ...env, RAVEN_STAGING_MODE: "true", WEB_ORIGIN: "https://staging.ravenoracle.xyz",
  DISCORD_GIVEAWAYS_ENABLED: "true", DISCORD_GIVEAWAY_APP_ID: app, DISCORD_CLIENT_ID: app,
  DISCORD_GIVEAWAY_GUILDS: guild,
  DISCORD_GIVEAWAY_PUBLIC_KEY: Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url").toString("hex") } as const;

test("pilot fails closed outside isolated staging or with incomplete configuration", () => {
  assert.ok(giveawayConfig(options));
  for (const change of [{ RAVEN_STAGING_MODE: "false" }, { WEB_ORIGIN: "https://ravenoracle.xyz" },
    { DISCORD_GIVEAWAYS_ENABLED: "false" }, { DISCORD_CLIENT_ID: user }, { DISCORD_GIVEAWAY_PUBLIC_KEY: "oops" },
    { DISCORD_GIVEAWAY_GUILDS: "*" }, { COLLAB_SETTLEMENT_ENABLED: "true" }] as const)
    assert.equal(giveawayConfig({ ...options, ...change }), null);
});

test("raw signature verification, PING, disabled route, stale, tampered and malformed interactions", async t => {
  const requests: Request[] = [];
  const web = express();
  web.use("/off", discordInteractions(null));
  web.use("/on", discordInteractions(giveawayConfig(options), async r => { requests.push(r); return reply("ok"); }));
  const server = web.listen(0, "127.0.0.1");
  t.after(() => { server.close(); });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") assert.fail("Missing test listener");
  const post = (raw: string, signBody = raw, delta = 0, path = "/on") => {
    const ts = String(Math.floor(Date.now() / 1000) + delta);
    const signature = sign(null, Buffer.from(ts + signBody), privateKey).toString("hex");
    return fetch("http://127.0.0.1:" + address.port + path, { method: "POST", body: raw, headers: {
      "Content-Type": "application/json", "x-signature-ed25519": signature, "x-signature-timestamp": ts,
    } });
  };
  const ping = '{ "type" : 1 }', valid = JSON.stringify(button);
  assert.deepEqual(await (await post(ping)).json(), { type: 1 });
  assert.equal((await post(ping, ping, 0, "/off")).status, 404);
  assert.equal((await post("bad")).status, 400);
  assert.equal((await post(valid + " ", valid)).status, 401);
  for (const delta of [-360, 360]) assert.equal((await post(valid, valid, delta)).status, 401);
  assert.equal((await post(JSON.stringify({ ...button, application_id: user }))).status, 401);
  assert.equal(requests.length, 0);
  assert.deepEqual(await (await post(valid)).json(), reply("ok"));
  assert.equal(requests[0]?.action.kind, "enter");
  assert.equal(requests.length, 1);
});

test("join intent rejects tampering, wrong raffle, wrong Discord subject and exact expiry", async () => {
  const { readIntent, issueIntent } = await import("./discord-join-policy.js");
  const { resumePath } = await import("./discord-join-oauth.js");
  const raffle = "a9d8bdcb-b657-48f9-b16c-3b0658622209";
  const start = Date.now(), ticket = issueIntent(raffle, user, start);
  assert.equal(readIntent(ticket, raffle, start).discord, user);
  assert.throws(() => readIntent(ticket + "0", raffle));
  assert.throws(() => readIntent("A" + ticket.slice(1), raffle));
  assert.throws(() => readIntent(ticket, raffle.slice(0, -1) + "8"));
  assert.throws(() => readIntent(ticket, raffle, start + 600000));
  assert.throws(() => resumePath(ticket, app));
  assert.ok(resumePath(ticket, user).startsWith("/raffles/" + raffle + "?join=1#intent="));
});

test("site interaction requires the installed application, channel, signed guild member and bot message", async () => {
  const { siteButton } = await import("./discord-join-interaction.js");
  const saved = { ...env };
  try {
    Object.assign(env, options, { DISCORD_CLIENT_SECRET: "fixture", DISCORD_REDIRECT_URI: options.WEB_ORIGIN + "/api/auth/discord/callback",
      DISCORD_SITE_POSTS_ENABLED: "true", DISCORD_SITE_CHANNEL_ID: channel, DISCORD_SITE_ROLE_ID: role,
      DISCORD_BOT_TOKEN: "local-test", DISCORD_SITE_PROJECT_IDS: "a9d8bdcb-b657-48f9-b16c-3b0658622209" });
    const site = { ...button, token: "disposable-only", message: { id, author: { id: app, bot: true } },
      data: { component_type: 2, custom_id: "raven:site:a9d8bdcb-b657-48f9-b16c-3b0658622209" } };
    assert.equal(siteButton(site)?.discord, user);
    for (const change of [{ member: undefined, user: { id: user } }, { channel_id: app }, { guild_id: role },
      { message: { id, author: { id: user, bot: true } } }, { member: { ...member, pending: true } }, { application_id: user }])
      assert.equal(siteButton({ ...site, ...change }), null);
    env.COLLAB_SETTLEMENT_ENABLED = "true";
    assert.equal(siteButton(site), null);
  } finally { Object.assign(env, saved); }
});

test("email verification and OTP challenges cannot be interchanged or extended", async () => {
  const { createOtpChallenge, createEmailVerificationToken, verifyOtpChallenge, verifyEmailVerificationToken } = await import("./email.service.js");
  const email = "fixture@example.test", id = "fixture";
  const { challenge, code } = createOtpChallenge(id, email);
  const link = createEmailVerificationToken(id, email, null);
  assert.equal(verifyEmailVerificationToken(link).email, email);
  assert.equal(verifyOtpChallenge(challenge, id, email, code).userId, id);
  assert.throws(() => verifyEmailVerificationToken(challenge));
  assert.throws(() => verifyEmailVerificationToken(link + ".suffix"));
  assert.throws(() => verifyOtpChallenge(link, id, email, code));
  assert.throws(() => verifyOtpChallenge(challenge, id, "else@example.test", code));
  assert.throws(() => verifyOtpChallenge(challenge, id, email, "000000"));
});
