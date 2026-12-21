import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash, randomUUID, generateKeyPairSync, sign } from "node:crypto";
import express from "express";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { discordInteractions } from "../routes/discord-interactions.js";
import auth from "../routes/auth.js";
import { createOtpChallenge } from "./email.service.js";
import join from "../routes/discord-join.js";
import discord from "../routes/discord-auth.js";
import x from "../routes/x-auth.js";
import { joinRaffle } from "./discord-join.service.js";
import { projectEntryRules, readIntent } from "./discord-join-policy.js";
import { verifyAuthToken, revokeSession, createAuthToken } from "./auth.service.js";
import { authRateLimit } from "../middleware/security.js";
import { drawRaffle } from "./raffle-draw.service.js";

test("signed Discord clicks, real OAuth handlers, provider gates, PostgreSQL race and walletless draw", async t => {
  assert.equal(process.env.RAVEN_COLLAB_TEST_DB, "disposable-ci");
  const db = new URL(process.env.DATABASE_URL!);
  assert.deepEqual([db.hostname, db.username, db.pathname], ["localhost", "ci", "/raven_oracle"]);
  const orig = { ...env }, native = globalThis.fetch;
  const origin = "https://staging.ravenoracle.xyz";
  const app = "201111111111111111", guild = "201111111111111112", channel = "201111111111111113";
  const one = "201111111111111114", two = "201111111111111115", messageId = "201111111111111116";
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const projectId = randomUUID(), owner = randomUUID(), raffle = randomUUID();
  Object.assign(env, { RAVEN_STAGING_MODE: "true", WEB_ORIGIN: origin, DISCORD_CLIENT_ID: app,
    DISCORD_CLIENT_SECRET: "disposable", DISCORD_REDIRECT_URI: origin + "/api/auth/discord/callback",
    DISCORD_SITE_POSTS_ENABLED: "true", DISCORD_GIVEAWAYS_ENABLED: "true", DISCORD_GIVEAWAY_APP_ID: app,
    DISCORD_GIVEAWAY_GUILDS: guild, DISCORD_SITE_ROLE_ID: "201111111111111117", DISCORD_SITE_CHANNEL_ID: channel,
    DISCORD_SITE_PROJECT_IDS: projectId, DISCORD_BOT_TOKEN: "fixture",
    DISCORD_GIVEAWAY_PUBLIC_KEY: Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url").toString("hex"),
    X_CLIENT_ID: "fixture", X_CLIENT_SECRET: "fixture", X_REDIRECT_URI: origin + "/api/auth/x/callback" });
  const web = express();
  web.use("/interactions", discordInteractions());
  web.use(express.json());
  web.use("/auth", auth);
  web.use("/join", join);
  web.get("/limit", authRateLimit, (_req, res) => { res.sendStatus(204); });
  web.use("/discord", discord);
  web.use("/x", x);
  const server = web.listen(0, "127.0.0.1");
  const users: string[] = [owner];
  t.after(async () => {
    globalThis.fetch = native;
    Object.assign(env, orig);
    server.close();
    await prisma.discordSitePost.deleteMany({ where: { projectId } });
    const where = { raffle: { projectId } };
    await prisma.raffleWinner.deleteMany({ where });
    await prisma.raffleEligibilitySnapshot.deleteMany({ where });
    await prisma.raffleEntry.deleteMany({ where });
    await prisma.raffle.deleteMany({ where: { projectId } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  await prisma.user.create({ data: { id: owner, status: "ACTIVE" } });
  await prisma.project.create({ data: { id: projectId, slug: randomUUID(), name: "Isolated join test", submittedByUserId: owner, status: "APPROVED" } });
  const create = (id: string, extra = {}) => prisma.raffle.create({ data: {
    id, projectId, createdByUserId: owner, title: "TEST", prizeName: "No prize", status: "ACTIVE",
    entryRules: { ...projectEntryRules(projectId), ...extra }, startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 600000),
    tasks: { create: { type: "DISCORD_JOIN", title: "Join Discord", target: guild } },
  } });
  await create(raffle);
  await prisma.discordSitePost.create({ data: { kind: "raffle", sourceId: raffle, projectId, actorId: owner,
    guildId: guild, channelId: channel, roleId: env.DISCORD_SITE_ROLE_ID!, digest: "a".repeat(64), state: "SENT", messageId } });
  let who = one, revoked = false, member = true, scoped = true, xReads = 0, xRequests = 0;
  type Private = { content: string; components: { components: { url: string }[] }[]; allowed_mentions: { parse: string[] } };
  const replies: Private[] = [];
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    const path = u.pathname;
    if (u.origin === "https://api.x.com") {
      xRequests++;
      if (path === "/2/oauth2/token") return Response.json({ access_token: "x-fixture", expires_in: 1000, scope: "users.read tweet.read follows.read" });
      if (path === "/2/users/me") return Response.json({ data: { id: "1234567", username: "local_x_test" } });
      xReads++;
      return Response.json({ data: [{ id: "99887" }] });
    }
    assert.equal(u.origin, "https://discord.com");
    if (init?.method === "PATCH") {
      assert.ok(path.startsWith("/api/v10/webhooks/" + app + "/fixture-token-") && path.endsWith("/messages/@original"));
      assert.equal(init.redirect, "error");
      replies.push(JSON.parse(String(init.body)));
      return Response.json({});
    }
    if (path.endsWith("/oauth2/token")) return Response.json({ access_token: who, expires_in: 3600, scope: "identify guilds" });
    if (path.endsWith("/users/@me")) return Response.json({ id: who, username: "qa_" + who });
    if (path.endsWith("/oauth2/@me")) {
      const subject = new Headers(init?.headers).get("Authorization")!.split(" ")[1];
      if (revoked) return new Response("", { status: 401 });
      return Response.json({ application: { id: app }, user: { id: subject }, scopes: scoped ? ["identify", "guilds"] : ["identify"],
        expires: new Date(Date.now() + 120000).toISOString() });
    }
    if (path.startsWith("/api/v10/guilds/" + guild + "/members/"))
      return member ? Response.json({ user: { id: path.split("/").pop() } }) : new Response("", { status: 404 });
    assert.fail("Unexpected outbound request");
  };
  let seq = 0;
  const click = async (subject: string) => {
    const id = "3311111111111" + String(++seq).padStart(5, "0");
    const raw = JSON.stringify({ type: 3, id, token: "fixture-token-" + seq, application_id: app, authorizing_integration_owners: { "0": guild },
      guild_id: guild, channel_id: channel, channel: { type: 0 }, app_permissions: "3072",
      member: { user: { id: subject }, joined_at: new Date().toISOString(), roles: [], permissions: "0" },
      message: { id: messageId, author: { id: app, bot: true } }, data: { component_type: 2, custom_id: "raven:site:" + raffle } });
    const ts = String(Math.floor(Date.now() / 1000));
    const ack = await native(base + "/interactions", { method: "POST", body: raw, headers: {
      "Content-Type": "application/json", "x-signature-timestamp": ts,
      "x-signature-ed25519": sign(null, Buffer.from(ts + raw), privateKey).toString("hex"),
    } });
    assert.deepEqual(await ack.json(), { type: 5, data: { flags: 64 } });
    if (seq === 1) {
      const headers = { "Content-Type": "application/json", "x-signature-timestamp": ts,
        "x-signature-ed25519": sign(null, Buffer.from(ts + raw), privateKey).toString("hex") };
      assert.equal((await native(base + "/interactions", { method: "POST", headers, body: raw + " " })).status, 401);
      assert.equal((await native(base + "/interactions", { method: "POST", headers, body: raw })).status, 200);
    }
    for (let i = 0; i < 200 && !replies.length; i++) await new Promise(resolve => setTimeout(resolve, 20));
    const answer = replies.shift();
    assert.ok(answer);
    assert.deepEqual(answer.allowed_mentions, { parse: [], roles: [], users: [], replied_user: false });
    return answer;
  };
  const post = async (id: string, body: unknown, cookie = "") => native(base + "/join/" + id, {
    method: "POST", headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const start = async (id: string, ticket: string | undefined, cookie = "") => {
    const response = await post(id, { ticket }, cookie);
    const auth = await response.json() as { authorizationUrl: string };
    const state = new URL(auth.authorizationUrl).searchParams.get("state")!;
    return { state, csrf: response.headers.getSetCookie()[0]!.split(";")[0]! };
  };
  const callback = async (state: string, cookie: string, provider = "discord") =>
    native(base + "/" + provider + "/callback?code=fixture&state=" + encodeURIComponent(state),
      { headers: { Cookie: cookie }, redirect: "manual" });
  const session = (response: Response) => response.headers.getSetCookie().find(c => c.startsWith("raven_token="))!.split(";")[0]!;
  const intent = (url: string) => new URL(url).hash.slice("#intent=".length);
  const first = await click(one);
  assert.match(first.content, /Sign in/);
  const ticket = intent(first.components[0]!.components[0]!.url);
  assert.equal(readIntent(ticket, raffle).discord, one);
  assert.equal((await post(raffle, { discord: one })).status, 400);
  assert.equal((await post(randomUUID(), { ticket })).status, 400);
  const wrong = await start(raffle, ticket);
  who = two;
  const denied = await callback(wrong.state, wrong.csrf);
  assert.match(denied.headers.get("location")!, /retry=1/);
  assert.equal(await prisma.socialAccount.count({ where: { providerAccountId: two } }), 0);
  who = one;
  const signup = await start(raffle, ticket);
  assert.ok(!(await callback(signup.state, "")).headers.get("set-cookie"));
  const success = await callback(signup.state, signup.csrf);
  assert.ok(success.headers.get("location")!.startsWith(origin + "/raffles/" + raffle + "?join=1#intent="));
  assert.ok(!(await callback(signup.state, signup.csrf)).headers.get("set-cookie"));
  const oneSession = session(success);
  const account = await prisma.socialAccount.findFirstOrThrow({ where: { providerAccountId: one } });
  users.push(account.userId);
  const resumed = await post(raffle, { ticket: intent(success.headers.get("location")!) }, oneSession);
  assert.equal((await resumed.json() as { status: string }).status, "joined");
  assert.match((await click(one)).content, /Already entered/);
  assert.equal(await prisma.raffleEntry.count({ where: { raffleId: raffle } }), 1);
  who = two;
  const second = await start(raffle, intent((await click(two)).components[0]!.components[0]!.url));
  const secondSession = session(await callback(second.state, second.csrf));
  const account2 = await prisma.socialAccount.findFirstOrThrow({ where: { providerAccountId: two } });
  users.push(account2.userId);
  assert.equal((await post(raffle, { ticket }, secondSession).then(r => r.json()) as { status: string }).status, "ineligible");
  revoked = true;
  assert.match((await click(two)).content, /reconnect/);
  revoked = false; scoped = false;
  assert.match((await click(two)).content, /reconnect/);
  scoped = true;
  await prisma.socialAccount.update({ where: { id: account2.id }, data: { tokenExpiresAt: new Date(0) } });
  const reauth = await click(two);
  assert.match(reauth.content, /reconnect/);
  const reconnect = await start(raffle, intent(reauth.components[0]!.components[0]!.url), secondSession);
  const fresh = await callback(reconnect.state, secondSession + "; " + reconnect.csrf);
  assert.ok(session(fresh));
  member = false;
  assert.match((await click(two)).content, /Join Discord server/);
  assert.equal(await prisma.raffleEntry.count({ where: { raffleId: raffle } }), 1);
  member = true;
  const back = fresh.headers.get("location")!;
  assert.ok(back.startsWith(origin + "/raffles/" + raffle + "?join=1#intent="));
  assert.equal(readIntent(intent(back), raffle).discord, two);
  const retry = await post(raffle, { ticket: intent(back) }, session(fresh));
  assert.equal((await retry.json() as {status:string}).status, "joined");
  assert.ok(!(await callback(reconnect.state, secondSession + "; " + reconnect.csrf)).headers.get("set-cookie"));
  assert.match((await click(two)).content, /Already entered/);
  assert.equal(await prisma.raffleEntry.count({ where: { raffleId: raffle } }), 2);
  assert.equal((await joinRaffle(raffle, { discord: two, messageId: channel })).status, "unavailable");
  const other = randomUUID();
  await create(other);
  const race = await Promise.all([joinRaffle(other, { discord: one }), joinRaffle(other, { discord: one })]);
  assert.deepEqual(race.map(r => r.status).sort(), ["already", "joined"]);
  const limited = randomUUID();
  await create(limited, { raffleType: "FCFS" });
  const fcfs = await Promise.all([one, two].map(discord => joinRaffle(limited, { discord })));
  assert.deepEqual(fcfs.map(r => r.status).sort(), ["full", "joined"]);
  assert.equal((await prisma.raffleWinner.findFirstOrThrow({ where: { raffleId: limited } })).walletAddressSnapshot, null);
  const needsX = randomUUID();
  await create(needsX);
  await prisma.raffleTask.create({ data: { raffleId: needsX, type: "X_FOLLOW", target: "99887", title: "Follow" } });
  assert.equal((await native(base + "/x/start?login=1")).status, 503);
  assert.equal((await joinRaffle(needsX, { discord: one })).status, "missing");
  assert.equal(await prisma.raffleEntry.count({ where: { raffleId: needsX } }), 0);
  assert.equal(xRequests, 0);
  env.X_GIVEAWAY_NONMETERED_READS = "true"; // mocked transport only
  assert.equal((await joinRaffle(needsX, { discord: one })).provider, "x");
  const linkX = await start(needsX, undefined, oneSession);
  const connected = await callback(linkX.state, oneSession + "; " + linkX.csrf, "x");
  env.X_GIVEAWAY_NONMETERED_READS = "false";
  assert.equal(xRequests, 2);
  assert.ok(connected.headers.get("location")!.includes("/raffles/" + needsX + "?join=1#intent="));
  assert.equal((await joinRaffle(needsX, { discord: one })).status, "missing");
  assert.equal(xReads, 0);
  assert.equal(xRequests, 2);
  env.X_GIVEAWAY_NONMETERED_READS = "true"; // fixture transport only
  assert.equal((await joinRaffle(needsX, { discord: one })).status, "joined");
  assert.equal(xReads, 1);
  env.X_GIVEAWAY_NONMETERED_READS = "false";
  const captcha = randomUUID();
  await create(captcha, { captchaRequired: true });
  assert.match((await joinRaffle(captcha, { discord: one })).message, /CAPTCHA/);
  assert.equal(await prisma.raffleEntry.count({ where: { raffleId: captcha } }), 0);
  const age = randomUUID();
  await create(age, { minAccountAgeDays: 365 });
  assert.equal((await joinRaffle(age, { discord: one })).status, "ineligible");
  const ended = randomUUID();
  await create(ended);
  await prisma.raffle.update({ where: { id: ended }, data: { endsAt: new Date(0) } });
  assert.equal((await joinRaffle(ended, { discord: one })).status, "expired");
  await prisma.raffle.update({ where: { id: raffle }, data: { status: "CLOSED", endsAt: new Date(Date.now() - 1) } });
  const draw = await drawRaffle(raffle, owner);
  assert.equal(draw.winners.length, 1);
  assert.equal(draw.winners[0]!.walletAddressSnapshot, null);
  assert.equal(replies.length, 0);
  assert.equal((await native(base + "/join/" + raffle, { method:"POST", headers: { Origin: "https://other.invalid",
    "Content-Type":"application/json", Cookie:oneSession }, body: "{}" })).status, 403);
  const login = await native(base + "/discord/start?login=1&returnTo=%2F%2Fevil.invalid");
  const state = new URL((await login.json() as {authorizationUrl:string}).authorizationUrl).searchParams.get("state")!;
  const csrf = login.headers.getSetCookie()[0]!.split(";")[0]!;
  assert.ok(!(await callback(state, "")).headers.get("set-cookie"));
  assert.ok(!(await callback(state, oneSession + "; " + csrf)).headers.get("set-cookie"));
  assert.ok(!(await callback(state + "x", csrf)).headers.get("set-cookie"));
  const ok = await callback(state, csrf);
  assert.equal(ok.headers.get("location"), origin + "/dashboard");
  assert.ok(!(await callback(state, csrf)).headers.get("set-cookie"));
  const jwt = session(ok).slice("raven_token=".length);
  assert.equal((await verifyAuthToken(jwt, "user"))?.id, account2.userId);
  await assert.rejects(verifyAuthToken(jwt, "admin"));
  const independent = await createAuthToken(account2.userId);
  assert.equal((await native(base+"/auth/logout",{method:"POST",headers:{Cookie:session(ok)}})).status,200);
  await revokeSession(jwt, "user");
  assert.equal(await verifyAuthToken(jwt, "user"), null);
  assert.ok(await verifyAuthToken(independent, "user"));
  assert.equal(await verifyAuthToken(await createAuthToken(account2.userId, "admin"), "admin"), null);
  await prisma.user.update({ where: { id:account2.userId }, data:{ status:"SUSPENDED" } });
  assert.equal(await verifyAuthToken(independent, "user"), null);
  const email = "new-" + randomUUID() + "@example.test";
  const { code, challenge } = createOtpChallenge(account.userId, email);
  await prisma.emailOtpRequest.create({data:{ userId:account.userId,
    digest:createHash("sha256").update(challenge).digest("hex"), expiresAt:new Date(Date.now()+60000) }});
  const confirm = (value:string) => native(base + "/auth/email/verify-otp", {method:"POST",
    headers:{ Cookie:oneSession, "Content-Type":"application/json" }, body:JSON.stringify({email,challenge,code:value})});
  assert.equal((await confirm("000000")).status,400);
  assert.deepEqual((await Promise.all([confirm(code),confirm(code)])).map(x=>x.status).sort(),[200,400]);
  assert.equal((await prisma.user.findUniqueOrThrow({where:{id:account.userId}})).email,email);
  assert.equal(await prisma.emailOtpRequest.count({where:{userId:account.userId}}),0);
  const logs = await prisma.authAuditLog.findMany({ where: { userId: account.userId, event:"OAUTH_LOGIN_SUCCESS" } });
  assert.ok(logs.length > 0);
  assert.doesNotMatch(JSON.stringify(logs), /fixture-token|access_token|raven_token|authorizationUrl/);
  for (let i=0; i<30; i++) assert.equal((await native(base + "/limit")).status, 204);
  assert.equal((await native(base + "/limit")).status, 429);
});
