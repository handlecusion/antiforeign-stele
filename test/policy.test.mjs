import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createServer } from "node:http";
import { createGuard, decisionResponse } from "antiforeign-stele";

const plain = { headers: { "user-agent": "Chrome/150" } };
const bot = { headers: { "user-agent": "GPTBot/1" } };
const click = { "x-stele-automated-click": "1" };
const fill = { "x-stele-keyless-fill": "1" };
const center = { "x-stele-repeated-center": "1" };
const driver = { "x-stele-webdriver": "1" };
const direct = { "x-stele-direct-input": "1" };
const likely = { headers: { ...click, ...fill } };

test("activity policies adjust baseline actions, explicit blocks still win", () => {
  const guard = createGuard({
    policies: { unknown: "observe", "manual-like": "allow", suspicious: "allow", "likely-automated": "block" },
  });
  assert.equal(guard.check(plain).action, "observe");
  assert.equal(guard.check({ headers: direct }).action, "allow");
  assert.equal(guard.check({ headers: center }).action, "allow");
  assert.deepEqual(guard.check(likely).blockedBy, ["activity:likely-automated"]);
  const denied = guard.check({ headers: { ...direct, ...bot.headers } });
  assert.equal(denied.activity, "manual-like");
  assert.equal(denied.status, 403);
  assert.deepEqual(denied.blockedBy, ["signal:agent"]);
});

test("allOf AND anyOf, overlapping rules, policy copies, and order-independent severity", () => {
  const rules = [
    { id: "audit-driver", action: "observe", anyOf: ["webdriver"] },
    { id: "clicks", action: "block", allOf: ["webdriver", "repeated-center"], anyOf: ["automated-click", "keyless-fill"] },
  ];
  const opts = { policies: { suspicious: "allow" }, blockOn: [], rules };
  const guard = createGuard(opts);
  const reversed = createGuard({ ...opts, rules: [...rules].reverse() });
  rules[1].allOf.splice(0);
  rules[1].action = "observe";
  opts.policies.suspicious = "block";
  opts.blockOn.push("webdriver");
  assert.equal(guard.check({ headers: { ...driver, ...center } }).action, "observe");
  assert.equal(guard.check({ headers: { ...click, ...center } }).action, "allow");
  for (const flags of [click, fill]) {
    const request = { headers: { ...driver, ...center, ...flags } };
    const result = guard.check(request);
    assert.equal(result.action, "block");
    assert.equal(reversed.check(request).action, "block");
    assert.deepEqual(result.matchedRules, ["audit-driver", "clicks"]);
    assert.deepEqual(result.blockedBy, ["rule:clicks"]);
  }
  assert.deepEqual(guard.stats().byRule, { "audit-driver": 3, clicks: 2 });
});

test("shadow applies the real policy without enforcing, switches mode on the same instance", () => {
  const guard = createGuard({
    mode: "shadow", policyId: "checkout", policyVersion: "2026.12",
    blockOn: ["automation"], rules: [{ id: "auto", allOf: ["automation"], action: "block" }],
  });
  const decision = guard.check(likely);
  assert.equal(decision.policyId, "checkout");
  assert.equal(decision.policyVersion, "2026.12");
  assert.equal(decision.wouldBlock, true);
  assert.equal(decision.action, "observe");
  assert.deepEqual(decision.blockedBy, ["signal:automation", "rule:auto"]);
  assert.equal(decisionResponse(decision), null);
  assert.equal(guard.response(new Request("https://example.test", likely)), null);
  assert.equal(guard.check(plain).action, "allow");
  guard.setMode("enforce");
  assert.equal(guard.stats().mode, "enforce");
  const blocked = guard.check(likely);
  assert.equal(decisionResponse(blocked).status, 403);
  assert.equal(guard.stats().requests, 4);
  assert.deepEqual(blocked.blockedBy, decision.blockedBy);
  guard.setMode("shadow");
  assert.throws(() => guard.setMode("auto"), TypeError);
  const s = guard.stats();
  assert.equal(s.mode, "shadow");
  assert.equal(s.byMode.enforce.blockRate, 1);
  assert.equal(s.byMode.shadow.blockRate, 0);
  assert.equal(s.byMode.shadow.wouldBlockRate, 2/3);
  assert.equal(s.blockRate, 1/4);
  assert.equal(s.wouldBlockRate, 3/4);
  assert.equal(s.allowed + s.observed + s.blocked, s.requests);
});

test("rate-only denial has a window-aware 429, simultaneous agent denial remains 403", t => {
  let now = 12_250;
  t.mock.method(Date, "now", () => now);
  const guard = createGuard({ blockOn: ["agent", "burst"], burst: { limit: 1, windowMs: 10_000 } });
  const request = new Request("https://example.test", plain);
  assert.equal(guard.response(request, "a"), null);
  const denial = guard.response(request, "a");
  assert.equal(denial.status, 429);
  assert.equal(denial.headers.get("retry-after"), "8");
  assert.equal(denial.headers.get("cache-control"), "no-store");
  now = 19_999;
  assert.equal(guard.check(plain, "a").retryAfter, 1);
  const both = guard.check(bot, "a");
  assert.equal(both.status, 403);
  assert.equal(both.retryAfter, null);
  assert.deepEqual(both.blockedBy, ["signal:agent", "signal:burst"]);
  guard.setMode("shadow");
  assert.equal(guard.response(request, "a"), null);
  assert.equal(guard.stats().rateLimited, 2);
  now++;
  assert.equal(guard.check(plain, "a").wouldBlock, false);
});

test("real Node middleware switches between pass-through, 429 and 403 without duplicate checks", async t => {
  const events = [];
  const guard = createGuard({ mode: "shadow", blockOn: ["agent", "burst"],
    burst: { limit: 1, windowMs: 60_000 }, onDecision: d => events.push(d) });
  t.mock.method(Date, "now", () => 10_100);
  const middleware = guard.middleware(() => "local-account");
  const server = createServer((req, res) => middleware(req, res, () => res.end("ok")));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  assert.equal((await fetch(url, bot)).status, 200);
  guard.setMode("enforce");
  const denial = await fetch(url, plain);
  assert.equal(denial.status, 429);
  assert.equal(denial.headers.get("retry-after"), "50");
  assert.equal((await fetch(url, bot)).status, 403);
  assert.deepEqual(events.map(d => d.status), [null, 429, 403]);
  assert.equal(guard.stats().requests, 3);
});

test("invalid modes, policies, rules, callbacks and metric identifiers fail at construction", () => {
  const rule = { id: "check", action: "block", allOf: ["agent"] };
  for (const options of [
    { mode: "silent" }, { mode: null }, { policyId: "bad\nmetric" }, { policyVersion: "" },
    { policies: [] }, { policies: null }, { policies: { manual: "allow" } }, { policies: { unknown: "deny" } },
    { rules: {} }, { rules: Array(1) }, { rules: [rule, rule] }, { rules: [{ id: "empty", action: "block" }] },
    { rules: [{ ...rule, allOf: [] }] }, { rules: [{ ...rule, anyOf: ["burst"] }] },
    { rules: [{ ...rule, action: "allow" }] }, { rules: [{ ...rule, anyOf: ["bogus"] }] },
    { rules: [{ ...rule, except: [] }] }, { onDecision: true },
  ]) assert.throws(() => createGuard(options), TypeError);
});
