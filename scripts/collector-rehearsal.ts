// Disposable CI only. Never import this fixture into the server or a host launcher.
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

async function main(){
  const e=process.env;
  if (e.GITHUB_ACTIONS!=="true" || e.NODE_ENV!=="test" || !e.RUNNER_TEMP ||
      e.RAVEN_COLLAB_TEST_DB!=="disposable-ci" || e.RAVEN_STAGING_MODE==="true" ||
      e.DATABASE_URL!=="postgresql://ci:ci@localhost:5432/raven_oracle" ||
      e.WEB_ORIGIN!=="http://127.0.0.1:3087" || e.COLLAB_COLLECTOR_SCHEDULE_PREVIEW_ENABLED!=="true")
    throw Error("Disposable collector browser CI required");
  const {prisma}=await import("../apps/api/src/lib/prisma.js");
  const {createAuthToken}=await import("../apps/api/src/services/auth.service.js");
  const {provisionWorkspace,initializePools,changeMember,collectorSchedulePreviewEnabled}=await import("../apps/api/src/services/collabs/workspace.service.js");
  const {parseCollectorSchedule}=await import("../apps/api/src/services/collabs/collector-schedule-policy.js");
  const {collabTermsHash}=await import("../apps/api/src/services/collabs/partner-policy.js");
  const {issueWalletChallenge,confirmWalletProof}=await import("../apps/api/src/services/collabs/wallet-proof.service.js");
  try {
    if(!collectorSchedulePreviewEnabled()) throw Error("Expected isolated advisory mode");
    const admin=async()=>prisma.user.create({data:{role:"ADMIN",status:"ACTIVE",isAdminApproved:true,adminApprovedAt:new Date(),emailVerifiedAt:new Date()}});
    const operator=await admin(),reviewer=await admin();
    const actor=async()=>prisma.user.create({data:{role:"USER",status:"ACTIVE",emailVerifiedAt:new Date()}});
    const founder=await actor(),cm=await actor(),partner=await actor();
    const project=await prisma.project.create({data:{name:"Rehearsal / Field Notes",slug:randomUUID(),status:"APPROVED",category:"NFT"}});
    const projectId=project.id;
    await provisionWorkspace(projectId,founder.id,operator.id,"Disposable rehearsal founder fixture");
    await initializePools(projectId,founder.id,40,80);
    await changeMember(projectId,founder.id,cm.id,"CM");
    const link=async(userId:string,providerAccountId:string)=>prisma.socialAccount.create({
      data:{userId,provider:"DISCORD",providerAccountId,accessTokenEncrypted:"disposable-ci-only"},
    });
    await link(partner.id,"945678901234567890");
    const { verifyTestPartner }=await import("../apps/api/src/services/discord-authority.fixture.js");
    const community=await verifyTestPartner(operator.id,project.id,{representativeId:partner.id,discordGuildId:"945678901234567891",
      name:"Rehearsal / Studio Society",officialUrl:"https://example.org",verificationNote:"Disposable CI community fixture"});
    // Pre-opened historical fixture avoids altering the clock or contacting Discord.
    // The separate proposal, partner acceptance and reservation go through the web.
    const opensAt=new Date(Date.now()-3600000),closesAt=new Date(+opensAt+72*3600000);
    const schedule=parseCollectorSchedule({opensAt:opensAt.toISOString(),config:{enabled:true,
      allocationMode:"PROTECTED_COMMUNITY",policyVersion:"collector-eligibility-v1",policy:{requireHumanityProof:true}}});
    const campaign=await prisma.$transaction(async tx=>{
      const a=await tx.collabAgreement.create({data:{projectId,proposedById:founder.id,communityId:community.id,
        requestId:randomUUID(),communityName:community.name,communityUrl:"https://example.org",gtd:4,fcfs:0,
        campaignPolicy:"raven-protected-v1",collectorTerms:schedule,state:"RESERVED"}});
      const termsHash=collabTermsHash(a);
      await tx.collabAcceptance.create({data:{agreementId:a.id,acceptedById:partner.id,termsHash,acceptedAt:new Date(+opensAt-2000)}});
      await tx.collabPool.update({where:{projectId_tier:{projectId,tier:"GTD"}},data:{reserved:4}});
      await tx.collabLedgerEvent.create({data:{agreementId:a.id,tier:"GTD",action:"RESERVE",count:4,actorUserId:founder.id}});
      const c=await tx.protectedCollabCampaign.create({data:{agreementId:a.id,termsHash,policyVersion:"raven-protected-v1",
        opensAt,closesAt,createdAt:new Date(+opensAt-1000)}});
      await tx.collectorEligibilityPolicy.create({data:{campaignId:c.id,...schedule.config,policyHash:schedule.policyHash,lockedAt:new Date(+opensAt-1000)}});
      return c;
    });
    const collectors=[];
    for (const discordAccountId of ["945678901234567892","945678901234567893"]) {
      const person=await actor();
      await link(person.id,discordAccountId);
      const row=await prisma.protectedCollabEntry.create({data:{campaignId:campaign.id,userId:person.id,discordAccountId,
        guildJoinedAt:new Date(+opensAt-8*86400000),verifiedAt:new Date()}});
      const {privateKey,publicKey}=generateKeyPairSync("ed25519");
      const raw=publicKey.export({format:"der",type:"spki"}).subarray(-32);
      const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
      let n=BigInt("0x"+raw.toString("hex")),address="";
      while(n){address=alphabet[Number(n%58n)]+address;n/=58n;}
      for(const byte of raw){if(byte!==0)break;address="1"+address;}
      const challenge=await issueWalletChallenge(campaign.id,person.id,address);
      await confirmWalletProof(campaign.id,person.id,challenge.id,sign(null,Buffer.from(challenge.message),privateKey).toString("hex"));
      collectors.push({token:await createAuthToken(person.id),entryId:row.id});
    }
    await writeFile(join(e.RUNNER_TEMP,"raven-collector-ci.json"),JSON.stringify({
      projectId,communityId:community.id,campaignId:campaign.id,collectors,
      founder:await createAuthToken(founder.id),cm:await createAuthToken(cm.id),partner:await createAuthToken(partner.id),
      reviewer:await createAuthToken(reviewer.id,"admin"),
    }),{mode:0o600,flag:"wx"});
  } finally {await prisma.$disconnect();}
}
void main().catch(error=>{console.error(error instanceof Error?error.message:"Fixture error");process.exitCode=1;});
