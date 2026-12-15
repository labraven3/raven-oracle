// Read-only external service checks. No credentials or provider response bodies logged.
import {secureEndpoint} from "./validate-env.mjs";
export async function checkProviders(e,request=fetch){
 const checks=[];
 const requestJson=async(url,options={})=>{
  if(!secureEndpoint(url))throw Error("INVALID_HTTPS_ENDPOINT");
  const response=await request(url,{...options,redirect:"error",signal:AbortSignal.timeout(8000),cache:"no-store"});
  if(!response.ok)throw Error("HTTP_"+response.status);
  return response.json();
 };
 async function check(name,configured,fn){
  if(!configured){checks.push({name,status:"NOT_CONFIGURED"});return;}
  try{await fn();checks.push({name,status:"REACHABLE"});}catch{checks.push({name,status:"CHECK_FAILED"});}
 }
 await check("Discord bot",Boolean(e.DISCORD_BOT_TOKEN),async()=>{
  const body=await requestJson("https://discord.com/api/v10/users/@me",{headers:{Authorization:"Bot "+e.DISCORD_BOT_TOKEN}});
  if(body?.bot!==true||!/^[0-9]{17,20}$/.test(body?.id??""))throw Error("NOT_BOT");
 });
 await check("Independent witness",Boolean(e.COLLAB_WITNESS_URL&&e.COLLAB_WITNESS_PUBLIC_KEY),async()=>{
  if(!secureEndpoint(e.COLLAB_WITNESS_URL))throw Error("INVALID_WITNESS");
  const url=new URL(e.COLLAB_WITNESS_URL);
  if(!url.pathname.endsWith("/receipt")||url.origin===e.WEB_ORIGIN)throw Error("INVALID_WITNESS");
  url.pathname=url.pathname.replace(/\/receipt$/,"/health");url.search="";
  const data=await requestJson(url.href);
  const time=Date.parse(data?.lastPollSucceededAt??"");
  if(data?.healthy!==true||data.publicKey!==e.COLLAB_WITNESS_PUBLIC_KEY||!Number.isFinite(time)||time>Date.now()+5000||Date.now()-time>=60000)throw Error("WITNESS_HEALTH_INVALID");
 });
 await check("Testnet RPC",Boolean(e.COLLAB_MINT_RPC_URL&&e.COLLAB_MINT_RPC_CHAIN),async()=>{
  if(!["eip155:11155111","eip155:84532"].includes(e.COLLAB_MINT_RPC_CHAIN))throw Error("NOT_TESTNET");
  const rpc=async(method,params)=>{const data=await requestJson(e.COLLAB_MINT_RPC_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})});if(data.jsonrpc!=="2.0"||data.id!==1||data.error||!Object.hasOwn(data,"result"))throw Error("RPC_INVALID");return data.result;};
  const id=await rpc("eth_chainId",[]);
  if(typeof id!=="string"||!/^0x[0-9a-f]+$/i.test(id)||BigInt(id)!==BigInt(e.COLLAB_MINT_RPC_CHAIN.slice(7)))throw Error("WRONG_CHAIN");
  const block=await rpc("eth_getBlockByNumber",["finalized",false]);
  if(!/^0x[0-9a-f]{64}$/i.test(block?.hash??"")||!/^0x[0-9a-f]+$/i.test(block?.number??""))throw Error("NO_FINALIZED_BLOCK");
 });
 return checks;
}
if(process.argv[1]?.endsWith("provider-preflight.mjs")){
 if(process.env.RAVEN_STAGING_MODE!=="true")throw Error("Staging mode required");
 const checks=await checkProviders(process.env);
 console.log(JSON.stringify({checks,productionReady:false,limitations:"Reachability only; no OAuth, guild membership, witness independence, signed draw or mint enforcement verified."},null,2));
 if(checks.some(c=>c.status==="CHECK_FAILED"))process.exitCode=1;
}
