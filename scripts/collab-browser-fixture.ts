// CI-only fixture. No production data or external service credentials.
import {writeFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
async function main(){
 if(process.env.RAVEN_COLLAB_TEST_DB!=="disposable-browser-ci"||process.env.NODE_ENV!=="test")throw Error("Browser fixture is CI only");
 const db=new URL(process.env.DATABASE_URL??"");
 if(db.hostname!=="localhost"||db.port!=="5432"||db.pathname!=="/raven_oracle"||db.username!=="ci")throw Error("Disposable DB required");
 const output=process.env.RAVEN_BROWSER_FIXTURE_FILE;
 if(!output)throw Error("Fixture output file required");
 const {prisma}=await import("../apps/api/src/lib/prisma.js");
 try{
  const {createAuthToken}=await import("../apps/api/src/services/auth.service.js");
  const {provisionWorkspace,initializePools,changeMember}=await import("../apps/api/src/services/collabs/workspace.service.js");
  const {verifyCommunity}=await import("../apps/api/src/services/collabs/community.service.js");
  const {reviewMintTarget}=await import("../apps/api/src/services/collabs/mint-target.service.js");
  // The moderation portal requires explicit approval, not just the ADMIN role.
  // Match the approved staging bootstrap account without changing runtime authorization.
  const admin=await prisma.user.create({data:{role:"ADMIN",status:"ACTIVE",isAdminApproved:true,adminApprovedAt:new Date(),emailVerifiedAt:new Date()}});
  const pendingAdmin=await prisma.user.create({data:{role:"ADMIN",status:"ACTIVE",isAdminApproved:false}});
  const [founder,partner,cm,participant]=await Promise.all(Array.from({length:4},()=>prisma.user.create({data:{role:"USER",status:"ACTIVE"}})));
  if(!admin||!founder||!partner||!cm||!participant)throw Error("Fixture actors unavailable");
  await prisma.socialAccount.create({data:{userId:partner.id,provider:"DISCORD",providerAccountId:"123456789012345679"}});
  const project=await prisma.project.create({data:{name:"Raven Browser Fixture",slug:randomUUID(),category:"NFT",status:"APPROVED"}});
  await provisionWorkspace(project.id,founder.id,admin.id,"Independent simulated browser fixture evidence");
  await initializePools(project.id,founder.id,50,50);
  await changeMember(project.id,founder.id,cm.id,"CM");
  await reviewMintTarget(project.id,admin.id,{chain:"eip155:84532",address:"0x"+"12".repeat(20),verificationNote:"Simulated testnet target for browser fixture only"});
  const community=await verifyCommunity(admin.id,{name:"Raven Test Community",officialUrl:"https://example.org",discordGuildId:"123456789012345678",representativeId:partner.id,verificationNote:"Independent simulated browser fixture evidence"});
  await writeFile(output,JSON.stringify({projectId:project.id,communityId:community.id,founder:await createAuthToken(founder.id),partner:await createAuthToken(partner.id),cm:await createAuthToken(cm.id),participant:await createAuthToken(participant.id),admin:await createAuthToken(admin.id,"admin"),pendingAdmin:await createAuthToken(pendingAdmin.id,"admin")}),{mode:0o600,flag:"wx"});
 }finally{await prisma.$disconnect();}
}
void main().catch(e=>{console.error(e instanceof Error?e.message:"Fixture failed");process.exitCode=1;});
