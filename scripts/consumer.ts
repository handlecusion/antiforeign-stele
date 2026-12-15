import {
  createGuard, decisionResponse, requestHeaders, type Activity, type Decision, type GuardStats, type Rule,
} from "antiforeign-stele";
import { observeAutomation } from "antiforeign-stele/browser";
import { renderPrometheus } from "antiforeign-stele/metrics";

const rule: Rule = { id: "pair", allOf: ["automated-click", "keyless-fill"], action: "block" };
const guard = createGuard({
  mode: "shadow", policyId: "booking", policyVersion: "1",
  policies: { suspicious: "observe", "likely-automated": "block" },
  rules: [rule],
  onDecision: (decision: Decision) => { console.log(decision.wouldBlock); },
});
const monitor = observeAutomation(document.querySelector("form")!);
const snapshot = monitor.inspect();
const activity: Activity = snapshot.activity;
const decision = guard.check(new Request("https://example.test", { headers: snapshot.headers }));
const response: Response | null = decisionResponse(decision);
guard.setMode("enforce");
guard.recordOutcome(decision, { actor: "human", converted: true });
const stats: GuardStats = guard.stats();
const metrics: string = renderPrometheus(stats);
const cors: string = requestHeaders.join(", ");
monitor.reset();
monitor.stop();
// @ts-expect-error misspelled activity names cannot silently disable a policy
createGuard({ policies: { likelyAutomated: "block" } });
// @ts-expect-error callbacks receive immutable snapshots
decision.action = "allow";
