# Changelog

## 1.0.0

- Adopted the MIT license. The full license ships with the package.
- Added per-activity policies, named rules with `allOf` and `anyOf`, and live switching between `shadow` and `enforce`. The default remains `blockOn: ["agent"]`.
- Decisions now include the policy ID and version, actual action, projected denial, reasons, rule matches, SDK status and evaluation time. Use `decisionResponse()` after `check()` to avoid a second count.
- Added an isolated `onDecision` callback, per-mode statistics, optional verified outcomes and a Prometheus exporter at `antiforeign-stele/metrics`.
- Included example Prometheus alerts for confirmed human block risk, missing SDK markers, burst capacity and decision callback errors.
- A running browser monitor now sends `x-stele-sdk: 1` even when it has no activity signals. Include the exported `requestHeaders` in cross-origin preflight handling. Older clients remain supported and count as missing this marker.
- Rate limits triggered solely by `blockOn: ["burst"]` now return HTTP 429 with `Retry-After`. Other denials remain HTTP 403. Stats separate missing keys, invalid keys and capacity skips.
- Updated the form example to preserve a submission snapshot across retries. The application remains responsible for server-side idempotency.
- Added package contents verification, TypeScript consumer tests, offline installation tests and a release dry run.

## 0.4.0

- Separated browser product hints from activity. Added four activity classifications and reset support.

## 0.3.0

- Added the observational `repeated-center` signal for clicks on distinct elements.

## 0.2.0

- Added browser interaction signals and a local form probe.

## 0.1.0

- Added the initial Node and Fetch guard, browser inspection and bounded request counters.
