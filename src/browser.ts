import {
  browserUseHeader, centerHeader, classifyActivity, clickHeader, fillHeader, inputHeader, isHeadless,
  sdkHeader, sdkProtocol, webdriverHeader,
} from "./signals.js";

const hintLifetime = 15_000;
const textTypes = new Set(["text", "email", "search", "tel", "url"]);

// Browser Use 1.0.12's AX observer sets these together, sometimes after page load.
// Only check presence. Never read the document token or counters.
function hasBrowserUseObserver(): boolean {
  return typeof document !== "undefined"
    && Object.hasOwn(document, "__buWatched")
    && Object.hasOwn(globalThis, "__buObs")
    && Object.hasOwn(globalThis, "__buDoc")
    && Object.hasOwn(globalThis, "__buN");
}

function report(automatedClick = false, keylessFill = false, repeatedCenter = false, directInput = false) {
  const browser = globalThis.navigator;
  const webdriver = browser?.webdriver === true;
  const browserUse = hasBrowserUseObserver();
  const activity = classifyActivity({ browserUse, automatedClick, keylessFill, repeatedCenter, directInput });
  const headers: Record<string, string> = {};
  if (webdriver) headers[webdriverHeader] = "1";
  if (browserUse) headers[browserUseHeader] = "1";
  if (automatedClick) headers[clickHeader] = "1";
  if (repeatedCenter) headers[centerHeader] = "1";
  if (keylessFill) headers[fillHeader] = "1";
  if (activity === "manual-like") headers[inputHeader] = "1";
  return {
    webdriver, headless: isHeadless(browser?.userAgent ?? ""),
    browserUse, automatedClick, keylessFill, repeatedCenter, activity, headers,
  };
}

/** Read current environment hints without installing event listeners. */
export function inspectBrowser() {
  return report();
}

function centeredTarget(event: PointerEvent): Element | undefined {
  const target = event.target as Element | null;
  if (!target?.getBoundingClientRect) return;
  const control = target.closest("button, a, input, select, textarea, [role=button]") ?? target;
  const box = control.getBoundingClientRect();
  if (box.width >= 12 && box.height >= 12
    && Math.abs(event.clientX - box.left - box.width / 2) <= 0.25
    && Math.abs(event.clientY - box.top - box.height / 2) <= 0.25) return control;
}

function isTextField(target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement {
  const field = target as HTMLInputElement | null;
  return field?.localName === "textarea" || (field?.localName === "input" && textTypes.has(field.type));
}

/** Start before interaction and call inspect() just before the protected request. */
export function observeAutomation(root: Document | HTMLElement | undefined = globalThis.document) {
  let pending: { id: number; start: number; center?: WeakRef<Element>; pressure: number } | undefined;
  let lastCenter: { target: WeakRef<Element>; at: number } | undefined;
  let previousFastCenter = -Infinity;
  let clickUntil = -Infinity;
  let centerUntil = -Infinity;
  let fillUntil = -Infinity;
  let directUntil = -Infinity;
  let lastManualEdit = -Infinity;
  let keyField: WeakRef<EventTarget> | undefined;
  let candidate: { field: WeakRef<EventTarget>; at: number } | undefined;

  function onPointer(event: Event) {
    const e = event as PointerEvent;
    if (!e.isTrusted || e.pointerType !== "mouse" || !e.isPrimary) return;
    if (e.type === "pointerdown") {
      pending = undefined;
      if (e.button !== 0 || e.buttons !== 1) return;
      pending = { id: e.pointerId, start: e.timeStamp, pressure: e.pressure };
      const center = centeredTarget(e);
      if (center) pending.center = new WeakRef(center);
      return;
    }
    if (!pending || e.pointerId !== pending.id) return;
    const down = pending;
    pending = undefined;
    if (e.type !== "pointerup" || e.button !== 0) return;

    const duration = e.timeStamp - down.start;
    if (duration < 0 || duration > 500) return;
    const fast = duration <= 32;
    const fastCenter = fast && !!down.center;
    const interval = down.start - previousFastCenter;
    const repeated = fastCenter && interval > 0 && interval <= 5_000;
    previousFastCenter = fastCenter ? down.start : -Infinity;
    // A normal, pressed, non-pressure-sensitive mouse reports 0.5. Require
    // corroboration, and expire the hint in case a person takes over the tab.
    if ((down.pressure === 0 && (fast || down.center)) || repeated) {
      clickUntil = performance.now() + hintLifetime;
    } else if (down.pressure === 0.5 && !fast && !down.center) {
      directUntil = performance.now() + hintLifetime;
    }

    // A distinct, weaker signal. The same button clicked twice is not enough.
    if (down.center) {
      const previous = lastCenter?.target.deref();
      const current = down.center.deref();
      if (lastCenter && previous && current && previous !== current
        && down.start > lastCenter.at && down.start - lastCenter.at <= 30_000) {
        centerUntil = performance.now() + hintLifetime;
      }
      lastCenter = { target: down.center, at: down.start };
    }
  }

  // Two separate text fields filled without intervening typing. Never access
  // key names, input data or values. Replacement, paste and IME reset the pair.
  function onEdit(event: Event) {
    if (!event.isTrusted) return;
    const field = event.target;
    const input = event as InputEvent;
    const typed = event.type === "input" && input.inputType === "insertText"
      && field && keyField?.deref() === field
      && event.timeStamp >= lastManualEdit && event.timeStamp - lastManualEdit < 250;
    keyField = event.type === "keydown" && isTextField(field) ? new WeakRef(field) : undefined;
    if (typed || (event.type === "compositionend" && isTextField(field))) {
      directUntil = performance.now() + hintLifetime;
    }
    if (event.type !== "input" || input.isComposing || input.inputType !== "insertText"
      || !isTextField(field) || candidate?.field.deref() === field) {
      lastManualEdit = event.timeStamp;
      candidate = undefined;
      return;
    }
    if (event.timeStamp - lastManualEdit < 250) return;
    if (candidate && event.timeStamp >= candidate.at && event.timeStamp - candidate.at <= 3_000) {
      fillUntil = performance.now() + hintLifetime;
    }
    candidate = { field: new WeakRef(field), at: event.timeStamp };
  }

  const listeners: [string, EventListener][] = [
    ["pointerdown", onPointer], ["pointerup", onPointer], ["pointercancel", onPointer],
    ["keydown", onEdit], ["compositionend", onEdit], ["input", onEdit],
  ];
  for (const [type, listener] of listeners) {
    root?.addEventListener(type, listener, { capture: true, passive: true });
  }

  function reset() {
    pending = undefined;
    lastCenter = undefined;
    candidate = undefined;
    keyField = undefined;
    previousFastCenter = lastManualEdit = -Infinity;
    clickUntil = fillUntil = centerUntil = directUntil = -Infinity;
  }

  return {
    inspect() {
      const now = performance.now();
      const result = report(now < clickUntil, now < fillUntil, now < centerUntil, now < directUntil);
      if (root) result.headers[sdkHeader] = sdkProtocol;
      return result;
    },
    /** Start a new interaction after a submission or an explicit handoff. */
    reset,
    stop() {
      for (const [type, listener] of listeners) root?.removeEventListener(type, listener, true);
      root = undefined;
      reset();
    },
  };
}
