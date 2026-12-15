import assert from "node:assert/strict";
import {test} from "node:test";
import {id} from "ethers";
import {observeMintRoot} from "./mint-root-policy.js";
const root="0x"+"ab".repeat(32),hash="0x"+"cd".repeat(32);
const input={chain:"eip155:8453",target:"0x"+"12".repeat(20),root};
function fixture(options:{chain?:string;code?:string;root?:string;reorg?:boolean}={}){
 return async(method:string,params:unknown[])=>{
  switch(method){
   case "eth_chainId":return options.chain??"0x2105";
   case "eth_getBlockByNumber":return {number:"0x123",hash:options.reorg&&params[0]!=="finalized"?root:hash};
   case "eth_getCode":assert.deepEqual(params,[input.target,"0x123"]);return options.code??"0x6000";
   case "eth_call":assert.deepEqual(params,[{to:input.target,data:id("ravenRoot()").slice(0,10)},"0x123"]);return options.root??root;
   default:throw Error("UNEXPECTED_RPC_METHOD");
  }
 };
}
test("observes exact root at finalized block without claiming mint enforcement",async()=>{
 const observed=await observeMintRoot(fixture(),input);
 assert.equal(observed.rootMatches,true);assert.equal(observed.onChainEnforced,false);assert.equal(observed.blockNumber,"291");
 assert.equal((await observeMintRoot(fixture({root:hash}),input)).rootMatches,false);
});
test("rejects wrong chain, absent code, invalid return and changed block",async()=>{
 await assert.rejects(observeMintRoot(fixture({chain:"0x1"}),input),/RPC_CHAIN_MISMATCH/);
 await assert.rejects(observeMintRoot(fixture({code:"0x"}),input),/MINT_CONTRACT_CODE_UNAVAILABLE/);
 await assert.rejects(observeMintRoot(fixture({root:"0x1234"}),input),/MINT_ROOT_RESPONSE_INVALID/);
 await assert.rejects(observeMintRoot(fixture({reorg:true}),input),/RPC_BLOCK_CHANGED/);
});
