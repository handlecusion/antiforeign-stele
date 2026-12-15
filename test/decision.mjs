import assert from "node:assert/strict";

// Check the complete default decision schema, with per-case overrides.
export function assertDecision(result, expected) {
  const blocked = expected.action === "block";
  assert.ok(Number.isFinite(result.durationMs) && result.durationMs >= 0);
  assert.deepEqual(result, {
    policyId: "default", policyVersion: "1", mode: "enforce",
    wouldBlock: blocked, blockedBy: [], matchedRules: [],
    status: blocked ? 403 : null, retryAfter: null, sdk: "missing",
    durationMs: result.durationMs, ...expected,
  });
}
