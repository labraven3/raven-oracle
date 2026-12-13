import {test} from "node:test";
import assert from "node:assert/strict";
import {validOrigin,validateStaging} from "./validate-env.mjs";
const base={STAGING_ORIGIN:"https://staging.example.test",STAGING_DB_PASSWORD:"a".repeat(48),JWT_SECRET:"b".repeat(96),...Object.fromEntries(["PLANNING","SNAPSHOT","EVIDENCE","SETTLEMENT","RECOVERY","AUTO_APPROVAL","AI_DRAFT","MINT_OBSERVATION"].map(k=>["COLLAB_"+k+"_ENABLED","false"]))};
test("staging rejects production host and unsafe flags",()=>{
 assert.equal(validOrigin("https://ravenoracle.xyz"),false);
 assert.equal(validOrigin("https://www.ravenoracle.xyz"),false);
 assert.equal(validOrigin("https://ravenoracle.xyz."),false);
 assert.equal(validOrigin("https://staging.example.test/path"),false);
 assert.doesNotThrow(()=>validateStaging(base));
 assert.throws(()=>validateStaging({...base,COLLAB_SETTLEMENT_ENABLED:"true"}));
 assert.throws(()=>validateStaging({...base,COLLAB_AI_DRAFT_ENABLED:"true"}));
 assert.throws(()=>validateStaging({...base,JWT_SECRET:"short"}));
 assert.throws(()=>validateStaging({...base,DISCORD_REDIRECT_URI:"https://ravenoracle.xyz/api/auth/discord/callback"}));
});

test("witness needs a distinct origin and RPC needs HTTPS and a testnet",()=>{
 const ready={...base,COLLAB_PLANNING_ENABLED:"true",COLLAB_SNAPSHOT_ENABLED:"true",COLLAB_EVIDENCE_ENABLED:"true",COLLAB_WITNESS_PUBLIC_KEY:"a".repeat(64)};
 assert.throws(()=>validateStaging({...ready,COLLAB_WITNESS_URL:base.STAGING_ORIGIN+"/receipt"}));
 assert.throws(()=>validateStaging({...ready,COLLAB_WITNESS_URL:"https://user:pass@witness.example.test/receipt"}));
 assert.doesNotThrow(()=>validateStaging({...ready,COLLAB_WITNESS_URL:"https://witness.example.test/receipt"}));
 assert.throws(()=>validateStaging({...base,COLLAB_MINT_OBSERVATION_ENABLED:"true",COLLAB_MINT_RPC_CHAIN:"eip155:1",COLLAB_MINT_RPC_URL:"https://rpc.example.test"}));
 assert.doesNotThrow(()=>validateStaging({...base,COLLAB_MINT_OBSERVATION_ENABLED:"true",COLLAB_MINT_RPC_CHAIN:"eip155:84532",COLLAB_MINT_RPC_URL:"https://rpc.example.test"}));
});
