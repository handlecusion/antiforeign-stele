import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { createGuard, requestHeaders, sdkProtocol } from "antiforeign-stele";
import { observeAutomation } from "antiforeign-stele/browser";
import { renderPrometheus, prometheusContentType } from "antiforeign-stele/metrics";

const plain = { headers: {} };
const bot = { headers: { "user-agent": "GPTBot/1.0" } };

test("SDK coverage distinguishes a quiet active observer, missing integration and unknown protocol", () => {
  const guard = createGuard();
  const monitor = observeAutomation({ addEventListener() {}, removeEventListener() {} });
  const quiet = monitor.inspect();
  assert.deepEqual(quiet.headers, { "x-stele-sdk": sdkProtocol });
  assert.equal(guard.check(quiet).sdk, "current");
  monitor.stop();
  assert.equal(guard.check(monitor.inspect()).sdk, "missing");
  const newer = guard.check({ headers: { "x-stele-sdk": "future" } });
  assert.equal(newer.sdk, "unsupported");
  assert.equal(newer.action, "allow");
  const result = guard.check(bot);
  assert.equal(result.sdk, "missing");
  assert.equal(result.action, "block");
  assert.deepEqual(guard.stats().bySdk, { current: 1, missing: 2, unsupported: 1 });
  assert.equal(guard.stats().sdkMissingRate, 0.5);
  assert.equal(new Set(requestHeaders).size, 7);
  assert.ok(Object.isFrozen(requestHeaders));
});

test("decision hooks receive no raw data and cannot change or interrupt a decision", async () => {
  let calls = 0;
  const guard = createGuard({ burst: { limit: 5, windowMs: 10000 }, onDecision(d) {
    calls++;
    if (calls === 1) d.signals.push("burst");
    if (calls === 2) return Promise.reject(new Error("metrics offline"));
    if (calls === 3) throw new Error("hook offline");
  } });
  const req = { headers: { "user-agent": "Aside/1.0 private-device-name", cookie: "cookie-private",
    "x-forwarded-for": "192.0.2.1", "x-stele-sdk": "secret-protocol" } };
  const first = guard.check(req, "secret-key");
  assert.equal(first.action, "allow");
  assert.deepEqual(first.signals, ["tool"]);
  assert.equal(guard.check(bot).action, "block");
  assert.equal(guard.check(plain).action, "allow");
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.blockedBy) && Object.isFrozen(first.matchedRules));
  await setImmediate();
  assert.equal(calls, 3);
  const stats = guard.stats();
  assert.equal(stats.callbackErrors, 3);
  assert.doesNotMatch(JSON.stringify([first, stats, renderPrometheus(stats)]), /private|192\.0\.2\.1|secret-/);
});

test("rates require explicit outcomes counted once, against the original policy mode", () => {
  const g = createGuard({ mode: "shadow" });
  assert.equal(g.stats().blockRate, null);
  const sample = g.check(bot);
  const actualHuman = g.check(plain);
  assert.equal(g.stats().byMode.shadow.falsePositiveRate, null);
  g.setMode("enforce");
  assert.throws(() => g.recordOutcome(actualHuman, { actor: "unknown" }), TypeError);
  assert.throws(() => g.recordOutcome(actualHuman, {}), TypeError);
  assert.throws(() => g.recordOutcome(createGuard().check(plain), { converted: true }), TypeError);
  g.recordOutcome(sample, { actor: "human", converted: false });
  g.recordOutcome(actualHuman, { actor: "human", converted: true });
  assert.throws(() => g.recordOutcome(sample, { converted: true }), TypeError);
  g.recordOutcome(g.check(bot), { actor: "automation" });
  g.recordOutcome(g.check(plain), { converted: true });
  const { shadow, enforce } = g.stats().byMode;
  assert.equal(shadow.falsePositiveRate, 0.5);
  assert.equal(shadow.blockRate, 0);
  assert.equal(shadow.conversionRate, 0.5);
  assert.equal(enforce.falsePositiveRate, null);
  assert.equal(enforce.automationBlockRate, 1);
  assert.equal(enforce.conversionRate, 1);
  assert.equal(enforce.outcomes, 1);
});

test("Prometheus groups unique series, exports cumulative histogram seconds and separates policies", t => {
  const guard = createGuard({ policyId: "reservations", policyVersion: "v2", mode: "shadow",
    rules: [{ id: "bot", allOf: ["agent"], action: "block" }] });
  const second = createGuard({ policyId: "search", burst: { limit: 1, windowMs: 10_000 } });
  const times = [0, 0.5, 2, 32, 40, 41];
  t.mock.method(performance, "now", () => times.shift());
  guard.recordOutcome(guard.check(bot), { actor: "human" });
  guard.check(plain);
  second.check(plain);
  const snapshot = guard.stats();
  assert.equal(snapshot.durationMs.sum, 30.5);
  assert.equal(snapshot.durationMs.buckets.at(-1).count, 1);
  assert.equal(snapshot.byRule.bot, 1);
  snapshot.byRule.bot = 9;
  snapshot.durationMs.buckets[0].count = 91;
  snapshot.byMode.shadow.humans = 8;
  assert.equal(guard.stats().byRule.bot, 1);
  assert.equal(guard.stats().byMode.shadow.humans, 1);
  assert.equal(guard.stats().durationMs.buckets[0].count, 0);
  const output = renderPrometheus(guard.stats(), second.stats());
  assert.equal(output.match(/^# HELP /gm).length, output.match(/^# TYPE /gm).length);
  assert.match(prometheusContentType, /^text\/plain; version=0.0.4/);
  assert.ok(output.endsWith("\n"));
  assert.ok(output.includes('stele_would_block_total{policy="reservations",version="v2",mode="shadow"} 1\n'));
  assert.ok(output.includes('stele_decision_duration_seconds_bucket{policy="reservations",version="v2",le="+Inf"} 2\n'));
  assert.ok(output.includes('stele_decision_duration_seconds_sum{policy="reservations",version="v2"} 0.0305\n'));
  assert.ok(output.includes('stele_burst_skipped_total{policy="search",version="1",reason="missing"} 1\n'));
  const keys = output.trim().split("\n").map(line => line.slice(0, line.lastIndexOf(" ")));
  assert.equal(keys.length, new Set(keys).size);
  assert.doesNotMatch(output, /undefined|NaN/);
  assert.throws(() => renderPrometheus(snapshot, guard.stats()), TypeError);
});
