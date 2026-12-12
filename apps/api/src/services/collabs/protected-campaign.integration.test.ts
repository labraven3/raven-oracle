import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

// Never run fixture writes against a deployed database. CI owns a disposable DB.
test("protected campaign transaction, partner approval, registration and rollback", async () => {
  assert.equal(process.env.RAVEN_COLLAB_TEST_DB, "disposable-ci");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "localhost");
  assert.equal(url.pathname, "/raven_oracle");
  assert.equal(url.username, "ci");
  const { prisma } = await import("../../lib/prisma.js");
  const { provisionWorkspace, initializePools, changeMember, propose, decide } = await import("./workspace.service.js");
  const { verifyCommunity, acceptProposal } = await import("./community.service.js");
  const { collabTermsHash } = await import("./partner-policy.js");
  const { registerProtectedInterest } = await import("./protected-campaign.service.js");
  const originalFetch = globalThis.fetch;
  try {
    const [admin, founder, cm, partner, participant, outsider] = await Promise.all(["admin","founder","cm","partner","participant","outsider"].map(role => prisma.user.create({data:{status:"ACTIVE",role:role==="admin"?"ADMIN":"USER"}})));
    assert.ok(admin&&founder&&cm&&partner&&participant&&outsider);
    const guildId="123456789012345678";
    const ids = new Map([[partner.id,"123456789012345679"],[participant.id,"123456789012345680"],[cm.id,"123456789012345681"]]);
    for(const [userId,providerAccountId] of ids) await prisma.socialAccount.create({data:{userId,provider:"DISCORD",providerAccountId}});
    const project=await prisma.project.create({data:{name:"Test",slug:randomUUID(),status:"APPROVED",category:"NFT"}});
    await provisionWorkspace(project.id,founder.id,admin.id,"Independent fixture verification evidence");
    await initializePools(project.id,founder.id,50,50);
    await changeMember(project.id,founder.id,cm.id,"CM");
    const community=await verifyCommunity(admin.id,{name:"Test guild",officialUrl:"https://example.org",discordGuildId:guildId,representativeId:partner.id,verificationNote:"Independent guild fixture evidence"});
    const create=()=>propose(project.id,cm.id,{requestId:randomUUID(),communityId:community.id,gtd:30,fcfs:30});
    const a=await create(), b=await create();
    await assert.rejects(decide(project.id,a.id,cm.id,"RESERVE"),/COLLAB_FORBIDDEN/);
    await assert.rejects(decide(project.id,a.id,founder.id,"RESERVE"),/PARTNER_ACCEPTANCE_REQUIRED/);
    await assert.rejects(acceptProposal(cm.id,project.id,a.id,collabTermsHash(a)),/AGREEMENT_NOT_FOUND/);
    await assert.rejects(acceptProposal(partner.id,project.id,a.id,"0".repeat(64)),/TERMS_HASH_MISMATCH/);
    await acceptProposal(partner.id,project.id,a.id,collabTermsHash(a));
    await acceptProposal(partner.id,project.id,b.id,collabTermsHash(b));
    const results=await Promise.allSettled([decide(project.id,a.id,founder.id,"RESERVE"),decide(project.id,b.id,founder.id,"RESERVE")]);
    assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(results.filter(r=>r.status==="rejected").length,1);
    const campaign=await prisma.protectedCollabCampaign.findFirstOrThrow({where:{agreement:{projectId:project.id}}});
    assert.equal(await prisma.protectedCollabCampaign.count({where:{agreement:{projectId:project.id}}}),1);
    assert.equal(campaign.closesAt.getTime()-campaign.opensAt.getTime(),72*3600000);
    await decide(project.id,campaign.agreementId,founder.id,"RESERVE");
    assert.equal(await prisma.collabLedgerEvent.count({where:{agreementId:campaign.agreementId,action:"RESERVE"}}),2);
    const pools=await prisma.collabPool.findMany({where:{projectId:project.id}});
    assert.equal(pools.length,2); assert.ok(pools.every(p=>p.reserved===30));
    globalThis.fetch=async input=>{
      const path=String(input);
      const discordId=path.split("/").at(-1);
      assert.ok(path.startsWith("https://discord.com/api/v10/guilds/"+guildId+"/members/"));
      return Response.json({user:{id:discordId,bot:false},joined_at:new Date(Date.now()-8*86400000).toISOString(),pending:false});
    };
    const entry=await registerProtectedInterest(campaign.id,participant.id);
    const again=await registerProtectedInterest(campaign.id,participant.id);
    assert.equal(entry.id,again.id);
    await assert.rejects(registerProtectedInterest(campaign.id,cm.id),/PROJECT_OR_PARTNER_INELIGIBLE/);
    await assert.rejects(registerProtectedInterest(campaign.id,partner.id),/PROJECT_OR_PARTNER_INELIGIBLE/);
    await assert.rejects(registerProtectedInterest(campaign.id,outsider.id),/ONE_LINKED_DISCORD_ACCOUNT_REQUIRED/);
    await assert.rejects(prisma.protectedCollabEntry.update({where:{id:entry.id},data:{guildJoinedAt:new Date(0)}}));
    await decide(project.id,campaign.agreementId,founder.id,"CANCEL");
    await decide(project.id,campaign.agreementId,founder.id,"CANCEL");
    assert.equal((await prisma.protectedCollabCampaign.findUniqueOrThrow({where:{id:campaign.id}})).status,"CANCELLED");
    assert.ok((await prisma.collabPool.findMany({where:{projectId:project.id}})).every(p=>p.reserved===0));
    await assert.rejects(registerProtectedInterest(campaign.id,participant.id),/CAMPAIGN_NOT_AVAILABLE/);
    assert.equal(await prisma.protectedCollabEntry.count({where:{campaignId:campaign.id}}),1);
    assert.equal(await prisma.raffle.count({where:{projectId:project.id}}),0);
  } finally {
    globalThis.fetch=originalFetch;
    await prisma.$disconnect();
  }
});
