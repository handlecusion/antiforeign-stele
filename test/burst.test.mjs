import assert from "node:assert/strict";
import test from "node:test";
import { assertDecision } from "./decision.mjs";
import { createGuard } from "antiforeign-stele";

const req = { headers: { "user-agent": "Mozilla/5.0" } };
const burst = { limit: 2, windowMs: 1_000, maxKeys: 2 };

test("a burst starts after the limit and expires on the next fixed window", t => {
  let now = 10_400;
  t.mock.method(Date, "now", () => now);
  const guard = createGuard({ burst });
  assert.equal(guard.check(req, "a").action, "allow");
  assert.equal(guard.check(req, "a").action, "allow");
  assert.equal(guard.check(req, "b").action, "allow");
  now = 10_999;
  assertDecision(guard.check(req, "a"), {
    action: "observe", agent: null, tool: null, activity: "unknown", signals: ["burst"],
  });
  assert.equal(guard.stats().burst.trackedKeys, 2);
  now = 11_000;
  assert.equal(guard.stats().burst.trackedKeys, 0);
  assert.equal(guard.check(req, "a").action, "allow");
  assert.equal(guard.stats().signals.burst, 1);
});

test("key churn is bounded and preserves existing counts without a shared fallback", t => {
  t.mock.method(Date, "now", () => 10_000);
  const guard = createGuard({ burst: { limit: 1, windowMs: 1_000 } });
  for (let i = 0; i < 10_000; i++) {
    assert.equal(guard.check(req, "visitor-" + i).action, "allow");
  }
  assert.equal(guard.check(req, "visitor-0").action, "observe");
  assert.equal(guard.check(req, "visitor-9999").action, "allow");
  assert.deepEqual(guard.stats().burst, { trackedKeys: 1024, skipped: 8977, skippedBy: { missing: 0, invalid: 0, capacity: 8977 } });
  assert.ok(!JSON.stringify(guard.stats()).includes("visitor-"));
});

test("missing or invalid keys skip only the counter, never the agent policy", () => {
  const guard = createGuard({ burst });
  for (const key of [undefined, "", "x".repeat(129), 42]) {
    assert.equal(guard.check(req, key).action, "allow");
  }
  assert.equal(guard.check({ headers: { "user-agent": "GPTBot" } }).action, "block");
  assert.deepEqual(guard.stats().burst, { trackedKeys: 0, skipped: 5, skippedBy: { missing: 2, invalid: 3, capacity: 0 } });
});

test("opt-in burst blocking uses the application's key in Node middleware", t => {
  t.mock.method(Date, "now", () => 10_000);
  const guard = createGuard({ burst, blockOn: ["agent", "burst"] });
  const protect = guard.middleware(request => request.activityKey);
  const res = { end() {}, setHeader() {} };
  let passed = 0;
  for (const activityKey of ["a", "b", "a", "a"]) {
    protect({ ...req, activityKey }, res, () => passed++);
  }
  assert.equal(passed, 3);
  assert.equal(res.statusCode, 429);
  assert.equal(guard.stats().blocked, 1);
});
