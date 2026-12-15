import type { GuardStats } from "./server.js";

export const prometheusContentType = "text/plain; version=0.0.4; charset=utf-8";

const descriptions = {
  requests_total: "Requests evaluated by the guard.",
  blocked_total: "Requests denied by the guard.",
  would_block_total: "Requests matching a blocking condition, including in shadow mode.",
  confirmed_total: "Requests with an independently confirmed actor.",
  confirmed_would_block_total: "Confirmed requests matching a blocking condition.",
  outcomes_total: "Requests with a reported conversion outcome.",
  converted_total: "Reported successful conversions.",
  shadow_mode: "Whether the guard is currently in shadow mode.",
  observed_total: "Requests observed and passed through.",
  rate_limited_total: "Requests denied with HTTP 429.",
  callback_errors_total: "Errors and rejected promises from the decision callback.",
  signals_total: "Occurrences of each signal. A request can have several signals.",
  rules_total: "Matches per named rule, including observation rules.",
  activity_total: "Requests by interaction classification.",
  sdk_total: "Requests by browser SDK protocol marker status.",
  agents_total: "Requests matching a configured agent name.",
  tools_total: "Requests matching a known tool name.",
  burst_keys: "Distinct burst keys tracked in the current window.",
  burst_skipped_total: "Requests skipped by the burst counter, by reason.",
  decision_duration_seconds: "Guard evaluation time in seconds, excluding callbacks and network latency.",
};
type Metric = keyof typeof descriptions;

function quote(value: string) {
  return JSON.stringify(value);
}

/** Format independent guard snapshots for a private Prometheus scrape endpoint. */
export function renderPrometheus(...snapshots: GuardStats[]): string {
  const families = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const stats of snapshots) {
    const base = "policy=" + quote(stats.policyId) + ",version=" + quote(stats.policyVersion);
    if (seen.has(base)) throw new TypeError("Duplicate policy and version in metrics");
    seen.add(base);

    function sample(name: Metric, value: number, labels = "", type = "counter", suffix = "") {
      const metric = "stele_" + name;
      let lines = families.get(metric);
      if (!lines) {
        lines = ["# HELP " + metric + " " + descriptions[name], "# TYPE " + metric + " " + type];
        families.set(metric, lines);
      }
      lines.push(metric + suffix + "{" + base + labels + "} " + value);
    }
    function breakdown(name: Metric, label: string, values: Record<string, number>) {
      for (const [key, value] of Object.entries(values)) {
        sample(name, value, "," + label + "=" + quote(key));
      }
    }

    for (const [mode, group] of Object.entries(stats.byMode)) {
      const label = ",mode=" + quote(mode);
      sample("requests_total", group.requests, label);
      sample("blocked_total", group.blocked, label);
      sample("would_block_total", group.wouldBlock, label);
      sample("confirmed_total", group.humans, label + ',actor="human"');
      sample("confirmed_total", group.automations, label + ',actor="automation"');
      sample("confirmed_would_block_total", group.humansWouldBlock, label + ',actor="human"');
      sample("confirmed_would_block_total", group.automationsWouldBlock, label + ',actor="automation"');
      sample("outcomes_total", group.outcomes, label);
      sample("converted_total", group.converted, label);
    }

    sample("shadow_mode", stats.mode === "shadow" ? 1 : 0, "", "gauge");
    sample("observed_total", stats.observed);
    sample("rate_limited_total", stats.rateLimited);
    sample("callback_errors_total", stats.callbackErrors);
    breakdown("signals_total", "signal", stats.signals);
    breakdown("rules_total", "rule", stats.byRule);
    breakdown("activity_total", "activity", stats.byActivity);
    breakdown("sdk_total", "status", stats.bySdk);
    breakdown("agents_total", "agent", stats.byAgent);
    breakdown("tools_total", "tool", stats.byTool);
    if (stats.burst) {
      sample("burst_keys", stats.burst.trackedKeys, "", "gauge");
      breakdown("burst_skipped_total", "reason", stats.burst.skippedBy);
    }

    const latency = "decision_duration_seconds";
    for (const { le, count } of stats.durationMs.buckets) {
      sample(latency, count, ',le="' + le / 1000 + '"', "histogram", "_bucket");
    }
    sample(latency, stats.requests, ',le="+Inf"', "histogram", "_bucket");
    sample(latency, stats.durationMs.sum / 1000, "", "histogram", "_sum");
    sample(latency, stats.requests, "", "histogram", "_count");
  }
  return [...families.values()].flat().join("\n") + "\n";
}
