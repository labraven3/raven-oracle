// Validate before passing any environment into Compose. No secrets printed.
export function validOrigin(value) {
 try{
  const u=new URL(value);
  return u.protocol==="https:"&&!u.username&&!u.password&&u.origin===value&&u.hostname.includes(".")&&!u.hostname.endsWith(".")&&u.hostname!=="ravenoracle.xyz"&&u.hostname!=="www.ravenoracle.xyz"&&u.hostname!=="localhost";
 }catch{return false;}
}
export function secureEndpoint(value){try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.hash;}catch{return false;}}
export function validateStaging(e){
 if(!validOrigin(e.STAGING_ORIGIN))throw Error("Use a distinct HTTPS staging origin, not the production website.");
 if(!/^[a-f0-9]{48}$/.test(e.STAGING_DB_PASSWORD??""))throw Error("Invalid staging database secret.");
 if(!/^[a-f0-9]{96}$/.test(e.JWT_SECRET??""))throw Error("Invalid staging JWT secret.");
 for(const k of ["PLANNING","SNAPSHOT","EVIDENCE","SETTLEMENT","RECOVERY","AUTO_APPROVAL","AI_DRAFT","MINT_OBSERVATION"]){
  const v=e["COLLAB_"+k+"_ENABLED"];
  if(v!=="true"&&v!=="false")throw Error("Invalid or missing staging flag: "+k);
 }
 if(e.COLLAB_AI_DRAFT_ENABLED==="true")throw Error("Paid AI calls are not permitted in this staging stack.");
 if(e.COLLAB_MINT_OBSERVATION_ENABLED==="true"&&(!["eip155:11155111","eip155:84532"].includes(e.COLLAB_MINT_RPC_CHAIN)||!secureEndpoint(e.COLLAB_MINT_RPC_URL)))throw Error("Staging mint observation requires Sepolia or Base Sepolia.");
 if(e.DISCORD_REDIRECT_URI&&e.DISCORD_REDIRECT_URI!==e.STAGING_ORIGIN+"/api/auth/discord/callback")throw Error("Discord callback must match staging origin.");
 if(e.X_REDIRECT_URI&&e.X_REDIRECT_URI!==e.STAGING_ORIGIN+"/api/auth/x/callback")throw Error("X callback must match staging origin.");
 if(e.COLLAB_SNAPSHOT_ENABLED==="true"&&e.COLLAB_PLANNING_ENABLED!=="true")throw Error("Snapshot requires planning.");
 if(e.COLLAB_EVIDENCE_ENABLED==="true"&&(e.COLLAB_SNAPSHOT_ENABLED!=="true"||!secureEndpoint(e.COLLAB_WITNESS_URL)||!validOrigin(new URL(e.COLLAB_WITNESS_URL).origin)||new URL(e.COLLAB_WITNESS_URL).origin===e.STAGING_ORIGIN||!new URL(e.COLLAB_WITNESS_URL).pathname.endsWith("/receipt")||!/^[a-f0-9]{64}$/.test(e.COLLAB_WITNESS_PUBLIC_KEY??"")))throw Error("Evidence requires snapshot and an independently configured HTTPS witness.");
 if(e.COLLAB_SETTLEMENT_ENABLED==="true"&&e.COLLAB_EVIDENCE_ENABLED!=="true")throw Error("Settlement requires evidence.");
 if(e.COLLAB_AUTO_APPROVAL_ENABLED==="true"&&e.COLLAB_SETTLEMENT_ENABLED!=="true")throw Error("Automation requires settlement.");
 if(e.COLLAB_RECOVERY_ENABLED==="true"&&e.COLLAB_SNAPSHOT_ENABLED!=="true")throw Error("Recovery requires snapshot.");
}
if(process.argv[1]&&process.argv[1].endsWith("validate-env.mjs")){
 try{validateStaging(process.env);console.log("Staging configuration validated.");}catch(e){console.error("Staging configuration rejected:",e.message);process.exitCode=1;}
}
