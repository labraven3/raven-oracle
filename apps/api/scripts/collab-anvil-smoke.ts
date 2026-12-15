// Offline integration with the real Solidity bytecode and Raven's manifest builder.
// Only a disposable local Anvil chain; no network keys or public transactions.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ContractFactory,Contract,JsonRpcProvider} from "ethers";
import {buildMintManifest} from "../src/services/collabs/mint-manifest-policy.js";
async function main(){
 if(process.env.RAVEN_ANVIL_TEST!=="disposable-ci")throw Error("Disposable CI only");
 const provider=new JsonRpcProvider("http://127.0.0.1:8545",31337,{staticNetwork:true});
 try{
  assert.equal(await provider.send("eth_chainId",[]),"0x7a69");
  const artifact=JSON.parse(await readFile(new URL("../../../contracts/raven-mint/out/RavenMintGate.t.sol/GateHarness.json",import.meta.url),"utf8"));
  const owner=await provider.getSigner(0),alice=await provider.getSigner(1),bob=await provider.getSigner(2),outsider=await provider.getSigner(3);
  const now=(await provider.getBlock("latest"))!.timestamp;
  const gtd=now+120,fcfs=now+240,end=now+360;
  const gate=await new ContractFactory(artifact.abi,artifact.bytecode.object,owner).deploy(await owner.getAddress(),gtd,fcfs,end);
  await gate.waitForDeployment();
  const target=(await gate.getAddress()).toLowerCase();
  const rows=[{address:(await alice.getAddress()).toLowerCase(),tier:"GTD" as const},{address:(await bob.getAddress()).toLowerCase(),tier:"FCFS" as const}];
  const m=buildMintManifest("fixture","eip155:31337",target,rows);
  const deployed=new Contract(target,artifact.abi,owner);
  assert.ok(m.merkleRoot);
  const a=m.proofs.find(p=>p.tier==="GTD")!,b=m.proofs.find(p=>p.tier==="FCFS")!;
  assert.equal(await deployed.getFunction("ravenLeaf")(a.address,1),a.leaf);
  assert.equal(await deployed.getFunction("ravenLeaf")(b.address,2),b.leaf);
  await (await deployed.getFunction("pinRavenRoot")(m.merkleRoot)).wait();
  await provider.send("evm_setNextBlockTimestamp",[gtd]);await provider.send("evm_mine",[]);
  const aliceGate=new Contract(target,artifact.abi,alice),bobGate=new Contract(target,artifact.abi,bob),outsiderGate=new Contract(target,artifact.abi,outsider);
  await assert.rejects(outsiderGate.getFunction("claim").staticCall(1,a.proof));
  await assert.rejects(bobGate.getFunction("claim").staticCall(2,b.proof));
  await (await aliceGate.getFunction("claim")(1,a.proof)).wait();
  assert.equal(await deployed.getFunction("ravenClaimed")(a.address),true);
  await assert.rejects(aliceGate.getFunction("claim").staticCall(1,a.proof));
  await provider.send("evm_setNextBlockTimestamp",[fcfs]);await provider.send("evm_mine",[]);
  await (await bobGate.getFunction("claim")(2,b.proof)).wait();
  assert.equal(await deployed.getFunction("ravenClaimed")(b.address),true);
  assert.equal(await deployed.getFunction("ravenRoot")(),m.merkleRoot);
  console.log("Local Anvil: actual signed claim transactions passed with Raven-generated manifest.");
 }finally{provider.destroy();}
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
