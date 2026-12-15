import {id,keccak256} from "ethers";
const ROOT_SELECTOR=id("ravenRoot()").slice(0,10);
const HASH=/^0x[0-9a-fA-F]{64}$/;
const QUANTITY=/^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/;
type Rpc=(method:string,params:unknown[])=>Promise<unknown>;

export async function observeMintRoot(rpc:Rpc,input:{chain:string;target:string;root:string}){
 if(!/^eip155:[1-9][0-9]{0,14}$/.test(input.chain)||!/^0x[0-9a-f]{40}$/.test(input.target)||!HASH.test(input.root))throw Error("INVALID_MINT_BINDING");
 const chain=await rpc("eth_chainId",[]);
 if(typeof chain!=="string"||!QUANTITY.test(chain)||BigInt(chain)!==BigInt(input.chain.slice(7)))throw Error("RPC_CHAIN_MISMATCH");
 // Use a finalized block and recheck its hash; never fall back to latest.
 const block=await rpc("eth_getBlockByNumber",["finalized",false]) as {number?:unknown;hash?:unknown}|null;
 if(!block||typeof block.number!=="string"||!QUANTITY.test(block.number)||typeof block.hash!=="string"||!HASH.test(block.hash))throw Error("FINALIZED_BLOCK_UNAVAILABLE");
 const code=await rpc("eth_getCode",[input.target,block.number]);
 if(typeof code!=="string"||!/^0x(?:[0-9a-fA-F]{2})+$/.test(code))throw Error("MINT_CONTRACT_CODE_UNAVAILABLE");
 const raw=await rpc("eth_call",[{to:input.target,data:ROOT_SELECTOR},block.number]);
 if(typeof raw!=="string"||!HASH.test(raw))throw Error("MINT_ROOT_RESPONSE_INVALID");
 const confirmed=await rpc("eth_getBlockByNumber",[block.number,false]) as {hash?:unknown}|null;
 if(!confirmed||confirmed.hash!==block.hash)throw Error("RPC_BLOCK_CHANGED");
 const observedRoot=raw.toLowerCase(),expectedRoot=input.root.toLowerCase();
 return {chain:input.chain,target:input.target,expectedRoot,observedRoot,blockNumber:BigInt(block.number).toString(),blockHash:block.hash,codeHash:keccak256(code),rootMatches:observedRoot===expectedRoot,onChainEnforced:false,checkedAt:new Date().toISOString()};
}
