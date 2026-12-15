import { signalNames, type Mode, type Signal } from "./policy.js";
import type { Activity } from "./signals.js";
import type { Decision, SdkStatus } from "./server.js";

export interface Outcome {
  /** Supply independently verified labels only. Omit for unclassified sessions. */
  actor?: "human" | "automation";
  /** Explicit business outcome for one eligible request. */
  converted?: boolean;
}

function ratio(count: number, total: number) {
  return total ? count / total : null;
}

function modeCounters() {
  return {
    requests: 0, blocked: 0, wouldBlock: 0,
    humans: 0, humansWouldBlock: 0, automations: 0, automationsWouldBlock: 0,
    outcomes: 0, converted: 0,
  };
}

function modeSnapshot(c: ReturnType<typeof modeCounters>) {
  return {
    ...c,
    blockRate: ratio(c.blocked, c.requests),
    wouldBlockRate: ratio(c.wouldBlock, c.requests),
    falsePositiveRate: ratio(c.humansWouldBlock, c.humans),
    automationBlockRate: ratio(c.automationsWouldBlock, c.automations),
    conversionRate: ratio(c.converted, c.outcomes),
  };
}

// No request keys, full URLs, User-Agents or raw browser events enter these counters.
export function createStats(ruleIds: string[], onDecision?: (decision: Decision) => unknown) {
  if (onDecision !== undefined && typeof onDecision !== "function") throw new TypeError("Invalid onDecision");
  const signals = Object.fromEntries(signalNames.map(s => [s, 0])) as Record<Signal, number>;
  const byAgent = new Map<string, number>();
  const byTool = new Map<string, number>();
  const byRule = new Map(ruleIds.map(id => [id, 0]));
  const byActivity: Record<Activity, number> = {
    unknown: 0, "manual-like": 0, suspicious: 0, "likely-automated": 0,
  };
  const bySdk: Record<SdkStatus, number> = { current: 0, missing: 0, unsupported: 0 };
  const byMode = { enforce: modeCounters(), shadow: modeCounters() };
  const boundsMs = [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5, 10];
  const bins = boundsMs.map(() => 0);
  const eligible = new WeakSet<Decision>();
  let requests = 0, blocked = 0, observed = 0, wouldBlock = 0, rateLimited = 0;
  let callbackErrors = 0, durationMs = 0;

  function count(d: Decision) {
    requests++;
    const group = byMode[d.mode];
    group.requests++;
    if (d.wouldBlock) {
      wouldBlock++;
      group.wouldBlock++;
    }
    if (d.action === "block") {
      blocked++;
      group.blocked++;
      if (d.status === 429) rateLimited++;
    } else if (d.action === "observe") observed++;
    if (d.agent) byAgent.set(d.agent, (byAgent.get(d.agent) ?? 0) + 1);
    if (d.tool) byTool.set(d.tool, (byTool.get(d.tool) ?? 0) + 1);
    byActivity[d.activity]++;
    bySdk[d.sdk]++;
    for (const signal of d.signals) signals[signal]++;
    for (const id of d.matchedRules) byRule.set(id, byRule.get(id)! + 1);
    durationMs += d.durationMs;
    for (let i = 0; i < boundsMs.length; i++) {
      if (d.durationMs <= boundsMs[i]!) {
        bins[i] = bins[i]! + 1;
        break;
      }
    }
    eligible.add(d);
    if (onDecision) {
      try {
        const result = onDecision(d);
        if (result != null && typeof (result as PromiseLike<unknown>).then === "function") {
          void Promise.resolve(result).catch(() => { callbackErrors++; });
        }
      } catch {
        callbackErrors++;
      }
    }
  }

  // The WeakSet lets a caller report a decision once, without retaining it.
  function recordOutcome(decision: Decision, { actor, converted }: Outcome) {
    if ((actor === undefined && converted === undefined)
      || (actor !== undefined && actor !== "human" && actor !== "automation")
      || (converted !== undefined && typeof converted !== "boolean")) {
      throw new TypeError("Expected a verified actor or a conversion outcome");
    }
    if (!eligible.delete(decision)) throw new TypeError("Foreign or already reported decision");
    const group = byMode[decision.mode];
    if (actor === "human") {
      group.humans++;
      if (decision.wouldBlock) group.humansWouldBlock++;
    } else if (actor === "automation") {
      group.automations++;
      if (decision.wouldBlock) group.automationsWouldBlock++;
    }
    if (converted !== undefined) {
      group.outcomes++;
      if (converted) group.converted++;
    }
  }

  function snapshot(mode: Mode) {
    let sum = 0;
    return {
      mode, requests, allowed: requests - blocked - observed, blocked, observed, wouldBlock, rateLimited,
      blockRate: ratio(blocked, requests), wouldBlockRate: ratio(wouldBlock, requests),
      sdkMissingRate: ratio(bySdk.missing, requests), callbackErrors,
      signals: { ...signals }, byAgent: Object.fromEntries(byAgent), byTool: Object.fromEntries(byTool),
      byActivity: { ...byActivity }, bySdk: { ...bySdk }, byRule: Object.fromEntries(byRule),
      byMode: { enforce: modeSnapshot(byMode.enforce), shadow: modeSnapshot(byMode.shadow) },
      durationMs: {
        sum: durationMs,
        buckets: boundsMs.map((le, i) => ({ le, count: sum += bins[i]! })),
      },
    };
  }
  return { count, recordOutcome, snapshot };
}
