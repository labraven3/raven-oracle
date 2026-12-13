import { fixedBeaconPlan } from "./snapshot-policy.js";
export function mayExpireMissingSnapshot(closesAt:Date,now:Date,hasDrawRecord:boolean):boolean {
  return !hasDrawRecord&&Number.isFinite(now.getTime())&&now>fixedBeaconPlan(closesAt).freezeBy;
}
