export const PROTECTED_POLICY = "raven-protected-v1";
export const CAMPAIGN_HOURS = 72;
export const MIN_MEMBERSHIP_DAYS = 7;
const HOUR = 3600000;
export function campaignWindow(opensAt: Date) {
  return { opensAt, closesAt: new Date(opensAt.getTime() + CAMPAIGN_HOURS * HOUR) };
}
export function campaignIsOpen(opensAt: Date, closesAt: Date, now: Date): boolean {
  return now >= opensAt && now < closesAt;
}
export function joinedBeforeCutoff(joinedAt: Date, opensAt: Date): boolean {
  return Number.isFinite(joinedAt.getTime()) && joinedAt.getTime() <= opensAt.getTime() - MIN_MEMBERSHIP_DAYS * 24 * HOUR;
}
export function participantAllowed(actorId: string, proposerId: string, representativeId: string, hasProjectRole: boolean): boolean {
  return !hasProjectRole && actorId !== proposerId && actorId !== representativeId;
}
