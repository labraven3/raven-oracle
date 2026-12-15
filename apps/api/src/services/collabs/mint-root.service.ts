import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { CollabError,lockProject,membership } from "./workspace.service.js";
import { observeMintRoot } from "./mint-root-policy.js";
export async function inspectMintRoot(projectId:string,actorId:string){
 if(env.COLLAB_MINT_OBSERVATION_ENABLED!=="true")throw new CollabError(503,"MINT_OBSERVATION_DISABLED");
 const seal=await prisma.$transaction(async tx=>{
  await lockProject(tx,projectId);await membership(tx,projectId,actorId,["FOUNDER"]);
  const row=await tx.collabSealedAllowlist.findUnique({where:{projectId}});
  if(!row||!row.merkleRoot||!row.chain.startsWith("eip155:"))throw new CollabError(409,"SEALED_EVM_MANIFEST_REQUIRED");
  return row;
 });
 // Operators configure a single trusted chain/RPC pair. No user-supplied URLs.
 if(!env.COLLAB_MINT_RPC_URL||env.COLLAB_MINT_RPC_CHAIN!==seal.chain)throw new CollabError(503,"MINT_RPC_NOT_CONFIGURED_FOR_CHAIN");
 const url=new URL(env.COLLAB_MINT_RPC_URL);
 if(url.protocol!=="https:"||url.username||url.password)throw new CollabError(503,"INVALID_MINT_RPC_CONFIGURATION");
 const rpc=async(method:string,params:unknown[]):Promise<unknown>=>{
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(6000),redirect:"error",cache:"no-store"});
  if(!response.ok)throw Error("RPC_UNAVAILABLE");
  const body=await response.json() as {jsonrpc?:unknown;id?:unknown;error?:unknown;result?:unknown};
  if(body.jsonrpc!=="2.0"||body.id!==1||body.error||!Object.hasOwn(body,"result"))throw Error("RPC_INVALID_RESPONSE");
  return body.result;
 };
 try{return await observeMintRoot(rpc,{chain:seal.chain,target:seal.address,root:seal.merkleRoot!});}
 catch{throw new CollabError(503,"MINT_ROOT_OBSERVATION_UNAVAILABLE");}
}
