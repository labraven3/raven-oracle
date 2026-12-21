import { mockPartner } from "./discord-authority.fixture.js";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { createAuthToken } from "./auth.service.js";
import { changeMember, provisionWorkspace } from "./collabs/workspace.service.js";
import { setProjectChain } from "./chain-config.service.js";
import discordSitePosts from "../routes/discord-site-posts.js";
import raffles from "../routes/raffles.js";
import legacy from "../routes/raffle-discord-promotion.js";

// Run only in the disposable protected campaign integration test. Never sends to Discord.
export async function exerciseSitePosts(projectId: string, campaignId: string, guild: string,
  founder: string, cm: string, outsider: string, admin: string) {
  assert.equal(process.env.RAVEN_COLLAB_TEST_DB, "disposable-ci");
  const db = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(db.hostname, "localhost");
  assert.equal(db.username, "ci");
  assert.equal(db.pathname, "/raven_oracle");
  const origin = "https://staging.ravenoracle.xyz";
  const app = "112222222222222221", channel = "112222222222222222", role = "112222222222222223";
  const native = globalThis.fetch, saved = { ...env };
  const web = express();
  web.use(express.json());
  web.use("/posts", discordSitePosts);
  web.use("/raffles", legacy);
  web.use("/raffles", raffles);
  const server = web.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") assert.fail("Test listener");
    const local = "http://127.0.0.1:" + addr.port;
    // A protected campaign must never create a website raffle in its own project.
    const png = "iVBORw0KGgoAAAANSUhEUgAABQAAAALQCAYAAAAAAAAAAAAAAElFTkSuQmCC";
    const { id: raffleProject } = await prisma.project.create({ data: {
      bannerUrl: "data:image/png;base64," + png,
      name: "Site post test", slug: randomUUID(), submittedByUserId: founder, status: "APPROVED", category: "NFT",
    } });
    await provisionWorkspace(raffleProject, founder, admin, "Isolated raffle fixture");
    await changeMember(raffleProject, founder, cm, "CM");
    const path = "/posts/" + raffleProject, campaign = "/posts/" + projectId + "/campaign/" + campaignId;
    const request = async (where: string, actor = "", payload?: unknown, from = origin) => {
      const headers = new Headers({ Origin: from, "Content-Type": "application/json" });
      if (actor) headers.set("Authorization", "Bearer " + await createAuthToken(actor));
      const res = await native(local + where, { headers,
        ...(payload ? { method: "POST", body: JSON.stringify(payload) } : {}) });
      return { status: res.status, data: await res.json() as { state?: string; digest?: string; media?: { proxy: boolean } | null; raffle?: { chainName: string | null }; items?: unknown[]; embed?: { image: { url: string }; fields: { name: string; value: string }[] } } };
    };
    assert.equal((await request(path, founder)).status, 404);
    Object.assign(env, { RAVEN_STAGING_MODE: "true", WEB_ORIGIN: origin, COLLAB_PLANNING_ENABLED: "true",
      DISCORD_BOT_TOKEN: "disposable-transport", DISCORD_GIVEAWAY_APP_ID: app, DISCORD_CLIENT_ID: app, DISCORD_GIVEAWAY_GUILDS: guild,
      DISCORD_SITE_POSTS_ENABLED: "true", DISCORD_SITE_PROJECT_IDS: projectId + "," + raffleProject, DISCORD_SITE_CHANNEL_ID: channel,
      DISCORD_SITE_ROLE_ID: role });
    let authorized = true;
    const partner = await prisma.collabCommunity.findUniqueOrThrow({ where: { discordGuildId: guild } });
    let reads = 0, mode = "OK", attach = true;
    const sent: string[] = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, "https://discord.com");
      assert.equal(init?.redirect, "error");
      assert.equal(new Headers(init?.headers).get("authorization"),
        url.pathname.endsWith("/oauth2/@me") ? "Bearer disposable-authority" : "Bot disposable-transport");
      const proof = mockPartner(url.pathname, guild, partner.representativeDiscordId, authorized);
      if (proof) return proof;
      if (init?.method === "POST") {
        assert.equal(url.pathname, "/api/v10/channels/" + channel + "/messages");
        assert.ok(init.body instanceof FormData);
        const wire = new Request(url, { method: "POST", headers: new Headers(init.headers), body: init.body });
        assert.match(wire.headers.get("content-type") ?? "", /^multipart\/form-data; boundary=/);
        const parts = await wire.formData();
        const raw = parts.get("payload_json"), file = parts.get("files[0]");
        assert.ok(typeof raw === "string" && file instanceof File);
        const payload = JSON.parse(raw);
        assert.equal(payload.attachments[0].filename, file.name);
        assert.equal(payload.attachments[0].id, 0);
        assert.equal(payload.embeds[0].image.url, "attachment://" + file.name);
        assert.equal(payload.components.length, 1);
        assert.deepEqual(payload.allowed_mentions, { parse: [], roles: [], users: [], replied_user: false });
        assert.match(payload.content, /^TEST · /);
        assert.doesNotMatch(raw, /<@|@everyone|@here/i);
        const bytes = Buffer.from(await file.arrayBuffer());
        if (!sent.length) {
          assert.equal(file.type, "image/jpeg");
          assert.ok(bytes.length > 100_000 && bytes.readUInt16BE(0) === 0xffd8);
        } else {
          assert.equal(file.type, "image/png");
          assert.deepEqual(bytes, Buffer.from(png, "base64"));
        }
        sent.push(raw);
        if (mode === "timeout") throw new Error("lost response");
        if (mode === "rejected") return Response.json({}, { status: 403 });
        const path = "/attachments/123/456/" + file.name + "?test=redacted";
        return Response.json({ id: "12345678901234567" + sent.length, channel_id: channel, author: { id: app },
          embeds: sent.length === 1 ? [] : [{ image: { url: "https://cdn.discordapp.com" + path,
            proxy_url: "https://media.discordapp.net" + path, width: 1, height: 1, content_type: file.type } }] });
      }
      reads++;
      if (url.pathname.endsWith("/users/@me")) return Response.json({ id: app, bot: true });
      if (url.pathname.endsWith("/members/" + app)) return Response.json({ roles: [], user: { id: app, bot: true } });
      if (url.pathname.endsWith("/roles")) return Response.json([
        { id: guild, name: "everyone", permissions: attach ? "52224" : "19456", mentionable: false },
        { id: role, name: "Test role", permissions: "0", mentionable: false },
      ]);
      assert.equal(url.pathname, "/api/v10/channels/" + channel);
      return Response.json({ id: channel, guild_id: guild, type: 0, name: "test", permission_overwrites: [] });
    };
    await setProjectChain(raffleProject, "Solana");
    const make = (status: "DRAFT" | "ACTIVE") => prisma.raffle.create({ data: {
      projectId: raffleProject, createdByUserId: founder, title: "Test raffle", status, prizeName: "Print", entryRules: {},
      startsAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 60000),
      tasks: { create: [
        { type: "X_FOLLOW", title: "Follow", target: "RavenOracle_", targetUrl: "https://x.com/RavenOracle_", isRequired: true },
        { type: "DISCORD_JOIN", title: "Join", target: guild, targetUrl: env.DISCORD_SITE_INVITE_URL, isRequired: true, sortOrder: 1 },
        { type: "X_LIKE", title: "Like", target: "ignored", isRequired: false, sortOrder: 2 },
      ] },
    } });
    const raffle = await make("ACTIVE"), draft = await make("DRAFT");
    const endpoint = path + "/raffle/" + raffle.id;
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(endpoint, outsider)).status, 403);
    assert.equal((await request(campaign, outsider)).status, 403);
    assert.equal((await request(path + "/raffle/" + draft.id, founder)).status, 409);
    assert.equal((await request("/raffles/" + raffle.id + "/discord-promotion/publish", founder, {})).status, 410);
    assert.equal((await request(endpoint, cm, { digest: "0".repeat(64), channelId: channel })).status, 400);
    assert.equal((await request(endpoint, cm, {}, "https://example.org")).status, 403);
    assert.equal(reads, 0);
    const listed = await request(path, cm);
    assert.equal(listed.data.items?.length, 1);
    assert.equal((await request("/posts/" + projectId, cm)).data.items?.length, 1);
    assert.equal((await request("/posts/" + projectId + "/raffle/" + raffle.id, cm)).status, 409);
    assert.equal((await request(path + "/campaign/" + campaignId, founder)).status, 409);
    assert.equal((await request("/raffles/" + raffle.id)).data.raffle?.chainName, "Solana");
    attach = false;
    assert.equal((await request(endpoint, cm)).status, 409);
    assert.equal(sent.length, 0);
    attach = true;
    const cp = await request(campaign, cm);
    assert.equal(cp.data.state, "PREVIEW");
    assert.match(cp.data.embed!.image.url, /\/omens\/(dawn|aurora)\.jpg$/);
    assert.equal(sent.length, 0);
    await changeMember(projectId, founder, cm, "AUDITOR");
    assert.equal((await request(campaign, cm, { digest: cp.data.digest })).status, 403);
    await changeMember(projectId, founder, cm, "CM");
    authorized = false;
    assert.equal((await request(campaign, cm, { digest: cp.data.digest })).status, 403);
    assert.equal(sent.length, 0);
    authorized = true;
    const campaignSend = await request(campaign, cm, { digest: cp.data.digest });
    assert.equal(campaignSend.data.state, "SENT");
    assert.equal(campaignSend.data.media, null);
    assert.equal((await request(campaign, cm, { digest: cp.data.digest })).data.state, "SENT");
    assert.equal(sent.length, 1);
    assert.ok(sent[0]?.includes("/collabs/campaigns/" + campaignId + "?join=1#join"));
    const rp = await request(endpoint, founder);
    const image = new URL(rp.data.embed!.image.url);
    assert.equal(image.origin, origin);
    assert.ok(image.pathname.startsWith("/api/discord/site-posts/covers/" + raffleProject + "/"));
    const pathOnTestServer = local + image.pathname.replace("/api/discord/site-posts/", "/posts/");
    const cover = await native(pathOnTestServer);
    assert.equal(cover.status, 200);
    assert.equal(cover.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await cover.arrayBuffer()), Buffer.from(png, "base64"));
    assert.equal((await native(pathOnTestServer.replace(raffleProject, projectId))).status, 404);
    assert.equal((await native(pathOnTestServer.replace(".png", ".jpg"))).status, 404);
    await prisma.project.update({ where: { id: raffleProject }, data: { bannerUrl: null } });
    assert.equal((await native(pathOnTestServer)).status, 404);
    assert.equal((await request(endpoint, founder, { digest: rp.data.digest })).status, 409);
    await prisma.project.update({ where: { id: raffleProject }, data: { bannerUrl: "data:image/png;base64," + png } });
    assert.ok(rp.data.embed?.fields.some(f => f.name === "Network" && f.value === "Solana"));
    const requirements = rp.data.embed!.fields.find(f => f.name === "Requirements")!.value;
    assert.ok(requirements.includes("[Follow @RavenOracle_ on X](https://x.com/RavenOracle_)"));
    assert.ok(requirements.includes("[Join Discord](" + env.DISCORD_SITE_INVITE_URL + ")"));
    assert.doesNotMatch(requirements, /Like on X/);
    await prisma.raffleTask.updateMany({ where: { raffleId: raffle.id, type: "X_FOLLOW" }, data: { target: "other" } });
    assert.equal((await request(endpoint, founder, { digest: rp.data.digest })).status, 409);
    await prisma.raffleTask.updateMany({ where: { raffleId: raffle.id, type: "X_FOLLOW" }, data: { target: "RavenOracle_" } });
    await prisma.raffle.update({ where: { id: raffle.id }, data: { title: "Changed" } });
    assert.equal((await request(endpoint, founder, { digest: rp.data.digest })).status, 409);
    const confirm = { digest: (await request(endpoint, cm)).data.digest };
    const results = await Promise.all([request(endpoint, cm, confirm), request(endpoint, founder, confirm)]);
    assert.ok(results.some(r => r.data.state === "SENT"));
    assert.equal((await request(endpoint, founder, confirm)).data.state, "SENT");
    assert.equal(sent.length, 2);
    assert.ok(sent[1]?.includes("/raffles/" + raffle.id + "?join=1#join"));
    assert.ok(results.some(r => r.data.media?.proxy === true));
    assert.ok(!sent[1]?.includes(image.href));
    assert.ok(sent[1]?.includes("attachment://" + image.pathname.split("/").pop()));
    assert.ok(!sent[1]?.includes("base64"));
    assert.ok(sent[1]?.includes("Join Giveaway") && sent[1]?.includes("https://x.com/RavenOracle_"));
    const other = path + "/raffle/" + (await make("ACTIVE")).id;
    const another = { digest: (await request(other, cm)).data.digest };
    mode = "rejected";
    assert.equal((await request(other, cm, another)).status, 502);
    mode = "timeout";
    assert.equal((await request(other, cm, another)).status, 502);
    assert.equal((await request(other, cm, another)).status, 409);
    assert.equal(sent.length, 4);
    assert.equal(await prisma.discordSitePost.count({ where: { projectId, state: "SENT" } }), 1);
    assert.equal(await prisma.discordSitePost.count({ where: { projectId: raffleProject, state: "SENT" } }), 1);
    assert.equal(await prisma.discordSitePost.count({ where: { projectId: raffleProject, state: "UNKNOWN" } }), 1);
    assert.equal(await prisma.auditLog.count({ where: { entityType: "DiscordSitePost", entityId: raffle.id } }), 2);
    console.log("Multipart cover bytes, MIME type, Discord proxy receipt, missing metadata, task changes and attachment permissions passed");
    console.log("Site post HTTP, membership, accepted campaign, server-derived raffle, concurrency and uncertain delivery passed");
  } finally {
    server.close();
    globalThis.fetch = native;
    Object.assign(env, saved, { DISCORD_CLIENT_ID: saved.DISCORD_CLIENT_ID, DISCORD_GIVEAWAY_APP_ID: saved.DISCORD_GIVEAWAY_APP_ID,
      DISCORD_GIVEAWAY_GUILDS: saved.DISCORD_GIVEAWAY_GUILDS, DISCORD_SITE_PROJECT_IDS: saved.DISCORD_SITE_PROJECT_IDS,
      DISCORD_SITE_CHANNEL_ID: saved.DISCORD_SITE_CHANNEL_ID, DISCORD_SITE_ROLE_ID: saved.DISCORD_SITE_ROLE_ID });
  }
}
