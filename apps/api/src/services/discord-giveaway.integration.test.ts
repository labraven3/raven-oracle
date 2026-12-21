import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { test } from "node:test";
import { ranking, type Request } from "./discord-giveaway.js";

test("Postgres giveaway lifecycle, interaction replay, guild isolation and concurrent mutations", async t => {
  assert.equal(process.env.RAVEN_COLLAB_TEST_DB, "disposable-ci");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "localhost");
  assert.equal(url.pathname, "/raven_oracle");
  assert.equal(url.username, "ci");
  const { prisma } = await import("../lib/prisma.js");
  const { executeGiveaway } = await import("./discord-giveaway.service.js");
  const prefix = String(randomInt(100000000, 999999999));
  let seq = 0;
  const unique = () => prefix + String(++seq).padStart(9, "0");
  const app = unique(), guild = unique(), channel = unique(), user = unique(), id = unique();
  const start = new Date();
  const base = { app, guild, channel, user, roles: [], joinedAt: start.getTime() - 1000 };
  const create: Request = { ...base, id, action: { kind: "create", prize: "Test print", minutes: 1, winners: 1, days: 0 } };
  const play = (action: Request["action"], overrides: Partial<Request> = {}, ms = 1000) =>
    executeGiveaway({ ...base, id: unique(), action, ...overrides }, () => new Date(start.getTime() + ms));
  const enter = { kind: "enter", id } as const, end = { kind: "end", id } as const;
  const proof = { kind: "proof", id } as const;
  const where = { giveawayId: id };
  t.after(async () => {
    await prisma.discordGiveawayReroll.deleteMany({ where });
    await prisma.discordGiveawayEntry.deleteMany({ where });
    await prisma.discordGiveaway.deleteMany({ where: { id } });
    await prisma.discordGiveawayRequest.deleteMany({ where: { id: { startsWith: prefix } } });
    await prisma.$disconnect();
  });
  const posted = await executeGiveaway(create, () => start);
  const g = await prisma.discordGiveaway.findUniqueOrThrow({ where: { id } });
  assert.ok(posted.data.content.includes(g.commitment));
  assert.ok(!JSON.stringify(posted).includes(g.seed));
  assert.equal(posted.data.components?.[0]?.components[0]?.custom_id, "raven:enter:" + id);
  assert.deepEqual(posted.data.allowed_mentions, { parse: [], roles: [], users: [], replied_user: false });
  assert.match(posted.data.content, /^TEST · /);
  assert.doesNotMatch(posted.data.content, /<@|@everyone|@here/i);
  assert.match((await executeGiveaway(create)).data.content, /already been processed/);
  for (const change of [{ app: unique() }, { guild: unique() }, { channel: unique() }])
    assert.match((await play(enter, change)).data.content, /not found/);
  assert.match((await play(enter)).data.content, /host cannot/);
  assert.match((await play(end)).data.content, /Entries close /);
  assert.ok(!(await play(proof)).data.content.includes(g.seed));

  const entrant = unique();
  const entries = await Promise.all([play(enter, { user: entrant }), play(enter, { user: entrant })]);
  assert.equal(entries.filter(x => x.data.content.includes("Already entered")).length, 1);
  const first = await prisma.discordGiveawayEntry.findFirstOrThrow({ where });
  assert.ok(entries.every(x => x.data.flags === 64 && x.data.content.includes(first.ticket)));
  const replay = { user: unique(), id: unique() };
  const replayed = await Promise.all([play(enter, replay), play(enter, replay)]);
  assert.equal(replayed.filter(x => x.data.content.includes("already been processed")).length, 1);
  await play(enter, { user: unique() });
  const dbEntries = await prisma.discordGiveawayEntry.findMany({ where });
  assert.equal(dbEntries.length, 3);
  assert.match((await play(enter, { user: unique() }, 60000)).data.content, /closed/);
  assert.match((await play(proof, {}, 60000)).data.content, /Waiting/);
  const closed = await Promise.all([play(end, {}, 60000), play(end, {}, 60000)]);
  assert.equal(closed.filter(c => c.data.flags === undefined).length, 1);
  assert.equal(closed.filter(c => c.data.content.includes("Already drawn")).length, 1);
  const result = closed.find(c => !c.data.flags)!;
  const draw = ranking(g, g.seed, dbEntries.map(e => e.ticket));
  for (const value of [g.seed, draw.snapshot, draw.ordered[0]!]) assert.ok(result.data.content.includes(value));
  assert.match((await play(enter, { user: unique() }, 60001)).data.content, /closed/);
  const winner = dbEntries.find(e => e.ticket === draw.ordered[0])!.userId;
  const reroll = { kind: "reroll", id, winner, reason: "Declined prize" } as const;
  const rerolls = await Promise.all([play(reroll, {}, 61000), play(reroll, {}, 61000)]);
  assert.equal(rerolls.filter(c => !c.data.flags).length, 1);
  const replacement = await prisma.discordGiveawayReroll.findFirstOrThrow({ where });
  assert.equal(replacement.nextId, dbEntries.find(e => e.ticket === draw.ordered[1])!.userId);
  assert.equal(replacement.actorId, user);
  assert.equal(replacement.reason, reroll.reason);
  assert.match((await play({ ...reroll, winner: replacement.nextId }, {}, 62000)).data.content, /original winner/);
  assert.ok((await play(proof, {}, 63000)).data.content.includes(replacement.nextId));
  const list = (await play({ ...proof, page: 1 }, {}, 63000)).data.content;
  assert.ok(draw.tickets.every(t => list.includes(t)));
  assert.ok((await play({ ...proof, page: 2 }, {}, 63000)).data.content.includes(reroll.reason));
  await prisma.discordGiveawayEntry.deleteMany({ where: { giveawayId: id, userId: entrant } });
  assert.match((await play(proof, {}, 64000)).data.content, /integrity check failed/);
});

// Keep website-button regression coverage in the existing PostgreSQL CI gate.
import "./discord-join.integration.test.js";
