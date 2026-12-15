import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { assertDecision } from "./decision.mjs";
import { createGuard, defaultAgents } from "antiforeign-stele";
import { inspectBrowser } from "antiforeign-stele/browser";

const request = (ua, extra) =>
  new Request("https://example.test/api", { headers: { "user-agent": ua, ...extra } });

test("ordinary clients, missing headers and near matches pass", () => {
  const guard = createGuard();
  assert.equal(guard.check({ headers: {} }).action, "allow");
  for (const ua of [
    "Mozilla/5.0 Chrome/132.0 Safari/537.36", "curl/8.0", "Googlebot/2.1",
    "NotGPTBot/1", "GPTBot-helper", "app.ClaudeBot", "Claude-User2", "HeadlessChromeOS",
  ]) {
    assertDecision(guard.check(request(ua)), {
      action: "allow", agent: null, tool: null, activity: "unknown", signals: [],
    });
  }
  assert.equal(guard.stats().burst, null);
});

test("declared products match in comments, with versions and in mixed case", () => {
  const guard = createGuard();
  for (const agent of defaultAgents) {
    const ua = "Mozilla/5.0 (compatible; " + agent.toLowerCase() + "/1.0; +https://example.test)";
    assertDecision(guard.check(request(ua)), {
      action: "block", blockedBy: ["signal:agent"], agent, tool: null, activity: "unknown", signals: ["agent"],
    });
  }
  const denied = guard.response(request("ChatGPT-User"));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("cache-control"), "no-store");
  assert.equal(denied.body, null);
  assert.equal(guard.response(request("Mozilla/5.0")), null);
  assert.equal(guard.stats().byAgent["ChatGPT-User"], 2);
});

test("a custom list replaces the defaults and dots are literal", () => {
  const agents = ["Pickle", "Partner.Bot"];
  const guard = createGuard({ agents });
  agents.push("ClaudeBot");
  assert.equal(guard.check(request("Pickle/1.2")).action, "block");
  assert.equal(guard.check(request("Partner.Bot/3")).action, "block");
  assert.equal(guard.check(request("PartnerXBot/3")).action, "allow");
  assert.equal(guard.check(request("ClaudeBot/3")).action, "allow");
  assert.equal(createGuard({ agents: [] }).check(request("GPTBot")).action, "allow");
});

test("monitoring counts each request once and keeps only configured names", () => {
  const guard = createGuard({ blockOn: [] });
  const req = request("HeadlessChrome/131.0 Claude-User/2.0 private-device-name", {
    "x-stele-webdriver": "1", cookie: "id=private", "x-forwarded-for": "192.0.2.1",
  });
  assert.equal(guard.response(req), null);
  const snapshot = guard.stats();
  const { requests, observed, blocked, signals, byAgent, byTool, burst, byActivity } = snapshot;
  assert.deepEqual({ requests, observed, blocked, signals, byAgent, byTool, burst, byActivity }, {
    requests: 1, observed: 1, blocked: 0,
    signals: {
      agent: 1, headless: 1, webdriver: 1, burst: 0,
      tool: 0, "browser-use": 0, "automated-click": 0, "keyless-fill": 0, "repeated-center": 0, automation: 0,
    },
    byAgent: { "Claude-User": 1 }, byTool: {}, burst: null,
    byActivity: { unknown: 1, "manual-like": 0, suspicious: 0, "likely-automated": 0 },
  });
  snapshot.signals.agent = 0;
  snapshot.byAgent["Claude-User"] = 100;
  assert.equal(guard.stats().signals.agent, 1);
  assert.equal(guard.stats().byAgent["Claude-User"], 1);
});

test("automation hints are observed by default and cannot cancel a server match", () => {
  const guard = createGuard();
  assertDecision(guard.check(request("HeadlessChrome/100", { "x-stele-webdriver": "1" })), {
    action: "observe", agent: null, tool: null, activity: "unknown", signals: ["headless", "webdriver"],
  });
  assert.equal(guard.check(request("GPTBot", { "x-stele-webdriver": "0" })).action, "block");
  const strict = createGuard({ blockOn: ["headless", "webdriver"] });
  assert.equal(strict.response(request("HeadlessChrome/100")).status, 403);
  assert.equal(strict.response(request("Chrome/100", { "x-stele-webdriver": "1" })).status, 403);
  assert.equal(strict.check(request("GPTBot")).action, "observe");
});

test("only corroborated activity triggers the automation policy, regardless of a direct-input hint", () => {
  const guard = createGuard({ blockOn: ["agent", "automation"] });
  const ua = "Mozilla/5.0 Chrome/158.0 Aside/1.0";
  const click = { "x-stele-automated-click": "1" };
  const fill = { "x-stele-keyless-fill": "1" };
  const center = { "x-stele-repeated-center": "1" };
  const marker = { "x-stele-browser-use": "1" };
  const direct = { "x-stele-direct-input": "1" };
  for (const hints of [click, fill, center, { ...click, ...center }, { ...center, ...fill }]) {
    const decision = guard.check(request(ua, { ...direct, ...hints }));
    assert.equal(decision.activity, "suspicious");
    assert.equal(decision.action, "observe");
    assert.ok(!decision.signals.includes("automation"));
  }
  for (const hints of [{ ...click, ...fill }, { ...marker, ...click }, { ...marker, ...fill }]) {
    const req = request(ua, { ...direct, ...hints });
    const decision = guard.check(req);
    assert.equal(decision.activity, "likely-automated");
    assert.equal(decision.action, "block");
    assert.equal(createGuard().check(req).action, "observe");
    assert.equal(createGuard({ blockOn: ["automation"] }).response(req).status, 403);
  }
  assert.equal(guard.stats().signals.automation, 3);
  assert.equal(guard.check(request("GPTBot", direct)).action, "block");
  assert.equal(guard.check(request(ua, marker)).activity, "unknown");
  assert.equal(guard.check(request(ua, { "x-stele-automation": "1" })).action, "allow");
  assert.equal(guard.check(request(ua, { "x-stele-direct-input": "1, 1" })).activity, "unknown");
});

test("tool identity and explicit agent matches stay separate in decisions and stats", () => {
  const guard = createGuard();
  const result = guard.check(request("Aside/1.0 GPTBot/1.0"));
  assert.equal(result.agent, "GPTBot");
  assert.equal(result.tool, "Aside");
  assert.equal(result.action, "block");
  const snapshot = guard.stats();
  assert.deepEqual(snapshot.byAgent, { GPTBot: 1 });
  assert.deepEqual(snapshot.byTool, { Aside: 1 });
  snapshot.byTool.Aside = 30;
  snapshot.byActivity.unknown = 30;
  assert.equal(guard.stats().byTool.Aside, 1);
  assert.equal(guard.stats().byActivity.unknown, 1);
});

test("browser inspection is SSR-safe and only signals a positive webdriver flag", t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  });
  const inspect = value => {
    Object.defineProperty(globalThis, "navigator", { value, configurable: true });
    return inspectBrowser();
  };
  const ordinary = {
    headless: false, webdriver: false, browserUse: false,
    automatedClick: false, keylessFill: false, repeatedCenter: false, activity: "unknown", headers: {},
  };
  assert.deepEqual(inspect(undefined), ordinary);
  assert.deepEqual(inspect({ userAgent: "Chrome/123", webdriver: false }), ordinary);
  const automated = inspect({ userAgent: "HeadlessChrome/123", webdriver: true });
  assert.deepEqual(automated, { ...ordinary, headless: true, webdriver: true, headers: { "x-stele-webdriver": "1" } });
  assert.deepEqual(createGuard().check(request("Chrome/123", automated.headers)).signals, ["webdriver"]);
});

test("Node middleware ends denied requests and calls next only on pass-through", async t => {
  const guard = createGuard();
  const middleware = guard.middleware();
  let passed = 0;
  const server = createServer((req, res) => {
    middleware(req, res, () => {
      passed++;
      res.end("ok");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const ok = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
  assert.equal(await ok.text(), "ok");
  const denied = await fetch(url, { headers: { "user-agent": "ClaudeBot/1.0" } });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("cache-control"), "no-store");
  assert.equal(await denied.text(), "");
  assert.equal(passed, 1);
  assert.equal(guard.stats().requests, 2);
});

test("invalid policies fail at construction", () => {
  for (const options of [
    { agents: "ClaudeBot" }, { agents: [""] }, { agents: ["A.*"] },
    { blockOn: ["unknown"] }, { blockOn: ["burst"] }, { blockOn: "agent" },
    { blockOn: [["agent"]] }, { burst: null },
  ]) {
    assert.throws(() => createGuard(options), TypeError);
  }
  assert.throws(() => createGuard({ burst: false }), RangeError);
  for (const bad of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    for (const field of ["windowMs", "limit", "maxKeys"]) {
      assert.throws(() => createGuard({ burst: { limit: 1, windowMs: 100, [field]: bad } }), RangeError);
    }
  }
});
