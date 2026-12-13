import {randomBytes,scryptSync} from "node:crypto";
async function main(){
 if(process.env.RAVEN_STAGING_MODE!=="true")throw Error("Staging mode required.");
 const db=new URL(process.env.DATABASE_URL??"");
 if(db.hostname!=="db"||db.port!=="5432"||db.pathname!=="/raven_collab_staging"||db.username!=="raven_staging")throw Error("Dedicated staging DB required.");
 const email=process.argv[2]?.trim().toLowerCase();
 if(!email||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw Error("Valid admin email required.");
 const {prisma}=await import("../../apps/api/src/lib/prisma.js");
 try{
  const password="Rv9-"+randomBytes(24).toString("hex");
  const salt=randomBytes(16);
  const passwordHash="scrypt$"+salt.toString("hex")+"$"+scryptSync(password,salt,64).toString("hex");
  await prisma.$transaction(async tx=>{
   await tx.$queryRaw`SELECT pg_advisory_xact_lock(82460201)::text`;
   if(await tx.user.count({where:{role:"ADMIN"}}))throw Error("An administrator already exists. Use normal account management.");
   if(await tx.user.findUnique({where:{email}}))throw Error("Email already exists; will not promote an existing account.");
   await tx.user.create({data:{email,passwordHash,emailVerifiedAt:new Date(),role:"ADMIN",status:"ACTIVE",isAdminApproved:true,adminApprovedAt:new Date(),displayName:"Staging administrator"}});
  });
  console.log("Staging administrator created. Save this one-time generated password privately.");
  console.log("Email: "+email+"\nPassword: "+password);
 }finally{await prisma.$disconnect();}
}
void main().catch(e=>{console.error(e instanceof Error?e.message:"Bootstrap failed");process.exitCode=1;});
