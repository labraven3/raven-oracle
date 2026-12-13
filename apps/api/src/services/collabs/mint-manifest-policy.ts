import { AbiCoder,concat,keccak256,toUtf8Bytes } from "ethers";
import { normalizeMintAddress } from "./wallet-proof-policy.js";
import { canonicalAllowlist } from "./settlement-policy.js";
type Row={address:string;tier:"GTD"|"FCFS"};
const abi=AbiCoder.defaultAbiCoder();
const pair=(a:string,b:string)=>keccak256(concat(a<b?[a,b]:[b,a]));
export function mintLeaf(chain:string,target:string,row:Row){
 if(!/^eip155:[1-9][0-9]{0,14}$/.test(chain)||!/^0x[0-9a-f]{40}$/.test(target)||!/^0x[0-9a-f]{40}$/.test(row.address))throw Error("INVALID_EVM_MINT_LEAF");
 return keccak256(keccak256(abi.encode(["uint256","address","address","uint8"],[BigInt(chain.slice(7)),target,row.address,row.tier==="GTD"?1:2])));
}
// Metaplex Core Candy Guard allowList hashes the minter base58 UTF-8 string.
// Two separate roots preserve the Raven GTD/FCFS tier partition. Guard roots
// themselves do not bind the chain or target; the Raven manifest commitment does.
function metaplexTier(chain:string,rows:readonly Row[],tier:Row["tier"]){
 const entries=rows.filter(r=>r.tier===tier);
 for(const r of entries)normalizeMintAddress(chain,r.address);
 if(!entries.length)return {tier,root:null,entries:[] as {address:string;leaf:string;proof:string[]}[]};
 const leaves=entries.map(r=>keccak256(toUtf8Bytes(r.address)));
 const levels=[leaves];
 while(levels.at(-1)!.length>1){const level=levels.at(-1)!,next:string[]=[];for(let i=0;i<level.length;i+=2)next.push(i+1<level.length?pair(level[i]!,level[i+1]!):level[i]!);levels.push(next);}
 const proofs=entries.map((r,index)=>{let pos=index;const proof:string[]=[];for(let i=0;i<levels.length-1;i++){const sibling=pos%2===0?pos+1:pos-1;if(sibling<levels[i]!.length)proof.push(levels[i]![sibling]!);pos=Math.floor(pos/2);}return {address:r.address,leaf:leaves[index]!,proof};});
 return {tier,root:levels.at(-1)![0]!,entries:proofs};
}
export function buildMintManifest(projectId:string,chain:string,target:string,rows:readonly Row[]){
 const list=canonicalAllowlist(projectId,chain,target,rows);
 if(!list.entries.length)throw Error("EMPTY_ALLOWLIST");
 if(!chain.startsWith("eip155:")){
  if(chain!=="solana:mainnet"&&chain!=="solana:devnet")throw Error("UNSUPPORTED_CHAIN");
  normalizeMintAddress(chain,target);
  return {...list,merkleRoot:null,leafEncoding:null,proofs:[] as Array<{address:string;tier:"GTD"|"FCFS";leaf:string;proof:string[]}>,metaplexCore:{version:"raven-metaplex-core-v1",leafEncoding:"keccak256(UTF8(base58 wallet))",tiers:[metaplexTier(chain,list.entries,"GTD"),metaplexTier(chain,list.entries,"FCFS")],onChainEnforced:false}};
 }
 const leaves=list.entries.map(row=>mintLeaf(chain,target,row));
 const levels=[leaves];
 while(levels[levels.length-1]!.length>1){
  const level=levels[levels.length-1]!,next:string[]=[];
  for(let i=0;i<level.length;i+=2)next.push(i+1<level.length?pair(level[i]!,level[i+1]!):level[i]!);
  levels.push(next);
 }
 const proofs=list.entries.map((row,index)=>{
  const proof:string[]=[];let pos=index;
  for(let i=0;i<levels.length-1;i++){
   const sibling=pos%2===0?pos+1:pos-1;
   if(sibling<levels[i]!.length)proof.push(levels[i]![sibling]!);
   pos=Math.floor(pos/2);
  }
  return {...row,leaf:leaves[index]!,proof};
 });
 return {...list,metaplexCore:null,merkleRoot:levels[levels.length-1]![0]!,leafEncoding:"keccak256(keccak256(abi.encode(uint256 chainId,address mintContract,address wallet,uint8 tier)))",proofs};
}
export function checkMintProof(root:string,leaf:string,proof:readonly string[]){return proof.reduce((acc,node)=>pair(acc,node),leaf)===root;}
