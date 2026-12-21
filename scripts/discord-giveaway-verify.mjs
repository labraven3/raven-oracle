// Independent offline replay. Reads a single receipt JSON object from stdin.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const { terms, seed, commitment, snapshot, tickets, winners, replacements = [] } = JSON.parse(readFileSync(0, "utf8"));
const hash = values => createHash("sha256").update(JSON.stringify(values)).digest("hex");
assert(Array.isArray(terms) && terms.length === 12 && terms[0] === "raven-v1", "Invalid terms");
const count = terms[9];
assert(Number.isInteger(count) && count >= 1 && count <= 10, "Invalid winner count");
assert(typeof seed === "string" && /^[a-f0-9]{64}$/.test(seed), "Invalid seed");
assert(Array.isArray(tickets) && tickets.length <= 1000 && new Set(tickets).size === tickets.length &&
  tickets.every(t => typeof t === "string" && /^[a-f0-9]{32}$/.test(t)), "Invalid or duplicate tickets");
assert.equal(hash([...terms, seed]), commitment, "Opening commitment mismatch");
assert.equal(hash([commitment, tickets.sort()]), snapshot, "Entry snapshot mismatch");
const ranked = tickets.map(t => hash([seed, snapshot, t]) + t).sort().map(item => item.slice(64));
assert.deepEqual(ranked.slice(0, count), winners, "Original winners mismatch");
assert(Array.isArray(replacements) && replacements.length <= winners.length, "Invalid replacement count");
const current = [...winners];
for (const [index, { prior, next }] of replacements.entries()) {
  const slot = current.indexOf(prior);
  assert(slot >= 0 && winners.includes(prior), "Invalid replacement target");
  assert(next && ranked[count + index] === next, "Unexpected alternate");
  current[slot] = next;
}
console.log("Commitment, snapshot and supplied ranking results match. Current tickets:", current.join(", "));
