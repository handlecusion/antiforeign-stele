import assert from "node:assert/strict";
import test from "node:test";
import { assertDecision } from "./decision.mjs";
import { createGuard } from "antiforeign-stele";
import { inspectBrowser, observeAutomation } from "antiforeign-stele/browser";

// Replay only the event properties the browser observer uses. No real form data.
function fixture() {
  const handlers = new Map();
  const monitor = observeAutomation({
    addEventListener(type, listener, options) {
      assert.deepEqual(options, { capture: true, passive: true });
      handlers.set(type, listener);
    },
    removeEventListener(type, listener, capture) {
      assert.equal(capture, true);
      assert.equal(handlers.get(type), listener);
      handlers.delete(type);
    },
  });
  function emit(type, timeStamp, properties = {}) {
    handlers.get(type)?.({ type, timeStamp, isTrusted: true, ...properties });
  }
  const button = {
    closest: () => button,
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 135, height: 49 }),
  };
  function press(at, duration, overrides = {}, release = {}) {
    const mouse = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0 };
    emit("pointerdown", at, {
      ...mouse, target: button, buttons: 1, pressure: 0, clientX: 77.5, clientY: 34.5, ...overrides,
    });
    emit("pointerup", at + duration, { ...mouse, ...release });
  }
  return { monitor, emit, press, handlers };
}

const chrome = "Mozilla/5.0 Chrome/158.0.0.0 Safari/537.36";
const request = report => new Request("https://example.test", {
  headers: { "user-agent": chrome, ...report.headers },
});

test("tool names are literal hints, not proof of automation or a default ban", () => {
  const guard = createGuard();
  for (const name of ["Pickle", "PickleAI", "Browser-Use", "BrowserUse", "ego-lite", "ego-browser", "EgoLite", "Aside"]) {
    const req = { headers: { "user-agent": chrome + " " + name.toLowerCase() + "/1.0" } };
    assertDecision(guard.check(req), {
      action: "allow", agent: null, tool: name, activity: "unknown", signals: ["tool"],
    });
    assert.equal(createGuard({ blockOn: ["tool"] }).check(req).action, "block");
  }
  for (const name of ["Pickleball", "AsideApp", "not-ego-lite", "browser-user"]) {
    assert.equal(guard.check({ headers: { "user-agent": name } }).action, "allow");
  }
  assert.deepEqual(guard.stats().byAgent, {});
  assert.equal(guard.stats().byTool.Pickle, 1);
  assert.equal(guard.stats().observed, 0);
});

test("Browser Use 1.0 AX markers are checked at request time and never read or transmitted", t => {
  const names = ["document", "__buObs", "__buN", "__buDoc"];
  const saved = Object.getOwnPropertyDescriptors(globalThis);
  t.after(() => {
    for (const name of names) {
      if (saved[name]) Object.defineProperty(globalThis, name, saved[name]);
      else delete globalThis[name];
    }
  });
  const monitor = observeAutomation();
  Object.defineProperty(globalThis, "document", { configurable: true, value: { __buWatched: true } });
  assert.equal(inspectBrowser().browserUse, false);
  for (const name of names.slice(1)) {
    Object.defineProperty(globalThis, name, { configurable: true, get: () => assert.fail("marker read") });
  }
  const result = monitor.inspect();
  assert.equal(result.browserUse, true);
  assert.deepEqual(result.headers, { "x-stele-browser-use": "1" });
  assert.equal(createGuard({ blockOn: ["browser-use"] }).response(request(result)).status, 403);
  monitor.stop();
});

test("Aside and ego-lite style clicks are detected even when the UA is Chrome", t => {
  let now = 500;
  t.mock.method(performance, "now", () => now);
  const { monitor, press } = fixture();
  const guard = createGuard({ blockOn: ["automated-click"] });
  assert.equal(guard.response(request(monitor.inspect())), null);
  press(100, 2.8, { clientX: 77.50004 });
  assert.deepEqual(monitor.inspect().headers, { "x-stele-sdk": "1", "x-stele-automated-click": "1" });
  assert.equal(guard.response(request(monitor.inspect())).status, 403);
  now += 15_000;
  assert.deepEqual(monitor.inspect().headers, { "x-stele-sdk": "1" });
  press(16_000, 14.4);
  assert.equal(monitor.inspect().automatedClick, true);
  assert.equal(guard.stats().signals["automated-click"], 1);
});

test("a repeated fast center can signal automation even at normal mouse pressure", () => {
  const { monitor, press } = fixture();
  press(0, 10, { pressure: 0.5 });
  press(6_000, 10, { pressure: 0.5 });
  assert.equal(monitor.inspect().automatedClick, false);
  press(6_300, 10, { pressure: 0.5 });
  assert.equal(monitor.inspect().automatedClick, true);
});

// The remote trial retained aggregate counts only. Positions, order, targets
// and durations below are synthetic, and cover each possible off-center press.
test("two precise centers on distinct controls can be observed despite ordinary pressure and typing", t => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  for (const miss of [0, 1, 2]) {
    const { monitor, press, emit } = fixture();
    const controls = [0, 1, 2].map(i => ({
      localName: i < 2 ? "input" : "button", type: "text",
      closest() { return this; },
      getBoundingClientRect: () => ({ left: 20, top: 80 * i, width: 300, height: 50 }),
    }));
    for (const [i, target] of controls.entries()) {
      now = i * 8_000;
      press(now, 90, { target, pressure: 0.5, clientX: i === miss ? 118 : 170, clientY: 80 * i + 25 });
      if (i === 2) break;
      for (let k = 0; k < (i === 0 ? 2 : 5); k++) {
        emit("keydown", now + 200 + k * 100, { target });
        emit("input", now + 210 + k * 100, { target, inputType: "insertText" });
      }
    }
    const result = monitor.inspect();
    assert.deepEqual(result.headers, { "x-stele-sdk": "1", "x-stele-repeated-center": "1" });
    const guard = createGuard();
    assertDecision(guard.check(request(result)), {
      action: "observe", agent: null, tool: null, activity: "suspicious", signals: ["repeated-center"], sdk: "current",
    });
    assert.equal(createGuard({ blockOn: ["automation"] }).response(request(result)), null);
    assert.equal(guard.stats().signals["repeated-center"], 1);
    assert.equal(createGuard({ blockOn: ["repeated-center"] }).response(request(result)).status, 403);
    now += 15_000;
    assert.equal(monitor.inspect().repeatedCenter, false);
    monitor.stop();
  }
});

test("same control, nested elements, near misses and old centers do not trip the new hint", () => {
  const { monitor, press } = fixture();
  const box = () => ({ left: 10, top: 10, width: 135, height: 49 });
  const control = { getBoundingClientRect: box };
  const child = () => ({ closest: () => control, getBoundingClientRect: box });
  press(100, 85, { pressure: 0.5, target: child() });
  press(300, 70, { pressure: 0.5, target: child() });
  press(400, 75, { pressure: 0.5, clientX: 77.8 });
  press(30_301, 80, { pressure: 0.5 });
  assert.equal(monitor.inspect().repeatedCenter, false);
  assert.equal(monitor.inspect().automatedClick, false);
  press(30_500, 80, { pressure: 0.5, target: child() });
  assert.equal(monitor.inspect().repeatedCenter, true);
  monitor.stop();
  assert.deepEqual(monitor.inspect().headers, {});
});

test("ordinary mouse, touch, pen, cancelled and unrelated pointer events stay clear", () => {
  const { monitor, press, emit } = fixture();
  press(100, 80, { pressure: 0.5 });
  press(200, 95, { pressure: 0, clientX: 19 });
  press(300, 3, { pointerType: "touch" });
  press(400, 3, { pointerType: "pen" });
  press(500, 3, { isTrusted: false });
  press(600, 3, { button: 2 });
  press(700, 3, {}, { pointerId: 2 });
  const mouse = { pointerType: "mouse", isPrimary: true, pointerId: 1, button: 0 };
  emit("pointercancel", 705, mouse);
  emit("pointerup", 706, mouse);
  assert.deepEqual(monitor.inspect().headers, { "x-stele-sdk": "1" });
});

function textField(type = "text") {
  return { localName: "input", type, get value() { assert.fail("field value read"); } };
}

test("the same Aside, ego-lite or generic Chrome session can change activity across submissions", () => {
  for (const tool of ["Aside", "ego-lite", "ego-browser", "EgoLite", null]) {
    const guard = createGuard({ blockOn: ["agent", "automation"] });
    const { monitor, emit, press } = fixture();
    const ua = tool ? chrome + " " + tool + "/1.0" : chrome;
    function check(activity, action) {
      const report = monitor.inspect();
      const decision = guard.check({ headers: { "user-agent": ua, ...report.headers } });
      assert.equal(report.activity, activity);
      assert.equal(decision.activity, activity);
      assert.equal(decision.action, action);
      assert.equal(decision.tool, tool);
      assert.equal(decision.agent, null);
      return decision.signals;
    }
    check("unknown", "allow");
    const a = textField(), b = textField();
    emit("input", 100, { target: a, inputType: "insertText" });
    emit("input", 300, { target: b, inputType: "insertText" });
    press(400, 8);
    assert.ok(check("likely-automated", "block").includes("automation"));

    monitor.reset();
    check("unknown", "allow");
    emit("keydown", 600, { target: a });
    emit("input", 610, { target: a, inputType: "insertText" });
    assert.deepEqual(monitor.inspect().headers, { "x-stele-sdk": "1", "x-stele-direct-input": "1" });
    check("manual-like", "allow");
    assert.deepEqual(guard.stats().byAgent, {});
    assert.deepEqual(guard.stats().byTool, tool ? { [tool]: 4 } : {});
    assert.deepEqual(guard.stats().byActivity, {
      unknown: 2, "manual-like": 1, suspicious: 0, "likely-automated": 1,
    });
    monitor.stop();
  }
});

test("IME or a regular mouse press can suggest direct input and expire without a timer", t => {
  let now = 50;
  t.mock.method(performance, "now", () => now);
  const { monitor, emit, press } = fixture();
  const target = textField();
  emit("input", 1, { target, inputType: "insertCompositionText", isComposing: true });
  emit("compositionend", 50, { target });
  assert.equal(monitor.inspect().activity, "manual-like");
  now += 15_000;
  assert.equal(monitor.inspect().activity, "unknown");
  press(now, 106, { pressure: 0.5, clientX: 30 });
  assert.equal(monitor.inspect().activity, "manual-like");
  monitor.stop();
  assert.equal(monitor.inspect().activity, "unknown");
});

test("key and edit must be trusted, close in time, and in the same eligible field", () => {
  const { monitor, emit } = fixture();
  const a = textField(), b = textField(), password = textField("password");
  for (const [keyTarget, target, at, isTrusted] of [
    [a, b, 11, true], [a, a, 260, true], [a, a, 11, false], [password, password, 12, true],
  ]) {
    monitor.reset();
    emit("keydown", 10, { target: keyTarget, isTrusted });
    emit("input", at, { target, inputType: "insertText" });
    assert.deepEqual(monitor.inspect().headers, { "x-stele-sdk": "1" });
    assert.equal(monitor.inspect().activity, "unknown");
  }
});

test("a handoff clears partial click, fill, and key sequences as well as completed hints", () => {
  const { monitor, emit, press } = fixture();
  emit("keydown", 1, { target: textField() });
  press(5, 8, { pressure: 0.5 });
  emit("input", 300, { target: textField(), inputType: "insertText" });
  monitor.reset();
  emit("input", 350, { target: textField(), inputType: "insertText" });
  press(400, 8, { pressure: 0.5 });
  assert.deepEqual(monitor.inspect().headers, { "x-stele-sdk": "1" });
  const target = textField();
  emit("keydown", 500, { target });
  monitor.reset();
  emit("input", 505, { target, inputType: "insertText" });
  assert.equal(monitor.inspect().activity, "unknown");
});

test("two keyless fills send one flag, and stop removes listeners and clears activity", () => {
  const { monitor, emit, press, handlers } = fixture();
  emit("input", 100, { target: textField(), inputType: "insertText" });
  assert.equal(monitor.inspect().keylessFill, false);
  emit("input", 600, { target: textField("email"), inputType: "insertText" });
  const { headers } = monitor.inspect();
  assert.deepEqual(headers, { "x-stele-sdk": "1", "x-stele-keyless-fill": "1" });
  assert.equal(createGuard().check({ headers }).action, "observe");
  assert.equal(createGuard({ blockOn: ["keyless-fill"] }).check({ headers }).action, "block");
  monitor.stop();
  monitor.stop();
  assert.equal(handlers.size, 0);
  press(700, 5);
  assert.deepEqual(monitor.inspect().headers, {});
});

test("typing, IME, paste, replacement, password and slow independent edits do not form a pair", () => {
  for (const [type, extra] of [
    ["keydown", {}], ["compositionend", {}], ["input", { isComposing: true }],
    ["input", { inputType: "insertFromPaste" }], ["input", { inputType: "insertReplacementText" }],
    ["input", { target: textField("password") }],
  ]) {
    const { monitor, emit } = fixture();
    const edit = { target: textField(), inputType: "insertText" };
    emit("input", 100, edit);
    emit(type, 200, { ...edit, target: textField(), ...extra });
    emit("input", 500, { ...edit, target: textField() });
    emit("input", 4000, edit);
    emit("input", 4100, edit);
    assert.equal(monitor.inspect().keylessFill, false);
  }
});

test("only explicit positive hints are counted and none can override a denial", () => {
  const guard = createGuard();
  const headers = { "x-stele-keyless-fill": "yes", "x-stele-browser-use": "0", "x-stele-automated-click": "1, 1" };
  assert.equal(guard.check({ headers }).action, "allow");
  assert.equal(guard.check({ headers: { ...headers, "user-agent": "GPTBot" } }).action, "block");
});
