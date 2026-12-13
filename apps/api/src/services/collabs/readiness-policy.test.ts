import assert from "node:assert/strict";
import {test} from "node:test";
import {httpsConfigured,readinessWarnings,type ReadinessConfig} from "./readiness-policy.js";
const baseline:ReadinessConfig={planning:false,snapshot:false,recovery:false,evidence:false,settlement:false,automation:false,mintObservation:false,aiDraft:false,discordConfigured:false,witnessConfigured:false,rpcConfigured:false,aiConfigured:false};
test("disabled flags are normal; incompatible flags warn without leaking config",()=>{
 assert.deepEqual(readinessWarnings(baseline),[]);
 const warnings=readinessWarnings({...baseline,automation:true,mintObservation:true,aiDraft:true});
 assert.ok(warnings.length>=6);
 assert.ok(warnings.some(w=>w.includes("witness")));
 assert.deepEqual(readinessWarnings({...baseline,planning:true,snapshot:true,recovery:true,evidence:true,settlement:true,automation:true,mintObservation:true,aiDraft:true,discordConfigured:true,witnessConfigured:true,rpcConfigured:true,aiConfigured:true}),[]);
});
test("only HTTPS configuration without embedded credentials passes",()=>{
 assert.equal(httpsConfigured("https://example.org/receipt"),true);
 assert.equal(httpsConfigured("http://example.org"),false);
 assert.equal(httpsConfigured("https://user:secret@example.org"),false);
 assert.equal(httpsConfigured(undefined),false);
});
