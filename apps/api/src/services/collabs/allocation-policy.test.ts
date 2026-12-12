import assert from "node:assert/strict";
import { test } from "node:test";
import { applyAllocationAction, availableSpots } from "./allocation-policy.js";
import type { AllocationBalance, AllocationRole } from "./allocation-policy.js";

const initial: AllocationBalance = { kind: "GTD", total: 50, reserved: 0, distributed: 0 };

test("founder reserves exact allocation; system distributes without changing total", () => {
  const reserved = applyAllocationAction(initial, "RESERVE", 50, "FOUNDER");
  assert.equal(availableSpots(reserved), 0);
  const paid = applyAllocationAction(reserved, "DISTRIBUTE", 40, "SYSTEM");
  const released = applyAllocationAction(paid, "RELEASE", 10, "SYSTEM");
  assert.deepEqual(released, { kind: "GTD", total: 50, reserved: 0, distributed: 40 });
  assert.equal(availableSpots(released), 10);
  assert.equal(initial.reserved, 0);
});

test("unprivileged roles cannot reserve, release or distribute", () => {
  for (const role of ["CM", "PARTNER", "AUDITOR"] as AllocationRole[]) {
    for (const action of ["RESERVE", "RELEASE", "DISTRIBUTE"] as const) {
      assert.throws(() => applyAllocationAction(initial, action, 1, role), /ALLOCATION_FORBIDDEN/);
    }
  }
});

test("founder cannot directly distribute or release", () => {
  const reserved = applyAllocationAction(initial, "RESERVE", 10, "FOUNDER");
  assert.throws(() => applyAllocationAction(reserved, "DISTRIBUTE", 1, "FOUNDER"), /ALLOCATION_FORBIDDEN/);
  assert.throws(() => applyAllocationAction(reserved, "RELEASE", 1, "FOUNDER"), /ALLOCATION_FORBIDDEN/);
});

test("rejects oversubscription and excess settlement", () => {
  assert.throws(() => applyAllocationAction(initial, "RESERVE", 51, "FOUNDER"), /INSUFFICIENT_AVAILABLE/);
  const reserved = applyAllocationAction(initial, "RESERVE", 10, "FOUNDER");
  assert.throws(() => applyAllocationAction(reserved, "DISTRIBUTE", 11, "SYSTEM"), /INSUFFICIENT_RESERVED/);
  assert.throws(() => applyAllocationAction(reserved, "RELEASE", 11, "SYSTEM"), /INSUFFICIENT_RESERVED/);
});

test("rejects invalid counts and balances", () => {
  for (const count of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => applyAllocationAction(initial, "RESERVE", count, "FOUNDER"), /INVALID_ALLOCATION_COUNT/);
  }
  assert.throws(() => availableSpots({ ...initial, reserved: 49, distributed: 2 }), /INVALID_ALLOCATION_BALANCE/);
});
