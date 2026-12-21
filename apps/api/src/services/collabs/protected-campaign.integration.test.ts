import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync, sign, randomBytes, createHash } from "node:crypto";
import { test } from "node:test";

// Never run fixture writes against a deployed database. CI owns a disposable DB.
test("protected campaign transaction, partner approval, registration and rollback", async () => {
  assert.equal(process.env.RAVEN_COLLAB_TEST_DB, "disposable-ci");
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "localhost");
  assert.equal(url.pathname, "/raven_oracle");
  assert.equal(url.username, "ci");
  const { prisma } = await import("../../lib/prisma.js");
  const { provisionWorkspace, initializePools, changeMember, propose, decide, readWorkspace } = await import("./workspace.service.js");
  const { verifyCommunity, acceptProposal } = await import("./community.service.js");
  const { collabTermsHash } = await import("./partner-policy.js");
  const { registerProtectedInterest,myProtectedRegistrations,listProtectedCampaigns,protectedCampaign } = await import("./protected-campaign.service.js");
  const { issueWalletChallenge, confirmWalletProof } = await import("./wallet-proof.service.js");
  const { freezeProtectedSnapshot, readPublicDrawReceipt } = await import("./snapshot.service.js");
  const { walletChallengeMessage } = await import("./wallet-proof-policy.js");
  const { env } = await import("../../config/env.js");
  const { reviewMintTarget } = await import("./mint-target.service.js");
  const { Wallet } = await import("ethers");
  const {publishOffer,closeOffer,applyOffer,browseOffers}=await import("./marketplace.service.js");
  const {sealAllowlist,myMintProof}=await import("./mint-manifest.service.js");
  const {founderAllowlist}=await import("./settlement.service.js");
  const originalFetch = globalThis.fetch;
  try {
    const [admin, founder, cm, partner, participant, outsider] = await Promise.all(["admin","founder","cm","partner","participant","outsider"].map(role => prisma.user.create({data:{status:"ACTIVE",role:role==="admin"?"ADMIN":"USER"}})));
    assert.ok(admin&&founder&&cm&&partner&&participant&&outsider);
    const {collabReadiness}=await import("./readiness.service.js");
    await assert.rejects(collabReadiness(founder.id),/ADMIN_REQUIRED/);
    const initialReadiness=await collabReadiness(admin.id);
    assert.equal(initialReadiness.productionReady,false);
    assert.equal(initialReadiness.liveServicesVerified,false);
    assert.ok(!JSON.stringify(initialReadiness).includes("mock-ci-token"));
    const guildId="123456789012345678";
    const ids = new Map([[partner.id,"123456789012345679"],[participant.id,"123456789012345680"],[cm.id,"123456789012345681"]]);
    for(const [userId,providerAccountId] of ids) await prisma.socialAccount.create({data:{userId,provider:"DISCORD",providerAccountId,accessTokenEncrypted:userId===partner.id?null:"fixture"}});
    const project=await prisma.project.create({data:{name:"Test",slug:randomUUID(),status:"APPROVED",category:"NFT"}});
    await provisionWorkspace(project.id,founder.id,admin.id,"Independent fixture verification evidence");
    await initializePools(project.id,founder.id,50,50);
    await changeMember(project.id,founder.id,cm.id,"CM");
    const verifyInput={name:"Test guild",officialUrl:"https://example.org",discordGuildId:guildId,representativeId:partner.id,verificationNote:"Independent guild fixture evidence"};
    await assert.rejects(verifyCommunity(admin.id,verifyInput),/ONE_LINKED_DISCORD_ACCOUNT_REQUIRED/);
    await assert.rejects(verifyCommunity(cm.id,verifyInput),/ADMIN_REQUIRED/);
    const { verifyTestPartner } = await import("../discord-authority.fixture.js");
    const community=await verifyTestPartner(admin.id,project.id,verifyInput);
    const {discoverCommunities,prepareCollabDraft}=await import("./intelligence.service.js");
    const recommendation=await discoverCommunities(project.id,founder.id,{q:"Test",mode:"all",gtd:20,fcfs:30});
    assert.equal(recommendation.fit.maxCampaigns,1);
    assert.equal(recommendation.candidates[0]?.id,community.id);
    assert.equal((await prepareCollabDraft(project.id,founder.id,{communityId:community.id,gtd:20,fcfs:30,ai:false})).source,"template");
    await assert.rejects(prepareCollabDraft(project.id,cm.id,{communityId:community.id,gtd:20,fcfs:30,ai:false}),/COLLAB_FORBIDDEN/);
    await assert.rejects(discoverCommunities(project.id,participant.id,{q:"",mode:"all",gtd:20,fcfs:30}),/COLLAB_FORBIDDEN/);
    await assert.rejects(prepareCollabDraft(project.id,founder.id,{communityId:community.id,gtd:20,fcfs:30,ai:true}),/AI_DRAFT_NOT_CONFIGURED/);
    // A mocked provider verifies the request boundary and durable quota.
    // No real API token, paid request, participant details or external message.
    const previousAi={COLLAB_AI_DRAFT_ENABLED:env.COLLAB_AI_DRAFT_ENABLED,COLLAB_AI_API_KEY:env.COLLAB_AI_API_KEY,COLLAB_AI_MODEL:env.COLLAB_AI_MODEL,COLLAB_AI_DAILY_LIMIT:env.COLLAB_AI_DAILY_LIMIT};
    try{
      Object.assign(env,{COLLAB_AI_DRAFT_ENABLED:"true",COLLAB_AI_API_KEY:"mock-provider-token",COLLAB_AI_MODEL:"fixture-model",COLLAB_AI_DAILY_LIMIT:1});
      let calls=0;
      globalThis.fetch=async(input,options)=>{
        calls++;
        assert.equal(String(input),"https://api.openai.com/v1/responses");
        assert.equal(options?.method,"POST");
        const body=JSON.parse(String(options?.body));
        assert.equal(body.store,false);
        assert.equal(body.max_output_tokens,300);
        assert.deepEqual(JSON.parse(body.input),{projectName:"Test",communityName:"Test guild",gtd:20,fcfs:30});
        assert.equal(body.tools,undefined);
        return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:"Example collaboration inquiry for 20 GTD and 30 FCFS; no mint rights granted."}]}]});
      };
      const aiDraft=await prepareCollabDraft(project.id,founder.id,{communityId:community.id,gtd:20,fcfs:30,ai:true});
      assert.equal(aiDraft.source,"ai");
      await assert.rejects(prepareCollabDraft(project.id,founder.id,{communityId:community.id,gtd:20,fcfs:30,ai:true}),/AI_DAILY_LIMIT_REACHED/);
      assert.equal(calls,1);
      assert.equal((await prepareCollabDraft(project.id,founder.id,{communityId:community.id,gtd:20,fcfs:30,ai:false})).source,"template");
      assert.equal(calls,1);
    }finally{
      Object.assign(env,previousAi);
      globalThis.fetch=originalFetch;
    }

    const create=()=>propose(project.id,cm.id,{requestId:randomUUID(),communityId:community.id,gtd:30,fcfs:30});
    await assert.rejects(propose(project.id,cm.id,{requestId:randomUUID(),communityId:community.id,gtd:51,fcfs:0}),/INSUFFICIENT_AVAILABLE_SPOTS/);
    await assert.rejects(initializePools(project.id,cm.id,1,1),/COLLAB_FORBIDDEN/);
    const a=await create(), b=await create();
    assert.equal((await discoverCommunities(project.id,founder.id,{q:"Test",mode:"all",gtd:20,fcfs:30})).candidates.length,0);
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
    await assert.rejects(decide(project.id,campaign.agreementId,cm.id,"CANCEL"),/COLLAB_FORBIDDEN/);
    await assert.rejects(decide(project.id,campaign.agreementId,admin.id,"CANCEL"),/COLLAB_FORBIDDEN/);
    await assert.rejects(create(),/INSUFFICIENT_AVAILABLE_SPOTS/);
    // The first tier has room, the second does not. Both tier writes must roll back.
    const partial=await propose(project.id,founder.id,{requestId:randomUUID(),communityId:community.id,gtd:1,fcfs:21});
    await acceptProposal(partner.id,project.id,partial.id,collabTermsHash(partial));
    await assert.rejects(decide(project.id,partial.id,founder.id,"RESERVE"),/INSUFFICIENT_AVAILABLE_SPOTS/);
    assert.equal(await prisma.collabLedgerEvent.count({where:{agreementId:partial.id}}),0);
    assert.ok((await prisma.collabPool.findMany({where:{projectId:project.id}})).every(p=>p.reserved===30));
    await decide(project.id,partial.id,founder.id,"CANCEL");
    const { exerciseSitePosts } = await import("../discord-site-post.fixture.js");
    await exerciseSitePosts(project.id, campaign.id, guildId, founder.id, cm.id, outsider.id, admin.id);
    globalThis.fetch=async input=>{
      const path=String(input);
      const discordId=path.split("/").at(-1);
      assert.ok(path.startsWith("https://discord.com/api/v10/guilds/"+guildId+"/members/"));
      return Response.json({user:{id:discordId,bot:false},joined_at:new Date(Date.now()-8*86400000).toISOString(),pending:false});
    };
    const [entry,again]=await Promise.all([registerProtectedInterest(campaign.id,participant.id),registerProtectedInterest(campaign.id,participant.id)]);
    assert.equal(entry.id,again.id);
    assert.equal(await prisma.protectedCollabEntry.count({where:{campaignId:campaign.id,userId:participant.id}}),1);
    await assert.rejects(registerProtectedInterest(campaign.id,cm.id),/PROJECT_OR_PARTNER_INELIGIBLE/);
    await assert.rejects(registerProtectedInterest(campaign.id,partner.id),/PROJECT_OR_PARTNER_INELIGIBLE/);
    await assert.rejects(registerProtectedInterest(campaign.id,outsider.id),/ONE_LINKED_DISCORD_ACCOUNT_REQUIRED/);
    const {publicKey,privateKey}=generateKeyPairSync("ed25519");
    const raw=publicKey.export({format:"der",type:"spki"}).subarray(-32);
    const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let value=BigInt("0x"+raw.toString("hex")),address="";
    while(value>0n){address=alphabet[Number(value%58n)]+address;value/=58n;}
    let zeros=0;while(zeros<raw.length&&raw[zeros]===0)zeros++;address="1".repeat(zeros)+address;
    const challenge=await issueWalletChallenge(campaign.id,participant.id,address);
    const signature=sign(null,Buffer.from(challenge.message),privateKey).toString("hex");
    await assert.rejects(confirmWalletProof(campaign.id,participant.id,challenge.id,"ff".repeat(64)),/INVALID_WALLET_SIGNATURE/);
    await assert.rejects(issueWalletChallenge(campaign.id,cm.id,address),/REGISTER_FIRST/);
    const proof=await confirmWalletProof(campaign.id,participant.id,challenge.id,signature);
    assert.equal(proof.address,address);
    assert.equal((await confirmWalletProof(campaign.id,participant.id,challenge.id,signature)).address,address);
    await assert.rejects(issueWalletChallenge(campaign.id,participant.id,address),/WALLET_ALREADY_LOCKED/);
    await prisma.socialAccount.create({data:{userId:outsider.id,provider:"DISCORD",providerAccountId:"123456789012345682",accessTokenEncrypted:"fixture"}});
    await registerProtectedInterest(campaign.id,outsider.id);
    await assert.rejects(confirmWalletProof(campaign.id,outsider.id,challenge.id,signature),/CHALLENGE_NOT_FOUND/);
    const second=await issueWalletChallenge(campaign.id,outsider.id,address);
    const secondSignature=sign(null,Buffer.from(second.message),privateKey).toString("hex");
    await assert.rejects(confirmWalletProof(campaign.id,outsider.id,second.id,secondSignature),/WALLET_ALREADY_ENTERED/);

    // Slice 3: advisory evidence; a legacy campaign is unaffected. The
    // opt-in row here is a disposable fixture: reservation currently opens
    // immediately, so no real pre-opening configuration interval exists yet.
    const {getMyCollectorEvidence,refreshMyCollectorEvidence,submitCollectorAppeal,listAppealCampaigns,listCollectorAppeals,resolveCollectorAppeal}=await import("./collector-evidence.service.js");
    const {hashCollectorEligibilityConfig,parseCollectorEligibilityConfig}=await import("./collector-eligibility-policy.js");
    await assert.rejects(getMyCollectorEvidence(campaign.id,participant.id),/COLLECTOR_POLICY_NOT_CONFIGURED/);
    const config=parseCollectorEligibilityConfig({enabled:true,allocationMode:"PROTECTED_COMMUNITY",policyVersion:"collector-eligibility-v1",policy:{requireHumanityProof:true}});
    await prisma.collectorEligibilityPolicy.create({data:{campaignId:campaign.id,...config,policyHash:hashCollectorEligibilityConfig(config),lockedAt:campaign.opensAt}});
    const {getCollectorEligibilityPolicy,upsertCollectorEligibilityPolicy}=await import("./collector-eligibility.service.js");
    assert.equal((await getCollectorEligibilityPolicy(founder.id,campaign.id))?.enforcementActive,false);
    await assert.rejects(getCollectorEligibilityPolicy(participant.id,campaign.id),/COLLAB_FORBIDDEN/);
    await assert.rejects(upsertCollectorEligibilityPolicy(cm.id,campaign.id,config),/COLLAB_FORBIDDEN/);
    await assert.rejects(upsertCollectorEligibilityPolicy(founder.id,campaign.id,config),/COLLECTOR_POLICY_IMMUTABLE/);
    await assert.rejects(getMyCollectorEvidence(campaign.id,cm.id),/REGISTER_FIRST/);
    const current=await getMyCollectorEvidence(campaign.id,participant.id);
    assert.equal(current.evidence.walletOwnership.state,"verified");
    assert.equal(current.evidence.duplicateEntry.state,"no_confirmed_abuse");
    assert.equal(current.evidence.humanity.state,"unavailable");
    assert.equal(current.evidence.automationAbuse.state,"unavailable");
    assert.equal(current.decision.status,"pending_review");
    assert.equal(current.enforcementActive,false);
    assert.equal((await getMyCollectorEvidence(campaign.id,outsider.id)).evidence.walletOwnership.state,"missing");
    for(const secret of [signature,address,challenge.message])assert.ok(!JSON.stringify(current).includes(secret));
    const saved=await refreshMyCollectorEvidence(campaign.id,participant.id);
    assert.ok(saved.assessmentId);
    await assert.rejects(refreshMyCollectorEvidence(campaign.id,participant.id),/COLLECTOR_REFRESH_TOO_SOON/);
    await assert.rejects(prisma.collectorAssessment.update({where:{id:saved.assessmentId},data:{status:"ELIGIBLE"}}));
    await assert.rejects(submitCollectorAppeal(campaign.id,participant.id,{reason:"Please review my wallet",humanity:"verified"}));
    const appealResults=await Promise.allSettled([
      submitCollectorAppeal(campaign.id,participant.id,{reason:"Please review my wallet"}),
      submitCollectorAppeal(campaign.id,participant.id,{reason:"Please review my wallet"}),
    ]);
    assert.equal(appealResults.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(appealResults.filter(r=>r.status==="rejected"&&String(r.reason).includes("COLLECTOR_APPEAL_ALREADY_SUBMITTED")).length,1);
    const independent=await prisma.user.create({data:{status:"ACTIVE",role:"ADMIN",isAdminApproved:true}});
    await assert.rejects(listCollectorAppeals(campaign.id,admin.id),/COLLECTOR_REVIEWER_REQUIRED/);
    await assert.rejects(listAppealCampaigns(admin.id),/COLLECTOR_REVIEWER_REQUIRED/);
    assert.deepEqual((await listAppealCampaigns(independent.id)).campaigns.find(c=>c.campaignId===campaign.id),{campaignId:campaign.id,pending:1});
    await assert.rejects(resolveCollectorAppeal(campaign.id,entry.id,founder.id,{reason:"Not a reviewer"}),/COLLECTOR_REVIEWER_REQUIRED/);
    await assert.rejects(resolveCollectorAppeal(campaign.id,entry.id,cm.id,{reason:"Not a reviewer"}),/COLLECTOR_REVIEWER_REQUIRED/);
    await assert.rejects(resolveCollectorAppeal(campaign.id,entry.id,outsider.id,{reason:"Not a reviewer"}),/COLLECTOR_REVIEWER_REQUIRED/);
    // A platform reviewer who also registered may neither see nor review a competitor.
    await prisma.user.update({where:{id:outsider.id},data:{role:"ADMIN",isAdminApproved:true}});
    await assert.rejects(listCollectorAppeals(campaign.id,outsider.id),/COLLECTOR_REVIEWER_CONFLICT/);
    assert.ok(!(await listAppealCampaigns(outsider.id)).campaigns.some(c=>c.campaignId===campaign.id));
    await assert.rejects(resolveCollectorAppeal(campaign.id,entry.id,outsider.id,{reason:"Competing registrant"}),/COLLECTOR_REVIEWER_CONFLICT/);
    await prisma.user.update({where:{id:outsider.id},data:{role:"USER",isAdminApproved:false}});
    assert.equal((await listCollectorAppeals(campaign.id,independent.id)).appeals.length,1);
    await assert.rejects(resolveCollectorAppeal(campaign.id,entry.id,independent.id,{reason:"Forced approval",status:"eligible"}));
    await assert.rejects(resolveCollectorAppeal(campaign.id,randomUUID(),independent.id,{reason:"Check wrong entry"}),/COLLECTOR_APPEAL_NOT_FOUND/);
    const reviewed=await resolveCollectorAppeal(campaign.id,entry.id,independent.id,{reason:"Rechecked available evidence; provider unavailable"});
    assert.equal(reviewed.decision.status,"pending_review");
    assert.ok(reviewed.appeal?.resolvedAt);
    await assert.rejects(resolveCollectorAppeal(campaign.id,entry.id,independent.id,{reason:"Second review attempt"}),/COLLECTOR_APPEAL_ALREADY_REVIEWED/);
    assert.equal((await listCollectorAppeals(campaign.id,independent.id)).appeals.length,0);
    assert.ok(!(await listAppealCampaigns(independent.id)).campaigns.some(c=>c.campaignId===campaign.id));
    assert.equal(await prisma.auditLog.count({where:{entityType:"CollectorAppeal",entityId:entry.id}}),2);
    assert.equal(await prisma.collectorAssessment.count({where:{entryId:entry.id}}),3);
    assert.ok(await prisma.auditLog.findFirst({where:{entityType:"CollectorAppeal",entityId:entry.id,actorUserId:independent.id}}));
    await assert.rejects(prisma.collectorAppeal.update({where:{entryId:entry.id},data:{reviewReason:"rewrite history"}}));
    await assert.rejects(prisma.protectedWalletProof.update({where:{entryId:entry.id},data:{signature:"ff".repeat(64)}}));
    await assert.rejects(prisma.protectedCollabEntry.update({where:{id:entry.id},data:{guildJoinedAt:new Date(0)}}));
    await assert.rejects(freezeProtectedSnapshot(campaign.id),/FREEZE_WINDOW_MISSED/);
    await decide(project.id,campaign.agreementId,founder.id,"CANCEL");
    await decide(project.id,campaign.agreementId,founder.id,"CANCEL");
    assert.equal((await prisma.protectedCollabCampaign.findUniqueOrThrow({where:{id:campaign.id}})).status,"CANCELLED");
    assert.ok((await prisma.collabPool.findMany({where:{projectId:project.id}})).every(p=>p.reserved===0));
    await assert.rejects(registerProtectedInterest(campaign.id,participant.id),/CAMPAIGN_NOT_AVAILABLE/);
    assert.equal(await prisma.protectedCollabEntry.count({where:{campaignId:campaign.id}}),2);
    assert.equal(await prisma.protectedWalletProof.count({where:{campaignId:campaign.id}}),1);
    assert.equal(await prisma.raffle.count({where:{projectId:project.id}}),0);
    // Backdated fixture only: create an otherwise-consistent closed campaign
    // in the disposable CI DB, rather than injecting a controllable clock into
    // the production snapshot service.
    const remaining=a.id===campaign.agreementId?b:a;
    const closesAt=new Date(Date.now()-60000);
    const opensAt=new Date(closesAt.getTime()-72*3600000);
    const createdAt=new Date(closesAt.getTime()-3600000);
    const challengeAt=new Date(createdAt.getTime()+1000);
    const expiresAt=new Date(challengeAt.getTime()+300000);
    const verifiedAt=new Date(challengeAt.getTime()+1000);
    const historical=await prisma.$transaction(async tx=>{
      await tx.collabAgreement.update({where:{id:remaining.id},data:{state:"RESERVED"}});
      await tx.collabPool.updateMany({where:{projectId:project.id},data:{reserved:30}});
      for(const tier of ["GTD","FCFS"] as const)await tx.collabLedgerEvent.create({data:{agreementId:remaining.id,tier,action:"RESERVE",count:30,actorUserId:founder.id}});
      const c=await tx.protectedCollabCampaign.create({data:{agreementId:remaining.id,termsHash:collabTermsHash(remaining),policyVersion:"raven-protected-v1",opensAt,closesAt,createdAt:opensAt}});
      const e=await tx.protectedCollabEntry.create({data:{campaignId:c.id,userId:participant.id,discordAccountId:"123456789012345680",guildJoinedAt:new Date(opensAt.getTime()-8*86400000),verifiedAt:createdAt,createdAt}});
      const nonce="b".repeat(64);
      const message=walletChallengeMessage({origin:new URL(env.WEB_ORIGIN).origin,campaignId:c.id,entryId:e.id,userId:participant.id,termsHash:c.termsHash,address,nonce,expiresAt});
      const ch=await tx.protectedWalletChallenge.create({data:{entryId:e.id,address,message,nonce,createdAt:challengeAt,expiresAt}});
      await tx.protectedWalletProof.create({data:{entryId:e.id,campaignId:c.id,challengeId:ch.id,address,signature:sign(null,Buffer.from(message),privateKey).toString("hex"),verifiedAt}});
      await tx.protectedCollabEntry.create({data:{campaignId:c.id,userId:outsider.id,discordAccountId:"123456789012345682",guildJoinedAt:new Date(opensAt.getTime()-8*86400000),verifiedAt:createdAt,createdAt}});
      return {campaign:c,entry:e};
    });
    const frozen=await freezeProtectedSnapshot(historical.campaign.id);
    assert.equal(frozen.candidateCount,1);
    assert.equal((await freezeProtectedSnapshot(historical.campaign.id)).receiptHash,frozen.receiptHash);
    const receipt=await readPublicDrawReceipt(historical.campaign.id);
    assert.equal(receipt.stage,"SNAPSHOT_FROZEN");
    assert.equal(receipt.awardsEnabled,false);
    assert.ok(JSON.stringify(receipt).includes(historical.entry.id));
    for(const secret of [address,participant.id,"123456789012345680","b".repeat(64)])assert.ok(!JSON.stringify(receipt).includes(secret));
    await assert.rejects(prisma.protectedDrawSnapshot.update({where:{campaignId:historical.campaign.id},data:{receiptHash:"0".repeat(64)}}));
    await assert.rejects(prisma.protectedDrawSnapshot.delete({where:{campaignId:historical.campaign.id}}));
    await decide(project.id,remaining.id,founder.id,"CANCEL");
    assert.equal((await readPublicDrawReceipt(historical.campaign.id)).stage,"UNAVAILABLE");
    assert.ok((await prisma.collabPool.findMany({where:{projectId:project.id}})).every(p=>p.reserved===0&&p.distributed===0));
    // Scheduled founder policy is part of partner-accepted immutable terms.
    const {partnerInbox}=await import("./community.service.js");
    const {parseCollectorSchedule}=await import("./collector-schedule-policy.js");
    const future=new Date(Date.now()+600000);
    const scheduledInput={requestId:randomUUID(),communityId:community.id,gtd:1,fcfs:1,collector:{opensAt:future.toISOString(),config}};
    await assert.rejects(propose(project.id,cm.id,scheduledInput),/COLLAB_FORBIDDEN/);
    await assert.rejects(propose(project.id,founder.id,scheduledInput),/COLLECTOR_SCHEDULE_PREVIEW_DISABLED/);
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="true";
    const scheduled=await propose(project.id,founder.id,scheduledInput);
    assert.equal((await propose(project.id,founder.id,scheduledInput)).id,scheduled.id);
    await assert.rejects(propose(project.id,founder.id,{...scheduledInput,collector:{...scheduledInput.collector,opensAt:new Date(future.getTime()+1).toISOString()}}),/REQUEST_ID_CONFLICT/);
    assert.equal((await partnerInbox(partner.id)).find(x=>x.id===scheduled.id)?.termsHash,collabTermsHash(scheduled));
    await assert.rejects(acceptProposal(partner.id,project.id,scheduled.id,collabTermsHash({...scheduled,collectorTerms:null})),/TERMS_HASH_MISMATCH/);
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="false";
    await assert.rejects(acceptProposal(partner.id,project.id,scheduled.id,collabTermsHash(scheduled)),/COLLECTOR_SCHEDULE_PREVIEW_DISABLED/);
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="true";
    await acceptProposal(partner.id,project.id,scheduled.id,collabTermsHash(scheduled));
    await assert.rejects(prisma.collabAgreement.update({where:{id:scheduled.id},data:{collectorTerms:{...parseCollectorSchedule(scheduledInput.collector),opensAt:new Date(future.getTime()+1).toISOString()}}}));
    env.COLLAB_SNAPSHOT_ENABLED="true";
    await assert.rejects(decide(project.id,scheduled.id,founder.id,"RESERVE"),/COLLECTOR_SCHEDULE_PREVIEW_DISABLED/);
    env.COLLAB_SNAPSHOT_ENABLED="false";
    await Promise.all([decide(project.id,scheduled.id,founder.id,"RESERVE"),decide(project.id,scheduled.id,founder.id,"RESERVE")]);
    const planned=await prisma.protectedCollabCampaign.findUniqueOrThrow({where:{agreementId:scheduled.id},include:{collectorEligibilityPolicy:true}});
    assert.equal(planned.opensAt.getTime(),future.getTime());
    assert.ok(planned.collectorEligibilityPolicy?.lockedAt && planned.collectorEligibilityPolicy.lockedAt<future);
    assert.equal(planned.collectorEligibilityPolicy.policyHash,hashCollectorEligibilityConfig(config));
    assert.equal((await readPublicDrawReceipt(planned.id)).stage,"SCHEDULED");
    await assert.rejects(registerProtectedInterest(planned.id,participant.id),/CAMPAIGN_CLOSED/);
    await assert.rejects(upsertCollectorEligibilityPolicy(founder.id,planned.id,config),/COLLECTOR_POLICY_IMMUTABLE/);
    await assert.rejects(prisma.collectorEligibilityPolicy.update({where:{campaignId:planned.id},data:{policyHash:"0".repeat(64)}}));
    await assert.rejects(reviewMintTarget(project.id,admin.id,{chain:"eip155:8453",address:Wallet.createRandom().address,verificationNote:"Preview lock fixture"}),/RESOLVE_COLLECTOR_PREVIEWS_FIRST/);
    const founderView=await readWorkspace(project.id,founder.id);
    assert.equal(founderView.collectorPreviewEnabled,true);
    assert.equal((await readWorkspace(project.id,cm.id)).collectorPreviewEnabled,false);
    await assert.rejects(readWorkspace(project.id,participant.id),/COLLAB_FORBIDDEN/);
    const detail=founderView.agreements.find(a=>a.id===scheduled.id)?.campaign;
    assert.equal(detail?.collectorEligibilityPolicy?.policyHash,planned.collectorEligibilityPolicy.policyHash);
    assert.ok(detail?.collectorEligibilityPolicy?.lockedAt);
    assert.ok(!JSON.stringify(founderView).includes("Please review my wallet"));
    assert.ok((await listProtectedCampaigns()).some(c=>c.id===planned.id));
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="false";
    assert.equal((await readWorkspace(project.id,founder.id)).collectorPreviewEnabled,false);
    assert.ok(!(await listProtectedCampaigns()).some(c=>c.id===planned.id));
    await assert.rejects(protectedCampaign(planned.id,participant.id),/CAMPAIGN_NOT_AVAILABLE/);
    await assert.rejects(registerProtectedInterest(planned.id,participant.id),/COLLECTOR_SCHEDULE_PREVIEW_DISABLED/);
    await decide(project.id,scheduled.id,founder.id,"CANCEL");
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="true";
    // Scheduled closed disposable fixture, with a real signed wallet proof and
    // no fabricated provider clearance. Missing evidence is pending and does
    // not change the legacy draw candidate list.
    const pastClose=new Date(Date.now()-30000), pastOpen=new Date(pastClose.getTime()-72*3600000);
    const pastSchedule=parseCollectorSchedule({opensAt:pastOpen.toISOString(),config});
    const pastEntryAt=new Date(pastClose.getTime()-3600000), pastChallengeAt=new Date(pastEntryAt.getTime()+1000), pastExpiry=new Date(pastChallengeAt.getTime()+300000);
    const closed=await prisma.$transaction(async tx=>{
      const a=await tx.collabAgreement.create({data:{requestId:randomUUID(),projectId:project.id,proposedById:founder.id,communityId:community.id,communityName:community.name,communityUrl:"https://example.org",gtd:1,fcfs:0,campaignPolicy:"raven-protected-v1",collectorTerms:pastSchedule,state:"RESERVED"}});
      const termsHash=collabTermsHash(a);
      await tx.collabAcceptance.create({data:{agreementId:a.id,acceptedById:partner.id,termsHash,acceptedAt:new Date(pastOpen.getTime()-2000)}});
      await tx.collabPool.update({where:{projectId_tier:{projectId:project.id,tier:"GTD"}},data:{reserved:1}});
      await tx.collabLedgerEvent.create({data:{agreementId:a.id,tier:"GTD",action:"RESERVE",count:1,actorUserId:founder.id}});
      const c=await tx.protectedCollabCampaign.create({data:{agreementId:a.id,termsHash,policyVersion:"raven-protected-v1",opensAt:pastOpen,closesAt:pastClose,createdAt:new Date(pastOpen.getTime()-1000)}});
      await tx.collectorEligibilityPolicy.create({data:{campaignId:c.id,...config,policyHash:pastSchedule.policyHash,lockedAt:new Date(pastOpen.getTime()-1000)}});
      const e=await tx.protectedCollabEntry.create({data:{campaignId:c.id,userId:participant.id,discordAccountId:"123456789012345680",guildJoinedAt:new Date(pastOpen.getTime()-8*86400000),verifiedAt:pastEntryAt,createdAt:pastEntryAt}});
      const nonce="c".repeat(64),message=walletChallengeMessage({origin:new URL(env.WEB_ORIGIN).origin,campaignId:c.id,entryId:e.id,userId:participant.id,termsHash,address,nonce,expiresAt:pastExpiry});
      const ch=await tx.protectedWalletChallenge.create({data:{entryId:e.id,address,message,nonce,createdAt:pastChallengeAt,expiresAt:pastExpiry}});
      await tx.protectedWalletProof.create({data:{entryId:e.id,campaignId:c.id,challengeId:ch.id,address,signature:sign(null,Buffer.from(message),privateKey).toString("hex"),verifiedAt:new Date(pastChallengeAt.getTime()+1000)}});
      return {c,e,a};
    });
    const advisory=await freezeProtectedSnapshot(closed.c.id);
    assert.equal(advisory.candidateCount,1);
    const {pendingWitnessReceipts}=await import("./snapshot.service.js");
    const queued=(await pendingWitnessReceipts()).find(row=>row.campaignId===closed.c.id);
    assert.equal(queued?.collectorPolicyHash,pastSchedule.policyHash);
    const published=await readPublicDrawReceipt(closed.c.id);
    assert.equal(published.collectorPolicyHash,pastSchedule.policyHash);
    assert.deepEqual(published.snapshot?.collectorCommitment,advisory.collectorCommitment);
    assert.ok(!JSON.stringify(published).includes(participant.id));
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="false";
    assert.ok(!(await pendingWitnessReceipts()).some(row=>row.campaignId===closed.c.id));
    await assert.rejects(issueWalletChallenge(closed.c.id,participant.id,address),/COLLECTOR_SCHEDULE_PREVIEW_DISABLED/);
    await assert.rejects(refreshMyCollectorEvidence(closed.c.id,participant.id),/COLLECTOR_SCHEDULE_PREVIEW_DISABLED/);
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="true";
    assert.ok(advisory.collectorCommitment);
    assert.equal((advisory.collectorCommitment as {pendingCount:number}).pendingCount,1);
    assert.deepEqual((advisory.collectorCommitment as {eligibleEntryIds:string[]}).eligibleEntryIds,[]);
    assert.equal((advisory.collectorCommitment as {enforcementActive:boolean}).enforcementActive,false);
    const {frozenCollectorCommitment}=await import("./collector-snapshot.service.js");
    await prisma.$transaction(async tx=>{
      const c=await tx.protectedCollabCampaign.findUniqueOrThrow({where:{id:closed.c.id},include:{agreement:true,collectorEligibilityPolicy:true}});
      const candidates=advisory.candidates as {id:string;wallet:string}[];
      await frozenCollectorCommitment(tx,c,candidates,advisory.collectorCommitment);
      await assert.rejects(frozenCollectorCommitment(tx,c,candidates,{...advisory.collectorCommitment as object,eligibleEntryIds:[closed.e.id]}),/COLLECTOR_COMMITMENT_MISMATCH/);
    });
    await assert.rejects(prisma.protectedDrawSnapshot.update({where:{campaignId:closed.c.id},data:{collectorCommitment:{eligibleEntryIds:[closed.e.id]}}}));
    await assert.rejects(refreshMyCollectorEvidence(closed.c.id,participant.id),/COLLECTOR_REVIEW_WINDOW_CLOSED/);
    await assert.rejects(prisma.collectorAssessment.create({data:{entryId:closed.e.id,campaignId:closed.c.id,policyVersion:config.policyVersion,policyHash:pastSchedule.policyHash,status:"ELIGIBLE",reasons:[],evidence:{},observedAt:pastEntryAt,expiresAt:pastExpiry}}));
    await decide(project.id,closed.a.id,founder.id,"CANCEL");
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="false";
    assert.ok((await prisma.collabPool.findMany({where:{projectId:project.id}})).every(p=>p.reserved===0&&p.distributed===0));
    const evmWallet=Wallet.createRandom(), mint=Wallet.createRandom().address;
    const target={chain:"eip155:8453",address:mint,verificationNote:"Independent test fixture mint evidence"};
    await assert.rejects(reviewMintTarget(project.id,cm.id,target),/ADMIN_REQUIRED/);
    const binding=await reviewMintTarget(project.id,admin.id,target);
    assert.equal(binding.address,mint.toLowerCase());
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="true";
    await assert.rejects(propose(project.id,founder.id,{...scheduledInput,requestId:randomUUID()}),/COLLECTOR_PREVIEW_REQUIRES_UNBOUND_PROJECT/);
    env.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED="false";
    await assert.rejects(reviewMintTarget(project.id,admin.id,{...target,chain:"eip155:1"}),/MINT_TARGET_LOCKED/);
    await assert.rejects(prisma.collabMintTarget.update({where:{projectId:project.id},data:{chain:"eip155:1"}}));
    const bound=await create();
    assert.equal(bound.mintChain,"eip155:8453");
    assert.equal(bound.mintAddress,mint.toLowerCase());
    await assert.rejects(prisma.collabAgreement.update({where:{id:bound.id},data:{mintChain:"eip155:1"}}));
    await acceptProposal(partner.id,project.id,bound.id,collabTermsHash(bound));
    await decide(project.id,bound.id,founder.id,"RESERVE");
    await decide(project.id,bound.id,founder.id,"CANCEL"); // empty campaign
    // A second project's live reservation survives every allocation in the first.
    const isolated=await prisma.project.create({data:{name:"Isolation",slug:randomUUID(),status:"APPROVED",category:"NFT"}});
    await provisionWorkspace(isolated.id,founder.id,admin.id,"Separate project for an unchangeable reservation");
    await initializePools(isolated.id,founder.id,30,30);
    await reviewMintTarget(isolated.id,admin.id,{...target,address:Wallet.createRandom().address});
    const separate=await propose(isolated.id,founder.id,{requestId:randomUUID(),communityId:community.id,gtd:30,fcfs:30});
    await acceptProposal(partner.id,isolated.id,separate.id,collabTermsHash(separate));
    await decide(isolated.id,separate.id,founder.id,"RESERVE");
    await assert.rejects(decide(project.id,separate.id,founder.id,"CANCEL"),/AGREEMENT_NOT_FOUND/);
    const evmCampaign=await prisma.protectedCollabCampaign.findUniqueOrThrow({where:{agreementId:separate.id}});
    await registerProtectedInterest(evmCampaign.id,participant.id);
    await assert.rejects(issueWalletChallenge(evmCampaign.id,participant.id,address),/INVALID_WALLET_ADDRESS_FOR_MINT_CHAIN/);
    const evmChallenge=await issueWalletChallenge(evmCampaign.id,participant.id,evmWallet.address);
    assert.equal(evmChallenge.address,evmWallet.address.toLowerCase());
    assert.ok(evmChallenge.message.includes("Mint chain: eip155:8453"));
    const evmSignature=await evmWallet.signMessage(evmChallenge.message);
    await registerProtectedInterest(evmCampaign.id,outsider.id);
    const evmDuplicate=await issueWalletChallenge(evmCampaign.id,outsider.id,evmWallet.address.toLowerCase());
    const duplicateSignature=await evmWallet.signMessage(evmDuplicate.message);
    const walletRace=await Promise.allSettled([
      confirmWalletProof(evmCampaign.id,participant.id,evmChallenge.id,evmSignature),
      confirmWalletProof(evmCampaign.id,outsider.id,evmDuplicate.id,duplicateSignature),
    ]);
    assert.equal(walletRace.filter(r=>r.status==="fulfilled").length,1);
    assert.equal(walletRace.filter(r=>r.status==="rejected"&&String(r.reason).includes("WALLET_ALREADY_ENTERED")).length,1);
    assert.equal(await prisma.protectedWalletProof.count({where:{campaignId:evmCampaign.id,address:evmWallet.address.toLowerCase()}}),1);
    await assert.rejects(decide(isolated.id,separate.id,founder.id,"CANCEL"),/BOUND_CAMPAIGN_CANCELLATION_LOCKED/);
    await assert.rejects(publishOffer(project.id,cm.id,20,30),/COLLAB_FORBIDDEN/);
    const offer=await publishOffer(project.id,founder.id,20,30);
    assert.ok((await browseOffers(partner.id,"Test")).offers.some(o=>o.id===offer.id&&o.budgetFits));
    await assert.rejects(applyOffer(cm.id,offer.id,community.id),/PARTNER_REQUIRED/);
    const applied=await applyOffer(partner.id,offer.id,community.id);
    assert.equal((await applyOffer(partner.id,offer.id,community.id)).agreementId,applied.agreementId);
    const direct=await prisma.collabAgreement.findUniqueOrThrow({where:{id:applied.agreementId}});
    assert.equal(direct.proposedById,founder.id);
    assert.equal(direct.gtd,20);
    assert.equal(direct.fcfs,30);
    await assert.rejects(decide(project.id,direct.id,founder.id,"RESERVE"),/PARTNER_ACCEPTANCE_REQUIRED/);
    await acceptProposal(partner.id,project.id,direct.id,collabTermsHash(direct));
    await decide(project.id,direct.id,founder.id,"RESERVE");
    await changeMember(project.id,founder.id,cm.id,null);
    const directCampaign=await prisma.protectedCollabCampaign.findUniqueOrThrow({where:{agreementId:direct.id}});
    await assert.rejects(registerProtectedInterest(directCampaign.id,cm.id),/PROJECT_OR_PARTNER_INELIGIBLE/);
    await assert.rejects(changeMember(project.id,founder.id,outsider.id,"CM"),/NEW_TEAM_MEMBERS_LOCKED_DURING_CAMPAIGNS/);
    await decide(project.id,direct.id,founder.id,"CANCEL");
    await closeOffer(project.id,founder.id,offer.id);
    assert.ok(!(await browseOffers(partner.id,"Test")).offers.some(o=>o.id===offer.id));
    await assert.rejects(founderAllowlist(project.id,cm.id),/FOUNDER_REQUIRED/);
    assert.equal((await founderAllowlist(project.id,founder.id)).entries.length,0);
    await assert.rejects(sealAllowlist(project.id,founder.id));
    await assert.rejects(myMintProof(project.id,participant.id),/AWARD_NOT_FOUND/);
    await assert.rejects(publishOffer(project.id,founder.id,20,30,3),/INSUFFICIENT_AVAILABLE_SPOTS/);
    const automaticOffer=await publishOffer(project.id,founder.id,10,10,1);
    const application=await applyOffer(partner.id,automaticOffer.id,community.id);
    const autoAgreement=await prisma.collabAgreement.findUniqueOrThrow({where:{id:application.agreementId}});
    await acceptProposal(partner.id,project.id,autoAgreement.id,collabTermsHash(autoAgreement));
    await assert.rejects(decide(project.id,autoAgreement.id,founder.id,"RESERVE",true),/AUTO_APPROVAL_DISABLED/);
    await decide(project.id,autoAgreement.id,founder.id,"RESERVE");
    await decide(project.id,autoAgreement.id,founder.id,"CANCEL");
    assert.equal(await prisma.protectedCollabCampaign.count({where:{agreement:{offerId:automaticOffer.id}}}),1);
    await closeOffer(project.id,founder.id,automaticOffer.id);

    // Genuine historical Quicknet signature, with a simulated HTTP transport and
    // independent witness. No live services, funds, or production records involved.
    const {QUICKNET,buildSnapshot,walletCommitment}=await import("./snapshot-policy.js");
    const {fetchVerifiedQuicknet,witnessMessage}=await import("./draw-evidence-policy.js");
    const {buildDrawEvidence}=await import("./draw-evidence.service.js");
    const {settleProtectedCampaign}=await import("./settlement.service.js");
    const {checkMintProof}=await import("./mint-manifest-policy.js");
    const {expireMissingSnapshot}=await import("./recovery.service.js");
    const {publicKey:witnessPublic,privateKey:witnessPrivate}=generateKeyPairSync("ed25519");
    const witnessKey=witnessPublic.export({format:"der",type:"spki"}).subarray(-32).toString("hex");
    Object.assign(env,{COLLAB_PLANNING_ENABLED:"true",COLLAB_SNAPSHOT_ENABLED:"true",COLLAB_EVIDENCE_ENABLED:"true",COLLAB_SETTLEMENT_ENABLED:"true",COLLAB_AUTO_APPROVAL_ENABLED:"true",COLLAB_WITNESS_URL:"https://witness.example.test/receipt",COLLAB_WITNESS_PUBLIC_KEY:witnessKey});
    const round=42;
    // https://docs.drand.love/developer/http-api/ (Quicknet round 42).
    const sig="95a9f9f5b231b7714de1553105d8ffdf3dcda24cfdb1e689319bccf79a9c8ce430a91b811fbfaf763900bc998b5d686a";
    assert.equal(sig.length,96);
    const randomness=createHash("sha256").update(Buffer.from(sig,"hex")).digest("hex");
    const info={public_key:QUICKNET.publicKey,period:3,genesis_time:QUICKNET.genesisMs/1000,hash:QUICKNET.chainHash,groupHash:"f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e",schemeID:QUICKNET.scheme,metadata:{beaconID:"quicknet"}};
    const witnesses=new Map<string,ReturnType<typeof makeWitness>>();
    function makeWitness(campaignId:string,receiptHash:string,witnessedAt:Date){
      const payload={campaignId,receiptHash,beaconRound:round,witnessedAt:witnessedAt.toISOString()};
      return {...payload,signature:sign(null,Buffer.from(witnessMessage(payload)),witnessPrivate).toString("hex")};
    }
    let invalidBeacon=false;
    globalThis.fetch=async input=>{
      const u=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
      if(u.hostname==="witness.example.test"){
        const record=witnesses.get(u.searchParams.get("campaignId")??"");
        assert.ok(record);assert.equal(u.searchParams.get("receiptHash"),record.receiptHash);
        return Response.json(record);
      }
      assert.equal(u.hostname,"drand.cloudflare.com");
      if(u.pathname.endsWith("/info"))return Response.json(info);
      assert.ok(u.pathname.endsWith("/public/42"),u.pathname);
      const signature=invalidBeacon?"00".repeat(48):sig;
      return Response.json({round,signature,randomness:createHash("sha256").update(Buffer.from(signature,"hex")).digest("hex")});
    };
    assert.deepEqual(await fetchVerifiedQuicknet(round),{round,signature:sig,randomness});
    invalidBeacon=true;
    await assert.rejects(fetchVerifiedQuicknet(round));
    invalidBeacon=false;

    const liveOffer=await publishOffer(project.id,founder.id,1,1,1);
    const liveApplication=await applyOffer(partner.id,liveOffer.id,community.id);
    const liveAgreement=await prisma.collabAgreement.findUniqueOrThrow({where:{id:liveApplication.agreementId}});
    await acceptProposal(partner.id,project.id,liveAgreement.id,collabTermsHash(liveAgreement));
    await decide(project.id,liveAgreement.id,founder.id,"RESERVE",true);
    assert.equal((await prisma.collabAgreement.findUniqueOrThrow({where:{id:liveAgreement.id}})).state,"RESERVED");
    assert.ok((await prisma.collabLedgerEvent.findMany({where:{agreementId:liveAgreement.id,action:"RESERVE"}})).every(x=>x.actorUserId===null));
    const liveCampaign=await prisma.protectedCollabCampaign.findUniqueOrThrow({where:{agreementId:liveAgreement.id}});
    await assert.rejects(expireMissingSnapshot(liveCampaign.id),/RECOVERY_DISABLED/);
    Object.assign(env,{COLLAB_RECOVERY_ENABLED:"true"});
    await assert.rejects(expireMissingSnapshot(liveCampaign.id),/SNAPSHOT_DEADLINE_NOT_PASSED/);
    await decide(project.id,liveAgreement.id,founder.id,"CANCEL");
    await closeOffer(project.id,founder.id,liveOffer.id);

    const otherWallet=Wallet.createRandom();
    const fixtureFounderId=founder.id,fixturePartnerId=partner.id;
    async function historicalFixture(id:string,gtd:number,fcfs:number,people:Array<{userId:string;discordId:string;wallet:{address:string;signMessage:(message:string)=>Promise<string>}}>){
      const agreement=await propose(project.id,fixtureFounderId,{requestId:randomUUID(),communityId:community.id,gtd,fcfs});
      await acceptProposal(fixturePartnerId,project.id,agreement.id,collabTermsHash(agreement));
      const closesAt=new Date(QUICKNET.genesisMs+(round-1)*QUICKNET.periodMs-1800000);
      const opensAt=new Date(closesAt.getTime()-72*3600000);
      const createdAt=new Date(closesAt.getTime()-3600000);
      const challengeAt=new Date(createdAt.getTime()+1000);
      const expiresAt=new Date(challengeAt.getTime()+300000);
      const verifiedAt=new Date(challengeAt.getTime()+1000);
      const frozenAt=new Date(closesAt.getTime()+1000);
      const snap=await prisma.$transaction(async tx=>{
        await tx.collabAgreement.update({where:{id:agreement.id},data:{state:"RESERVED"}});
        for(const [tier,count] of [["GTD",gtd],["FCFS",fcfs]] as const){
          if(!count)continue;
          await tx.collabPool.update({where:{projectId_tier:{projectId:project.id,tier}},data:{reserved:{increment:count}}});
          await tx.collabLedgerEvent.create({data:{agreementId:agreement.id,tier,action:"RESERVE",count,actorUserId:fixtureFounderId}});
        }
        const c=await tx.protectedCollabCampaign.create({data:{id,agreementId:agreement.id,termsHash:collabTermsHash(agreement),policyVersion:"raven-protected-v1",opensAt,closesAt,createdAt:opensAt}});
        const candidates:Array<{id:string;wallet:string}>=[];
        for(const p of people){
          const e=await tx.protectedCollabEntry.create({data:{campaignId:c.id,userId:p.userId,discordAccountId:p.discordId,guildJoinedAt:new Date(opensAt.getTime()-8*86400000),verifiedAt:createdAt,createdAt}});
          const address=p.wallet.address.toLowerCase(),nonce=randomBytes(32).toString("hex");
          const message=walletChallengeMessage({origin:new URL(env.WEB_ORIGIN).origin,campaignId:c.id,entryId:e.id,userId:p.userId,termsHash:c.termsHash,address,nonce,expiresAt,mintChain:agreement.mintChain,mintAddress:agreement.mintAddress});
          const ch=await tx.protectedWalletChallenge.create({data:{entryId:e.id,address,message,nonce,createdAt:challengeAt,expiresAt}});
          await tx.protectedWalletProof.create({data:{entryId:e.id,campaignId:c.id,challengeId:ch.id,address,signature:await p.wallet.signMessage(message),verifiedAt}});
          candidates.push({id:e.id,wallet:walletCommitment(c.id,e.id,address,nonce)});
        }
        return tx.protectedDrawSnapshot.create({data:{campaignId:c.id,...buildSnapshot({campaignId:c.id,termsHash:c.termsHash,closesAt,frozenAt,gtd,fcfs,candidates})}});
      });
      assert.equal(snap.beaconRound,round);
      witnesses.set(id,makeWitness(id,snap.receiptHash,new Date(frozenAt.getTime()+1000)));
      return snap;
    }
    const person={userId:participant.id,discordId:"123456789012345680",wallet:evmWallet};
    const other={userId:outsider.id,discordId:"123456789012345682",wallet:otherWallet};
    const first=await historicalFixture("00000000-0000-4000-8000-000000000001",2,0,[person]);
    const later=await historicalFixture("00000000-0000-4000-8000-000000000002",0,2,[person,other]);
    // Earlier closed campaign with no snapshot: it must not permanently block valid draws.
    const missing=await propose(project.id,founder.id,{requestId:randomUUID(),communityId:community.id,gtd:3,fcfs:2});
    await acceptProposal(partner.id,project.id,missing.id,collabTermsHash(missing));
    const missingClose=new Date(QUICKNET.genesisMs+(round-1)*QUICKNET.periodMs-1800000-3000);
    const missingOpen=new Date(missingClose.getTime()-72*3600000);
    const expired=await prisma.$transaction(async tx=>{
      await tx.collabAgreement.update({where:{id:missing.id},data:{state:"RESERVED"}});
      for(const [tier,count] of [["GTD",3],["FCFS",2]] as const){
        await tx.collabPool.update({where:{projectId_tier:{projectId:project.id,tier}},data:{reserved:{increment:count}}});
        await tx.collabLedgerEvent.create({data:{agreementId:missing.id,tier,action:"RESERVE",count,actorUserId:fixtureFounderId}});
      }
      return tx.protectedCollabCampaign.create({data:{agreementId:missing.id,termsHash:collabTermsHash(missing),policyVersion:"raven-protected-v1",opensAt:missingOpen,closesAt:missingClose,createdAt:missingOpen}});
    });
    await assert.rejects(expireMissingSnapshot(first.campaignId),/DRAW_RECORD_EXISTS/);
    await buildDrawEvidence(first.campaignId);
    await assert.rejects(settleProtectedCampaign(first.campaignId),/EARLIER_CAMPAIGN_UNSETTLED/);
    const recovered=await expireMissingSnapshot(expired.id);
    assert.equal(recovered.releasedGtd,3);assert.equal(recovered.releasedFcfs,2);
    assert.deepEqual(await expireMissingSnapshot(expired.id),recovered);
    assert.equal((await readPublicDrawReceipt(expired.id)).stage,"EXPIRED_NO_SNAPSHOT");
    assert.equal(await prisma.collabLedgerEvent.count({where:{agreementId:missing.id,action:"RELEASE"}}),2);
    assert.equal(await prisma.protectedCollabAward.count({where:{campaignId:expired.id}}),0);
    await assert.rejects(prisma.protectedCampaignRecovery.delete({where:{campaignId:expired.id}}));
    await assert.rejects(freezeProtectedSnapshot(expired.id),/CAMPAIGN_NOT_AVAILABLE/);
    await buildDrawEvidence(later.campaignId);
    await assert.rejects(settleProtectedCampaign(later.campaignId),/EARLIER_CAMPAIGN_UNSETTLED/);
    assert.equal(await prisma.auditLog.count({where:{entityType:"ProtectedCampaignRecovery",entityId:expired.id}}),1);
    // Fail at the final audit insert after the award and ledger writes. This
    // constraint exists only in the localhost disposable CI database.
    await prisma.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT "ci_interrupt_settlement" CHECK ("entityType" <> 'ProtectedCollabSettlement') NOT VALID`;
    try {
      await assert.rejects(settleProtectedCampaign(first.campaignId),/ci_interrupt_settlement|constraint/i);
      assert.equal(await prisma.protectedCollabSettlement.count({where:{campaignId:first.campaignId}}),0);
      assert.equal(await prisma.protectedCollabAward.count({where:{projectId:project.id}}),0);
      assert.ok((await prisma.collabPool.findMany({where:{projectId:project.id}})).every(p=>p.reserved===2&&p.distributed===0));
    } finally {
      await prisma.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT "ci_interrupt_settlement"`;
    }
    const [firstSettlement, repeated] = await Promise.all([
      settleProtectedCampaign(first.campaignId), settleProtectedCampaign(first.campaignId)]);
    assert.deepEqual(firstSettlement,repeated);
    const { processDrawEvidence } = await import("../../jobs/draw-evidence.js");
    await processDrawEvidence();
    assert.ok(await prisma.protectedCollabSettlement.findUnique({where:{campaignId:later.campaignId}}));
    assert.equal(firstSettlement.gtdCount,1);assert.equal(firstSettlement.releasedGtd,1);
    const secondSettlement=await settleProtectedCampaign(later.campaignId);
    assert.equal(secondSettlement.fcfsCount,1);assert.equal(secondSettlement.releasedFcfs,1);
    assert.equal((secondSettlement.excludedEntryIds as string[]).length,1);
    const {assertPriorWinnerExclusions}=await import("./receipt-audit.service.js");
    const publishedLater=await readPublicDrawReceipt(later.campaignId);
    assert.deepEqual(publishedLater.settlement?.excludedEntryIds,secondSettlement.excludedEntryIds);
    const laterIds=(later.candidates as {id:string}[]).map(row=>row.id);
    await assert.rejects(assertPriorWinnerExclusions(later.campaignId,laterIds,[]),/INVALID_SETTLEMENT_EXCLUSIONS/);
    await assert.rejects(assertPriorWinnerExclusions(later.campaignId,laterIds,laterIds),/INVALID_SETTLEMENT_EXCLUSIONS/);
    await assert.rejects(assertPriorWinnerExclusions(later.campaignId,laterIds,[randomUUID()]),/INVALID_SETTLEMENT_EXCLUSIONS/);
    assert.equal((await readPublicDrawReceipt(first.campaignId)).settlement?.gtdCount,1);
    assert.deepEqual(await settleProtectedCampaign(first.campaignId),firstSettlement);
    assert.equal(await prisma.protectedCollabAward.count({where:{projectId:project.id}}),2);
    assert.ok((await prisma.collabPool.findMany({where:{projectId:project.id}})).every(p=>p.reserved===0&&p.distributed===1));
    assert.equal((await founderAllowlist(project.id,founder.id)).entries.length,2);
    const {founderCampaignWinners}=await import("./settlement.service.js");
    const firstList=await founderCampaignWinners(project.id,first.campaignId,founder.id);
    assert.equal(firstList.winners.length,1);
    assert.equal(firstList.winners[0]?.tier,"GTD");
    assert.equal((await founderCampaignWinners(project.id,later.campaignId,founder.id)).winners[0]?.tier,"FCFS");
    await assert.rejects(founderCampaignWinners(project.id,later.campaignId,founder.id,firstList.winners[0]!.entryId),/INVALID_CURSOR/);
    await assert.rejects(founderCampaignWinners(isolated.id,first.campaignId,founder.id),/SETTLED_CAMPAIGN_REQUIRED/);
    for (const actor of [cm,admin,partner,participant]) {
      await assert.rejects(founderCampaignWinners(project.id,first.campaignId,actor.id),/FOUNDER_REQUIRED/);
    }
    assert.equal(await prisma.auditLog.count({where:{entityType:"ProtectedCollabSettlement",entityId:{in:[first.campaignId,later.campaignId]}}}),2);
    assert.ok((await prisma.collabPool.findMany({where:{projectId:isolated.id}})).every(p=>p.reserved===30&&p.distributed===0));
    console.log("Reconciled GTD 1 awarded / 1 released, FCFS 1 awarded / 1 released, 0 held. Recovery 3/2. Other project 30/30 held.");
    const seal=await sealAllowlist(project.id,founder.id);
    const manifest=await founderAllowlist(project.id,founder.id);
    assert.equal(manifest.final,true);assert.equal(manifest.onChainEnforced,false);
    const history=await myProtectedRegistrations(participant.id);
    const firstEntry=history.registrations[0]!;
    assert.equal(history.nextCursor,null);
    assert.deepEqual((await myProtectedRegistrations(participant.id,firstEntry.entryId)).registrations.map(r=>r.entryId),history.registrations.slice(1).map(r=>r.entryId));
    await assert.rejects(myProtectedRegistrations(outsider.id,firstEntry.entryId),/INVALID_CURSOR/);
    const preview=history.registrations.find(r=>r.campaignId===closed.c.id)?.collector;
    assert.equal(preview?.canReview,false);
    assert.equal(preview?.enforcementActive,false);
    assert.equal(preview?.policyHash,pastSchedule.policyHash);
    assert.ok(!(await myProtectedRegistrations(outsider.id)).registrations.some(r=>r.campaignId===closed.c.id));
    const awarded=history.registrations.find(r=>r.campaignId===first.campaignId);
    assert.equal(awarded?.stage,"AWARDED");assert.equal(awarded?.proofAvailable,true);
    assert.equal(awarded?.walletProof?.address,evmWallet.address.toLowerCase());
    assert.equal(history.registrations.find(r=>r.campaignId===later.campaignId)?.stage,"NOT_AWARDED");
    assert.ok(!JSON.stringify(history).includes(otherWallet.address.toLowerCase()));
    assert.ok(!JSON.stringify(history).includes("123456789012345680"));
    assert.equal((await myProtectedRegistrations(founder.id)).registrations.length,0);
    const own=await myMintProof(project.id,participant.id);
    assert.ok(own.merkleRoot&&own.proof);
    assert.equal(own.merkleRoot,seal.merkleRoot);
    assert.ok(checkMintProof(own.merkleRoot,own.proof.leaf,own.proof.proof));
    await assert.rejects(propose(project.id,founder.id,{requestId:randomUUID(),communityId:community.id,gtd:1,fcfs:0}),/ALLOWLIST_SEALED/);
    await assert.rejects(prisma.protectedCollabAward.deleteMany({where:{projectId:project.id}}));

  } finally {
    globalThis.fetch=originalFetch;
    await prisma.$disconnect();
  }
});
