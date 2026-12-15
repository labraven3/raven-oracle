/**
 * Pure allocation policy for protected collaborations.
 * This is a foundation, not an authorization boundary or persisted ledger.
 * A future transactional service must resolve the actor's project-scoped
 * role on the server, lock the budget row, and atomically record each event.
 */
export type AllocationRole = "FOUNDER" | "CM" | "PARTNER" | "AUDITOR" | "SYSTEM";
export type AllocationKind = "GTD" | "FCFS";
export type AllocationBalance = Readonly<{
  kind: AllocationKind;
  total: number;
  reserved: number;
  distributed: number;
}>;
export type AllocationAction = "RESERVE" | "RELEASE" | "DISTRIBUTE";

function isNonnegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function availableSpots(balance: AllocationBalance): number {
  const { total, reserved, distributed } = balance;
  if (![total, reserved, distributed].every(isNonnegativeInteger) || reserved > total || distributed > total - reserved) {
    throw new Error("INVALID_ALLOCATION_BALANCE");
  }
  return total - reserved - distributed;
}

export function applyAllocationAction(
  balance: AllocationBalance,
  action: AllocationAction,
  count: number,
  actor: AllocationRole,
): AllocationBalance {
  const available = availableSpots(balance);
  if (!Number.isSafeInteger(count) || count <= 0) throw new Error("INVALID_ALLOCATION_COUNT");

  // Managers and partners propose/accept agreements outside this policy.
  // Only a founder or a server-controlled approval worker can reserve.
  if (action === "RESERVE") {
    if (actor !== "FOUNDER" && actor !== "SYSTEM") throw new Error("ALLOCATION_FORBIDDEN");
    if (count > available) throw new Error("INSUFFICIENT_AVAILABLE_SPOTS");
    return { ...balance, reserved: balance.reserved + count };
  }
  // Release and distribution must follow locked agreement rules. Never expose
  // SYSTEM as a client-selectable role; it is a trusted internal principal.
  if (actor !== "SYSTEM") throw new Error("ALLOCATION_FORBIDDEN");
  if (count > balance.reserved) throw new Error("INSUFFICIENT_RESERVED_SPOTS");
  if (action === "RELEASE") return { ...balance, reserved: balance.reserved - count };
  if (action === "DISTRIBUTE") return { ...balance, reserved: balance.reserved - count, distributed: balance.distributed + count };
  throw new Error("INVALID_ALLOCATION_ACTION");
}
