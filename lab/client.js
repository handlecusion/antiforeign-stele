import { observeAutomation } from "./browser.js";
import { version } from "./version.js";

const form = document.querySelector("form");
const button = form.querySelector("button");
const status = document.querySelector("output");
const token = location.hash.slice(1);
const run = crypto.randomUUID().slice(0, 8);
const monitor = observeAutomation(form);
const centeredControls = new WeakSet();
const counts = {
  mouse: 0, zeroPressure: 0, center: 0, distinctCenters: 0, shortPress: 0, touch: 0, synthetic: 0,
  input: 0, insertText: 0, composing: 0, paste: 0, keyDown: 0, other: 0,
};
const increment = name => { counts[name] = Math.min(99, counts[name] + 1); };
let pressedAt;
form.addEventListener("pointerdown", e => {
  if (e.pointerType !== "mouse") return increment("touch");
  increment("mouse");
  pressedAt = e.timeStamp;
  if (e.pressure === 0) increment("zeroPressure");
  const rect = e.target.getBoundingClientRect();
  if (Math.abs(e.clientX - rect.left - rect.width / 2) <= 0.25
      && Math.abs(e.clientY - rect.top - rect.height / 2) <= 0.25) {
    increment("center");
    if (e.target.matches("input, button") && !centeredControls.has(e.target)) {
      centeredControls.add(e.target);
      increment("distinctCenters");
    }
  }
}, true);
form.addEventListener("pointerup", e => {
  if (e.pointerType === "mouse" && e.timeStamp - pressedAt <= 32) increment("shortPress");
  pressedAt = undefined;
}, true);
form.addEventListener("click", e => { if (!e.isTrusted) increment("synthetic"); }, true);
form.addEventListener("keydown", () => increment("keyDown"), true);
form.addEventListener("input", e => {
  increment("input");
  if (e.isComposing) increment("composing");
  else if (e.inputType === "insertText") increment("insertText");
  else if (e.inputType === "insertFromPaste") increment("paste");
  else increment("other");
}, true);

async function record(stage) {
  const response = await fetch("/api/record", {
    method: "POST", credentials: "omit", signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json", "x-trial": token, ...monitor.inspect().headers },
    body: JSON.stringify({ version, run, stage, seconds: Math.min(900, Math.floor(performance.now() / 1000)), counts }),
  });
  if (!response.ok) throw new Error("Recording unavailable");
  return response.json();
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  status.textContent = "기록 중…";
  try {
    await record("submit");
    monitor.stop();
    for (const input of form.querySelectorAll("input")) input.disabled = true;
    button.textContent = "제출 완료";
    status.textContent = "기록 완료 · 확인 코드 " + run;
  } catch {
    button.disabled = false;
    status.textContent = "기록하지 못했습니다. 다시 제출해 주세요.";
  }
});
try {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error("No test link");
  await record("open");
  button.disabled = false;
  status.textContent = "";
} catch {
  status.textContent = "유효한 실험 전용 링크로 다시 열어 주세요.";
}
