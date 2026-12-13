import {test} from "node:test";
import assert from "node:assert/strict";
import {checkProviders} from "./provider-preflight.mjs";
test("missing credentials do not make network requests",async()=>{
 const r=await checkProviders({},async()=>{throw Error("Unexpected network");});
 assert.ok(r.every(x=>x.status==="NOT_CONFIGURED"));
});
test("mocked read-only checks verify bot, pinned witness and exact finalized chain",async()=>{
 const key="a".repeat(64),e={DISCORD_BOT_TOKEN:"mock",COLLAB_WITNESS_URL:"https://witness.example.test/receipt",COLLAB_WITNESS_PUBLIC_KEY:key,WEB_ORIGIN:"https://stage.example.test",COLLAB_MINT_RPC_URL:"https://rpc.example.test",COLLAB_MINT_RPC_CHAIN:"eip155:84532"};
 const mock=async(url,options)=>{
  if(url.includes("discord.com")){assert.equal(options.headers.Authorization,"Bot mock");return Response.json({id:"123456789012345678",bot:true});}
  if(url.includes("witness")){assert.equal(url,"https://witness.example.test/health");return Response.json({healthy:true,publicKey:key,lastPollSucceededAt:new Date().toISOString()});}
  const body=JSON.parse(options.body);
  return Response.json({jsonrpc:"2.0",id:1,result:body.method==="eth_chainId"?"0x14a34":{hash:"0x"+"b".repeat(64),number:"0x12"}});
 };
 assert.ok((await checkProviders(e,mock)).every(x=>x.status==="REACHABLE"));
 assert.equal((await checkProviders({...e,COLLAB_WITNESS_PUBLIC_KEY:"c".repeat(64)},mock))[1].status,"CHECK_FAILED");
 assert.equal((await checkProviders({...e,COLLAB_MINT_RPC_CHAIN:"eip155:11155111"},mock))[2].status,"CHECK_FAILED");
});
