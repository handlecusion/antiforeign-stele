# antiforeign-stele · 척화비

[한국어](./README.md)

Block self-declared AI agents on selected routes and count signs of browser automation. Works with Node.js and Fetch handlers.

![Heungseon Daewongun rests one foot on a Cheokhwabi stone marker on a mountain trail](./assets/cheokhwabi.webp)

> It’s a shame to bring back Heungseon Daewongun’s isolationism. If we must put up a stone warning visitors to stay out, let’s put it right by the “Book now” button.

I’d still like an agent to look up concert times for me. You can start by observing traffic on the booking route and leave the concert listings open.

## Install

This ESM package targets Node.js 20 or later. It includes TypeScript declarations and has no runtime dependencies.

Until the first npm release, build the archive in this repository.

```sh
npm ci --ignore-scripts
npm run release:check
```

In each frontend and server project, replace the path below with the location of the archive you just built.

```sh
npm install /path/to/antiforeign-stele-1.0.0.tgz
```

## Protect a booking route

Create one guard per protected route outside the request handler. This Express example counts requests that would be blocked while letting bookings through. Use your own Express app and booking handler for `app` and `reserve`.

```js
import { createGuard } from "antiforeign-stele"

const guard = createGuard({
  policyId: "reservations",
  policyVersion: "1",
  mode: "shadow",
  blockOn: ["agent"],
  policies: { suspicious: "observe", "likely-automated": "block" },
  rules: [{
    id: "driver-with-input",
    allOf: ["webdriver"],
    anyOf: ["automated-click", "keyless-fill"],
    action: "block",
  }],
})

app.post("/api/reservations", guard.middleware(), reserve)
```

- `createGuard()` defaults to `enforce` and blocks only `agent`. In `shadow`, would-be denials pass with `action: "observe"`. Inspect `wouldBlock` and `blockedBy`. Call `guard.setMode("enforce")` to apply the policy or `guard.setMode("shadow")` to roll back. A switch affects subsequent requests on this instance.
- `policies` sets a baseline action (`allow`, `observe` or `block`) for each activity. Any signal in `blockOn` independently calls for a block. `blockOn: []` clears only that list.
- A named rule can `observe` or `block`. All signals in `allOf` and at least one in `anyOf` must match when both are present. The example matches WebDriver together with an automated click or a keyless fill.
- `block` takes precedence over `observe`, followed by `allow`. An activity set to `allow` cannot override an explicit block. `matchedRules` includes observation rules.
- Use stable 1–64 character labels for `policyId`, `policyVersion` and each rule `id`. Start with an ASCII letter or digit and use only those characters plus `.`, `_` and `-`. Rule IDs must be unique within a policy. Bump the policy version when changing rules to separate their metrics.

In a Fetch handler, reuse the guard above. `guard.response(request, key)` returns `null` on pass or an HTTP 403 or 429 response on denial. Supply a key only for burst tracking.

```js
export function POST(request) {
  return guard.response(request) ?? reserve(request)
}
```

### Default signals and actions

| Signal | Trigger | Default behavior |
| --- | --- | --- |
| `agent` | A listed product name appears in the User-Agent | Block with 403 |
| `tool` | A known browser or tool name appears in the User-Agent | Count the name and allow |
| `automation` | At least two of automated clicks, keyless fills and Browser Use markers occur together | Observe and allow |
| `browser-use` | Several Browser Use observer markers appear together | Observe and allow |
| `automated-click` | A mouse click matches an automation pattern | Observe and allow |
| `repeated-center` | Mouse clicks land at the centers of two different elements within 30 seconds | Observe and allow |
| `keyless-fill` | Multiple fields are filled without typing | Observe and allow |
| `headless` | The User-Agent contains `HeadlessChrome` | Observe and allow |
| `webdriver` | The browser sends `x-stele-webdriver: 1` | Observe and allow |
| `burst` | A key exceeds the request limit in one time window | Observe and allow when configured |

The default products are [OpenAI’s](https://developers.openai.com/api/docs/bots) `ChatGPT-User`, `GPTBot` and `OAI-SearchBot`, [Anthropic’s](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler) `Claude-User`, `ClaudeBot` and `Claude-SearchBot`, and [Perplexity’s](https://docs.perplexity.ai/docs/resources/perplexity-crawlers) `Perplexity-User` and `PerplexityBot`. The list includes search crawlers, so check the scope before applying it to public pages.

## Detect browser automation

Attach `observeAutomation()` to the protected form and call `inspect()` **just before sending the request**. Clicks and edits can reveal automation even when the browser reports a standard Chrome User-Agent and WebDriver is off.

```js
import { observeAutomation } from "antiforeign-stele/browser"

const form = document.querySelector("#reservation")
const monitor = observeAutomation(form)
let pending
let sending = false

form.addEventListener("input", () => { pending = undefined })
form.addEventListener("submit", async event => {
  event.preventDefault()
  if (sending) return
  pending ??= monitor.inspect().headers
  const headers = pending
  sending = true
  try {
    const response = await fetch("/api/reservations", {
      method: "POST", headers, body: new FormData(form),
    })
    if (response.ok && pending === headers) {
      pending = undefined
      monitor.reset()
    }
    if (!response.ok) console.warn(response.status)
  } catch (error) {
    console.error(error)
  } finally {
    sending = false
  }
})
```

Omit the argument to observe the whole document. Interaction hints expire after 15 seconds. The example keeps the first submission headers when retrying unchanged input. Reset the monitor after success and call `monitor.stop()` on unmount. Clear `pending` and reset the monitor together when starting over or handing off control. Handle duplicate bookings on the server. The observer stores no field values, key names or coordinates. The application sends the form data in this example.

**v1.0 integration change**  An active observer sends `x-stele-sdk: 1` even on a quiet page. Cross-origin requests may trigger an OPTIONS preflight. Add `requestHeaders` from the server entry point to the existing CORS header allowlist. The marker is a self-reported protocol version and provides no authentication. Hints from earlier clients still work and count as `missing` if they omit the marker.

For an environment check without event listeners, use `inspectBrowser()`. It checks [WebDriver](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/webdriver) and Browser Use markers. Both APIs return `{ webdriver, headless, browserUse, automatedClick, keylessFill, repeatedCenter, activity, headers }`. The `activity` from `inspectBrowser()` is always `unknown`.

### Distinguish direct input from automation in Aside and ego-lite

The browser's `monitor.inspect()` and the server's `guard.check(request)` classify `activity` per request. A person and an agent can share a tab. The browser name does not affect this classification.

| `activity` | Evidence | Policy below |
| --- | --- | --- |
| `unknown` | Page load or insufficient interaction evidence | Allow |
| `manual-like` | A keystroke followed by an edit in the same field, the end of IME composition or an ordinary mouse click | Allow |
| `suspicious` | An automated click, keyless fill or repeated center clicks without enough corroboration | Observe and allow |
| `likely-automated` | At least two of `automated-click`, `keyless-fill` and `browser-use` | Block with 403 via `automation` |

This policy also blocks products on the `agents` list independently of activity. The default policy only observes the `automation` signal.

```js
import { createGuard } from "antiforeign-stele"

const guard = createGuard({
  blockOn: ["agent", "automation"],
})
app.post("/api/reservations", guard.middleware(), reserve)
```

`manual-like` cannot prove a person is present. Automation can also produce [trusted browser events](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted). The observer sends `x-stele-direct-input: 1` for this activity. This header cannot cancel automation signals or server blocks. Include it in your CORS configuration for cross-origin requests.

`automated-click` combines [mouse pressure](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/pressure), press duration and distance from the center of a control. Touch and pen events are excluded. `keyless-fill` flags two distinct text fields filled within three seconds without typing. Paste, IME composition and password fields are excluded. Autofill and assistive tools can still trigger hints. Start in observation mode to check the impact.

`repeated-center` flags clicks on two different elements within 30 seconds when each lands within 0.25 CSS pixels of the center on both axes. Clicking the same button twice does not trigger this signal. People can click precise centers too, so the default policy and the example above only observe this signal.

## Confirmed agent blocks

For each trial, the tool filled in two fields and clicked the submit button on a local test page. The table lists only requests where the server blocked `POST /check` with HTTP 403.

| Package version | Tool | Test environment and route | Signals | Response |
| --- | --- | --- | --- | --- |
| v0.4.0 | Aside CLI | Local `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |
| v0.4.0 | ego-lite CLI | Local `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |
| v0.2.0 | Browser Use 1.0.12 (headless Chromium) | Local `POST /check` | `browser-use`, `automated-click`, `webdriver`, `headless` | HTTP 403 |
| v0.2.0 | ego-lite 0.6.5.30 | Local `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |
| v0.2.0 | Aside CLI 2.26.1213.1715 | Local `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |

The local probes used different policies.

- v0.4.0 used `blockOn: ["agent", "automation"]`. Both CLIs triggered an automated click and a keyless fill, resulting in `likely-automated` activity. The trial notes did not include the CLI versions.
- v0.2.0 used `blockOn: ["browser-use", "automated-click"]`. Either signal was sufficient to block a request.

Each row represents one submission. These trials cannot establish detection or false positive rates.

### Does this block Pickle?

The Pickle trials on Vercel only observed activity. We recorded `repeated-center` in v0.3.0. This signal alone is too weak to justify a block. [Pickle can hand control of the browser back to a person during a task.](https://www.pickle.com/help/tasks/take-over-browser)

Behavioral signals alone cannot identify a product. Read-only browsing and clients that omit the hints can go undetected. [User-Agent strings can be spoofed](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Browser_detection_using_the_user_agent). Keep authorization checks on the server.

`tool` matches the literal product names `Pickle`, `PickleAI`, `Browser-Use`, `BrowserUse`, `ego-lite`, `ego-browser`, `EgoLite` and `Aside` in a User-Agent. A generic Chrome User-Agent leaves it `null`. Product matching is case-insensitive and exact, so `Pickleball` does not match `Pickle`.

Since v0.4.0, tool names appear in `tool` and `byTool`. Only products on the configured `agents` list appear in `agent` and `byAgent`. A lone `tool` signal defaults to `allow`. Replacing the default `agents` list with one containing a browser name or adding `tool` to `blockOn` can also block direct use.

### Reproduce a block locally

Run `npm run probe` in this repository or `node node_modules/antiforeign-stele/examples/probe.mjs` in a project with the package installed. Open the local URL it prints. The test page sends no form values.

Inspect `/metrics` on the same server. Use `npm run probe -- --shadow` to preview policy decisions. For a new entry, confirm the actual denial and record the package and tool versions, environment, request path, policy, signals and HTTP status.

See the [experiment guide](https://github.com/handlecusion/antiforeign-stele/blob/main/lab/README.md) for a comparison of direct input and automation under the same conditions.

## Count bursts

This example flags the **31st request and every subsequent request** for a key during a fixed 10-second window. The application assigns a temporary, opaque `activityKey` after authentication. Keep session tokens and raw IP addresses out of the keys.

```js
import { createGuard } from "antiforeign-stele"

const guard = createGuard({
  blockOn: [],
  burst: { limit: 30, windowMs: 10_000, maxKeys: 1024 },
})

app.post("/api/reservations", guard.middleware(req => req.user?.activityKey), reserve)
```

- All keys share a fixed time window. The next request or stats read after a boundary clears the old keys. No background timers run.
- Keys must be strings of 1–128 characters. The default capacity is 1,024 keys per window. A missing or invalid key, or a new key at capacity, skips just the burst check and increments `burst.skipped`.

`burst.skippedBy` separates `missing`, `invalid` and `capacity`. If `burst` in `blockOn` is the only reason for denial, the response is HTTP 429 with `Retry-After` in seconds until the next window. Other denials, including blocks from named rules, return 403. Denials include `Cache-Control: no-store`.

Counts live in one guard instance and reset on restart. Keys stay in memory as supplied during the current window and never appear in metrics. Each replica enforces its own limit. Use a shared store or gateway for a service-wide limit.

## Monitor policy impact

`guard.stats()` returns a snapshot of cumulative counters. Ratios range from 0 to 1 and are `null` without a denominator. Use exactly one of `check`, `response` or the middleware per request.

| Metric | Interpretation |
| --- | --- |
| `requests`, `allowed`, `observed`, `blocked` | Total and counts by action. Observed requests pass. `rateLimited` counts actual 429 responses. |
| `byMode.shadow`, `byMode.enforce` | `wouldBlockRate` measures policy matches and `blockRate` measures actual denials for each mode. |
| `signals`, `byRule`, `byActivity`, `byAgent`, `byTool` | A single request can match several signals or rules. |
| `bySdk`, `sdkMissingRate` | Counts of `current`, `missing` and `unsupported`, and the share of requests missing the marker. Compare browser routes across deployments. |
| `byMode[mode].falsePositiveRate`, `automationBlockRate` | Share that would be denied among independently confirmed human and automated requests, respectively. |
| `byMode[mode].conversionRate` | Share of successful conversions among explicitly reported successes and failures. |
| `durationMs`, `callbackErrors` | Evaluation time sum and cumulative histogram, plus callback error count. Timing excludes callbacks and network latency. |

False positive and conversion rates require application feedback. This Fetch example assumes `reserve` returns a booking outcome and an HTTP response. `verifiedActor` must come from independent evidence (`human`, `automation` or `undefined` if unknown).

```js
import { decisionResponse } from "antiforeign-stele"

async function book(request, verifiedActor) {
  const decision = guard.check(request)
  const denial = decisionResponse(decision)
  if (denial) {
    if (verifiedActor) guard.recordOutcome(decision, { actor: verifiedActor })
    return denial
  }
  const { booked, response } = await reserve(request)
  guard.recordOutcome(decision, { actor: verifiedActor, converted: booked })
  return response
}
```

Submit each original decision once to the same guard. Inferring ground truth from `manual-like` or trusting a client-supplied label invalidates false positive estimates. This example measures conversion among requests reaching the booking handler. Track conversion over all attempts including denials separately in the application.

Use `createGuard({ onDecision })` to receive an immutable decision per check. It excludes raw headers, URLs, IP addresses and burst keys. Exceptions and rejected promises increment `callbackErrors`. The guard never awaits or retries a callback. Keep synchronous work short and use a bounded application queue for external exports.

### Connect Prometheus

Mount the following handler on a restricted internal `/metrics` route. When exporting several snapshots, give each a unique combination of `policyId` and `policyVersion`.

```js
import { renderPrometheus, prometheusContentType } from "antiforeign-stele/metrics"

export function metrics() {
  return new Response(renderPrometheus(guard.stats()), {
    headers: { "Content-Type": prometheusContentType, "Cache-Control": "no-store" },
  })
}
```

This PromQL query combines counts across replicas for the projected denial rate over the last five minutes. It excludes idle groups.

```promql
sum by (job, policy, version, mode) (rate(stele_would_block_total[5m]))
/
(sum by (job, policy, version, mode) (rate(stele_requests_total[5m])) > 0)
```

Use `stele_blocked_total` in the numerator for the actual denial rate. Before enabling enforcement, check the number of verified human samples alongside the false positive rate in shadow mode. After rollout, monitor conversion and actual denials. Watch for increases in `stele_callback_errors_total` and `stele_burst_skipped_total`, spikes in missing SDK markers and higher `stele_decision_duration_seconds` latency.

Add the [example alert rules](./examples/stele.rules.yml) to Prometheus `rule_files`. They warn when projected denials exceed 1% of at least 200 confirmed human requests over 30 minutes or SDK markers are missing from over 20% of at least 100 `reservations` requests over 10 minutes. Each condition must persist for five minutes. Other rules report burst capacity skips and callback errors in the last five minutes. Adapt policy names, grouping and thresholds to your traffic. Configure notification delivery in your own Alertmanager.

## Reporting problems and contributing

Use the [issue forms](https://github.com/handlecusion/antiforeign-stele/issues/new/choose) to report a false positive, missed detection or tool support request. Read the [contribution guide](https://github.com/handlecusion/antiforeign-stele/blob/main/CONTRIBUTING.md) before changing detection rules.

Report vulnerabilities and specific bypass techniques privately using the [security policy](https://github.com/handlecusion/antiforeign-stele/security/policy).

## Verification and license

`npm test` builds and tests the package. `npm run test:pack` checks the file list, offline installation, consumer types and behavior in a fresh project. `npm run release:check` runs all checks and `npm publish --dry-run` on that archive, retaining the verified tarball locally without uploading it.

[Changelog](./CHANGELOG.md) · [MIT license](./LICENSE) · Illustration generated with GPT Image.
