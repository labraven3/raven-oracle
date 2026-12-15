import { ed25519 } from "@noble/curves/ed25519";
// RFC8032 strict verification, including subgroup validation. Avoid accepting
// noncanonical, small-order or mixed-order public keys for ownership claims.
export function verifyStrictEd25519(publicKey:Uint8Array,message:Uint8Array,signature:Uint8Array):boolean{
 try{
  if(publicKey.length!==32||signature.length!==64)return false;
  const point=ed25519.ExtendedPoint.fromHex(publicKey,false);
  if(point.isSmallOrder()||!point.isTorsionFree())return false;
  const r=ed25519.ExtendedPoint.fromHex(signature.slice(0,32),false);
  if(r.isSmallOrder()||!r.isTorsionFree())return false;
  return ed25519.verify(signature,message,publicKey,{zip215:false});
 }catch{return false;}
}
