import { createPublicKey, verify } from "node:crypto";
import { getAddress, verifyMessage } from "ethers";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function decodeSolanaAddress(address: string): Buffer {
  if (address.length < 32 || address.length > 44) throw new Error("INVALID_SOLANA_ADDRESS");
  let value = 0n;
  for (const char of address) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) throw new Error("INVALID_SOLANA_ADDRESS");
    value = value * 58n + BigInt(digit);
  }
  const hex = value.toString(16);
  const raw = value === 0n ? Buffer.alloc(0) : Buffer.from(hex.length % 2 ? "0" + hex : hex, "hex");
  const leading = address.match(/^1*/)?.[0].length ?? 0;
  const bytes = Buffer.concat([Buffer.alloc(leading), raw]);
  if (bytes.length !== 32) throw new Error("INVALID_SOLANA_ADDRESS");
  return bytes;
}
export function verifySolanaProof(address: string, message: string, signature: string): boolean {
  try {
    if (!/^[0-9a-f]{128}$/.test(signature)) return false;
    const key = createPublicKey({key: Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),decodeSolanaAddress(address)]),format:"der",type:"spki"});
    return verify(null,Buffer.from(message,"utf8"),key,Buffer.from(signature,"hex"));
  } catch { return false; }
}
export function walletChallengeMessage(input: { origin:string; campaignId:string; entryId:string; userId:string; termsHash:string; address:string; nonce:string; expiresAt:Date; mintChain?:string|null; mintAddress?:string|null }): string {
  return [
    "Raven Oracle | Protected wallet ownership verification",
    "This signs a message only. It does not authorize a transaction, transfer, or mint.",
    "Origin: "+input.origin,
    ...(input.mintChain ? ["Mint chain: "+input.mintChain,"Reviewed mint target: "+input.mintAddress] : ["Network family: Solana"]),
    "Campaign: "+input.campaignId,
    "Entry: "+input.entryId,
    "Account: "+input.userId,
    "Terms: "+input.termsHash,
    "Public key: "+input.address,
    "Nonce: "+input.nonce,
    "Expires: "+input.expiresAt.toISOString()
  ].join("\n");
}

export function normalizeMintAddress(chain:string,address:string):string {
  if(chain==="solana:mainnet"){decodeSolanaAddress(address);if(address==="1".repeat(32))throw new Error("INVALID_ADDRESS");return address;}
  if(!/^eip155:[1-9][0-9]{0,14}$/.test(chain))throw new Error("UNSUPPORTED_CHAIN");
  if(!/^0x[0-9a-fA-F]{40}$/.test(address))throw new Error("INVALID_EVM_ADDRESS");
  const normalized=getAddress(address).toLowerCase();
  if(normalized==="0x"+"0".repeat(40))throw new Error("INVALID_ADDRESS");
  return normalized;
}
export function normalizeProofAddress(chain:string|null|undefined,address:string):string {
  return normalizeMintAddress(chain??"solana:mainnet",address);
}
export function verifyBoundWalletProof(chain:string|null|undefined,address:string,message:string,signature:string):boolean {
  if(!chain||chain==="solana:mainnet")return verifySolanaProof(address,message,signature);
  try{
    if(!/^0x[0-9a-f]{130}$/.test(signature))return false;
    return normalizeProofAddress(chain,address)===address&&verifyMessage(message,signature).toLowerCase()===address;
  }catch{return false;}
}
