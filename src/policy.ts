import type { Activity } from "./signals.js";

export const signalNames = [
  "agent", "headless", "webdriver", "burst", "tool", "browser-use",
  "automated-click", "keyless-fill", "repeated-center", "automation",
] as const;
export type Signal = typeof signalNames[number];
export type Action = "allow" | "observe" | "block";
export type Mode = "enforce" | "shadow";

export interface Rule {
  /** Stable, unique identifier for metrics. */
  id: string;
  /** When both groups are present, both must match. */
  allOf?: readonly Signal[];
  anyOf?: readonly Signal[];
  action: "block" | "observe";
}

export interface PolicyOptions {
  /** A fixed name for this guard, e.g. reservations. Never use a request identifier. */
  policyId?: string;
  policyVersion?: string;
  mode?: Mode;
  /** Any match blocks. Defaults to ["agent"]. */
  blockOn?: readonly Signal[];
  /** Override the baseline action for each activity. Cannot cancel explicit blocks. */
  policies?: Partial<Record<Activity, Action>>;
  rules?: readonly Rule[];
}

export function validateMode(mode: Mode) {
  if (mode !== "enforce" && mode !== "shadow") throw new TypeError("Invalid guard mode");
  return mode;
}

function label(value: string) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) {
    throw new TypeError("Policy and rule identifiers must be 1-64 characters");
  }
  return value;
}

export function compilePolicy({
  policyId = "default", policyVersion = "1", policies = {}, rules = [], blockOn = ["agent"],
}: PolicyOptions, burstEnabled: boolean) {
  label(policyId);
  label(policyVersion);
  if (!policies || typeof policies !== "object" || Array.isArray(policies) || !Array.isArray(rules)) {
    throw new TypeError("Expected activity policies and an array of rules");
  }
  const actions = new Map<string, Action>();
  for (const [name, value] of Object.entries(policies)) {
    if (!["unknown", "manual-like", "suspicious", "likely-automated"].includes(name)
      || !["allow", "observe", "block"].includes(value)) throw new TypeError("Invalid activity policy");
    actions.set(name, value);
  }

  function validateGroup(group: readonly Signal[], allowEmpty = false) {
    if (!Array.isArray(group) || (!allowEmpty && group.length === 0)) {
      throw new TypeError("Expected a signal list");
    }
    for (const item of group) {
      if (!signalNames.includes(item)) throw new TypeError("Invalid signal");
      if (item === "burst" && !burstEnabled) throw new TypeError("Burst policies require burst options");
    }
    return [...new Set<Signal>(group)];
  }

  const blocked = new Set(validateGroup(blockOn, true));
  const ids = new Set<string>();
  const conditions = [...rules].map(rule => {
    if (!rule || (rule.action !== "observe" && rule.action !== "block")
      || (rule.allOf === undefined && rule.anyOf === undefined)
      || Object.keys(rule).some(k => !["id", "action", "allOf", "anyOf"].includes(k))) {
      throw new TypeError("Invalid rule");
    }
    const id = label(rule.id);
    if (ids.has(id)) throw new TypeError("Duplicate rule id");
    ids.add(id);
    const all = rule.allOf === undefined ? [] : validateGroup(rule.allOf);
    const any = rule.anyOf === undefined ? [] : validateGroup(rule.anyOf);
    return { id, action: rule.action, all, any };
  });

  function evaluate(activity: Activity, signals: Signal[], mode: Mode) {
    const matches: string[] = [];
    const blockedBy: string[] = [];
    const baseline = actions.get(activity) ?? (signals.some(s => s !== "tool") ? "observe" : "allow");
    let observe = baseline === "observe";
    if (baseline === "block") blockedBy.push("activity:" + activity);
    for (const signal of signals) {
      if (blocked.has(signal)) blockedBy.push("signal:" + signal);
    }
    for (const { id, action, all, any } of conditions) {
      if (!all.every(s => signals.includes(s)) || (any.length && !any.some(s => signals.includes(s)))) continue;
      matches.push(id);
      if (action === "block") blockedBy.push("rule:" + id);
      else observe = true;
    }
    const wouldBlock = blockedBy.length > 0;
    const action: Action = wouldBlock && mode === "enforce" ? "block" : observe || wouldBlock ? "observe" : "allow";
    return { policyId, policyVersion, mode, action, wouldBlock, blockedBy, matchedRules: matches };
  }

  return { evaluate, policyId, policyVersion, ruleIds: [...ids] };
}
