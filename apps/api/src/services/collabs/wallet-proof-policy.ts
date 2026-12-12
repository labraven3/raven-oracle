import { createPublicKey, verify } from "node:crypto";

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
export function walletChallengeMessage(input: { origin:string; campaignId:string; entryId:string; userId:string; termsHash:string; address:string; nonce:string; expiresAt:Date }): string {
  return [
    "Raven Oracle | Protected wallet ownership verification",
    "This signs a message only. It does not authorize a transaction, transfer, or mint.",
    "Origin: "+input.origin,
    "Network family: Solana",
    "Campaign: "+input.campaignId,
    "Entry: "+input.entryId,
    "Account: "+input.userId,
    "Terms: "+input.termsHash,
    "Public key: "+input.address,
    "Nonce: "+input.nonce,
    "Expires: "+input.expiresAt.toISOString()
  ].join("\n");
}
