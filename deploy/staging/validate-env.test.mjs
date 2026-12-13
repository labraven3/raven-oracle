import {test} from "node:test";
import assert from "node:assert/strict";
import {validOrigin,validateStaging} from "./validate-env.mjs";
const base={STAGING_ORIGIN:"https://staging.example.test",STAGING_DB_PASSWORD:"a".repeat(48),JWT_SECRET:"b".repeat(96),...Object.fromEntries(["PLANNING","SNAPSHOT","EVIDENCE","SETTLEMENT","RECOVERY","AUTO_APPROVAL","AI_DRAFT","MINT_OBSERVATION"].map(k=>["COLLAB_"+k+"_ENABLED","false"]))};
test("staging rejects production host and unsafe flags",()=>{
 assert.equal(validOrigin("https://ravenoracle.xyz"),false);
 assert.equal(validOrigin("https://www.ravenoracle.xyz"),false);
 assert.equal(validOrigin("https://staging.example.test/path"),false);
 assert.doesNotThrow(()=>validateStaging(base));
 assert.throws(()=>validateStaging({...base,COLLAB_SETTLEMENT_ENABLED:"true"}));
 assert.throws(()=>validateStaging({...base,COLLAB_AI_DRAFT_ENABLED:"true"}));
 assert.throws(()=>validateStaging({...base,JWT_SECRET:"short"}));
 assert.throws(()=>validateStaging({...base,DISCORD_REDIRECT_URI:"https://ravenoracle.xyz/api/auth/discord/callback"}));
});
