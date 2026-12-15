import { createBurstCounter, type BurstOptions } from "./burst.js";
import { compilePolicy, validateMode, type Action, type Mode, type PolicyOptions, type Signal } from "./policy.js";
import { createStats } from "./stats.js";
import {
  type Activity, browserUseHeader, centerHeader, classifyActivity, clickHeader, fillHeader,
  inputHeader, isHeadless, sdkHeader, sdkProtocol, webdriverHeader,
} from "./signals.js";

export type { Activity, Action, BurstOptions, Mode, PolicyOptions, Signal };
export type { Rule } from "./policy.js";
export type { Outcome } from "./stats.js";
export { requestHeaders, sdkProtocol } from "./signals.js";

export const defaultAgents = Object.freeze([
  "ChatGPT-User", "GPTBot", "OAI-SearchBot",
  "Claude-User", "ClaudeBot", "Claude-SearchBot",
  "Perplexity-User", "PerplexityBot",
]);

export type SdkStatus = "current" | "missing" | "unsupported";

export interface GuardOptions extends PolicyOptions {
  /** Replaces the default list of case-insensitive User-Agent product names. */
  agents?: readonly string[];
  /** Enabled only when configured. Supply a trusted, opaque key per request. */
  burst?: BurstOptions;
  /** Receives one immutable decision per check. Rejections are counted, never awaited. */
  onDecision?: (decision: Decision) => unknown;
}

export interface Decision {
  readonly policyId: string;
  readonly policyVersion: string;
  readonly mode: Mode;
  readonly action: Action;
  readonly wouldBlock: boolean;
  readonly blockedBy: readonly string[];
  readonly matchedRules: readonly string[];
  readonly signals: readonly Signal[];
  readonly sdk: SdkStatus;
  /** Only an explicit match against the configured agent list. */
  readonly agent: string | null;
  /** Literal product name, independent of how the browser was operated. */
  readonly tool: string | null;
  readonly activity: Activity;
  /** HTTP status emitted by this guard. Passing requests have no assigned status. */
  readonly status: 403 | 429 | null;
  readonly retryAfter: number | null;
  readonly durationMs: number;
}

interface NodeRequest {
  headers: Record<string, string | string[] | undefined>;
}

interface NodeResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(): void;
}

function matchProducts(agents: readonly string[]) {
  const names = new Map<string, string>();
  for (const name of agents) {
    if (typeof name !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(name)) {
      throw new TypeError("Invalid agent product name");
    }
    names.set(name.toLowerCase(), name);
  }
  if (names.size === 0) return () => null;

  // Match whole products (including those in a "compatible;" comment), not substrings.
  const alternatives = [...names.keys()].map(name => name.replaceAll(".", "\\.")).join("|");
  const products = new RegExp("(?:^|[\\s(,;])(" + alternatives + ")(?=$|[\\s/),;])", "i");
  return (userAgent: string) => {
    const product = products.exec(userAgent)?.[1];
    return product ? names.get(product.toLowerCase()) ?? null : null;
  };
}

// Literal names are weak hints only. Actual browsers can send a generic Chrome UA.
const identifyTool = matchProducts([
  "Pickle", "PickleAI", "Browser-Use", "BrowserUse", "ego-lite", "ego-browser", "EgoLite", "Aside",
]);

function header(headers: Headers | NodeRequest["headers"], name: string) {
  if (typeof headers.get === "function") return headers.get(name);
  const value = (headers as NodeRequest["headers"])[name];
  return Array.isArray(value) ? value.join(", ") : value;
}

export function createGuard(options: GuardOptions = {}) {
  const { agents = defaultAgents, burst, onDecision } = options;
  if (!Array.isArray(agents)) throw new TypeError("agents must be an array");
  const identify = matchProducts(agents);
  const counter = burst === undefined ? undefined : createBurstCounter(burst);
  const policy = compilePolicy(options, !!counter);
  const metrics = createStats(policy.ruleIds, onDecision);
  let mode = validateMode(options.mode === undefined ? "enforce" : options.mode);

  function setMode(next: Mode) {
    mode = validateMode(next);
  }

  /** Evaluate and count a single request. Never retain headers or the application key. */
  function check({ headers }: Pick<Request, "headers"> | NodeRequest, key?: string): Decision {
    const start = performance.now();
    const userAgent = header(headers, "user-agent") ?? "";
    const signals: Signal[] = [];
    const agent = identify(userAgent);
    const tool = identifyTool(userAgent);
    if (agent) signals.push("agent");
    if (tool) signals.push("tool");
    if (isHeadless(userAgent)) signals.push("headless");
    if (header(headers, webdriverHeader) === "1") signals.push("webdriver");
    const hints = {
      browserUse: header(headers, browserUseHeader) === "1",
      automatedClick: header(headers, clickHeader) === "1",
      repeatedCenter: header(headers, centerHeader) === "1",
      keylessFill: header(headers, fillHeader) === "1",
      directInput: header(headers, inputHeader) === "1",
    };
    if (hints.browserUse) signals.push("browser-use");
    if (hints.automatedClick) signals.push("automated-click");
    if (hints.repeatedCenter) signals.push("repeated-center");
    if (hints.keylessFill) signals.push("keyless-fill");
    const activity = classifyActivity(hints);
    if (activity === "likely-automated") signals.push("automation");
    const retry = counter?.hit(key) ?? 0;
    if (retry) signals.push("burst");

    const protocol = header(headers, sdkHeader);
    const result = policy.evaluate(activity, signals, mode);
    const rateOnly = result.blockedBy.length === 1 && result.blockedBy[0] === "signal:burst";
    const decision: Decision = Object.freeze({
      ...result,
      blockedBy: Object.freeze(result.blockedBy),
      matchedRules: Object.freeze(result.matchedRules),
      signals: Object.freeze(signals), agent, tool, activity,
      sdk: protocol === undefined || protocol === null ? "missing" : protocol === sdkProtocol ? "current" : "unsupported",
      status: result.action !== "block" ? null : rateOnly ? 429 : 403,
      retryAfter: result.action === "block" && rateOnly ? retry : null,
      durationMs: Math.max(0, performance.now() - start),
    });
    metrics.count(decision);
    return decision;
  }

  /** Fetch handler. A null result passes control back to the application. */
  function response(request: Request, key?: string): Response | null {
    return decisionResponse(check(request, key));
  }

  /** Node HTTP / Express-compatible middleware. */
  function middleware<R extends NodeRequest = NodeRequest>(getKey?: (request: R) => string | undefined) {
    return (req: R, res: NodeResponse, next: () => void) => {
      const result = check(req, getKey?.(req));
      if (!result.status) return next();
      res.statusCode = result.status;
      res.setHeader("Cache-Control", "no-store");
      if (result.retryAfter !== null) res.setHeader("Retry-After", String(result.retryAfter));
      res.end();
    };
  }

  function stats() {
    return {
      policyId: policy.policyId, policyVersion: policy.policyVersion,
      ...metrics.snapshot(mode), burst: counter?.stats() ?? null,
    };
  }

  return { check, response, middleware, stats, setMode, recordOutcome: metrics.recordOutcome };
}

/** Build the response from an existing decision without counting the request again. */
export function decisionResponse(decision: Decision): Response | null {
  if (!decision.status) return null;
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (decision.retryAfter !== null) headers.set("Retry-After", String(decision.retryAfter));
  return new Response(null, { status: decision.status, headers });
}

export type Guard = ReturnType<typeof createGuard>;
export type GuardStats = ReturnType<Guard["stats"]>;
