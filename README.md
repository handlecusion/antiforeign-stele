# 척화비 · antiforeign-stele

[English](./README.en.md)

AI 에이전트의 접근을 경로별로 차단하고, 브라우저 자동화가 의심되는 요청을 집계하는 npm 패키지입니다. Node.js와 Fetch API를 지원합니다.

![등산길에서 척화비 위에 한 발을 척 올린 흥선대원군](./assets/cheokhwabi.webp)

> 흥선대원군식 쇄국정책은 안타깝지만, 굳이 척화비를 세워야 한다면 예매 버튼 앞에만 세웁시다.

공연 시간을 대신 알아봐 주는 에이전트까지 막고 싶지는 않았습니다. 예매처럼 요청이 몰리는 곳에만 이 패키지를 붙이고, 어떤 요청이 걸리는지 먼저 살펴볼 수 있습니다.

## 설치

Node.js 20 이상에서 쓰는 ESM 패키지입니다. TypeScript 선언을 포함하며 런타임 의존성은 없습니다.

npm 공개 전에는 이 저장소에서 `npm ci && npm run release:check`를 실행한 뒤 각 프로젝트에서 `npm install /path/to/antiforeign-stele-1.0.0.tgz`로 설치하세요. 공개 후에는 프런트엔드와 서버에서 각각 다음 명령을 실행합니다.

```sh
npm install antiforeign-stele
```

## 예매 경로에 정책 적용하기

경로마다 요청 처리 함수 밖에서 가드를 한 번 만드세요. 이 Express 예시는 예매 요청을 모두 통과시키면서 차단될 요청을 집계합니다. `app`과 `reserve`는 서비스의 Express 앱과 예매 처리 함수입니다.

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

- `createGuard()`의 기본 모드는 `enforce`이며 `agent`만 차단합니다. 예시의 `shadow`에서는 차단 대상도 `action: "observe"`로 통과하고 `wouldBlock`과 `blockedBy`에 판정과 근거를 남깁니다. 검증 후 `guard.setMode("enforce")`로 적용하고 문제가 생기면 `guard.setMode("shadow")`로 되돌리세요. 변경은 해당 인스턴스의 다음 요청부터 적용됩니다.
- `policies`는 조작 유형별 기본 동작(`allow`, `observe`, `block`)을 지정합니다. `blockOn`에 든 신호는 하나만 있어도 차단 조건을 충족합니다. `blockOn: []`는 이 신호 목록만 비웁니다.
- `rules`에는 `observe` 또는 `block`을 지정합니다. `allOf`는 모두, `anyOf`는 하나 이상 일치해야 합니다. 두 조건을 함께 쓰면 둘 다 충족해야 합니다. 위 규칙은 WebDriver와 자동 클릭 또는 키 없는 채우기가 함께 잡힐 때 일치합니다.
- 여러 조건이 겹치면 `block`, `observe`, `allow` 순으로 적용합니다. `allow`로 별도 차단 조건을 취소할 수 없습니다. `matchedRules`에는 관찰 규칙까지 포함됩니다.
- `policyId`, `policyVersion`, 규칙 `id`에는 영문자나 숫자로 시작하고 영문자, 숫자, `.`, `_`, `-`로 구성된 1~64자의 고정값을 쓰세요. 같은 정책 안에서 규칙 이름은 고유해야 합니다. 정책을 바꿀 때 버전을 올리면 이전 결과와 나눠 볼 수 있습니다.

Fetch에서는 위 가드를 재사용해 `guard.response(request, key)`를 호출합니다. 통과하면 `null`, 차단하면 HTTP 403 또는 429 응답을 반환합니다. `key`는 요청 빈도를 집계할 때만 필요합니다.

```js
export function POST(request) {
  return guard.response(request) ?? reserve(request)
}
```

### 기본 신호와 동작

| 신호 | 감지 기준 | 기본 동작 |
| --- | --- | --- |
| `agent` | User-Agent에서 목록에 등록한 제품명을 발견함 | 403 차단 |
| `tool` | User-Agent에 브라우저나 도구 이름이 있음 | 이름만 집계하고 통과 |
| `automation` | 자동 클릭·키 없는 채우기·Browser Use 표시 중 두 종류 이상이 겹침 | 관찰 후 통과 |
| `browser-use` | Browser Use의 페이지 관찰 표시가 함께 발견됨 | 관찰 후 통과 |
| `automated-click` | 마우스 클릭에서 자동화 패턴이 나타남 | 관찰 후 통과 |
| `repeated-center` | 30초 안에 서로 다른 두 요소의 정중앙을 마우스로 누름 | 관찰 후 통과 |
| `keyless-fill` | 키 입력 없이 여러 입력란을 연달아 채움 | 관찰 후 통과 |
| `headless` | User-Agent에 `HeadlessChrome`이 있음 | 관찰 후 통과 |
| `webdriver` | 브라우저가 `x-stele-webdriver: 1`을 보냄 | 관찰 후 통과 |
| `burst` | 같은 키의 요청 수가 설정한 시간 구간에서 한도를 넘음 | 설정하면 관찰 후 통과 |

기본 제품명은 [OpenAI](https://developers.openai.com/api/docs/bots)의 `ChatGPT-User`, `GPTBot`, `OAI-SearchBot`, [Anthropic](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)의 `Claude-User`, `ClaudeBot`, `Claude-SearchBot`, [Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers)의 `Perplexity-User`, `PerplexityBot`입니다. 검색용 크롤러도 포함하므로 공개 페이지에 적용할 때는 범위를 확인하세요.

## 브라우저 자동화 감지하기

서비스가 보호할 폼에 `observeAutomation()`을 붙인 뒤, **요청을 보내기 직전**에 `inspect()`를 호출하세요. 브라우저가 일반 Chrome으로 보이고 WebDriver가 꺼져 있어도 클릭과 입력에서 자동화 징후를 찾습니다.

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

인수를 생략하면 문서 전체를 관찰합니다. 클릭과 입력 신호는 15초 뒤 만료됩니다. 예시는 같은 입력을 재시도할 때 첫 제출 헤더를 유지합니다. 성공하면 `monitor.reset()`으로 초기화하고 폼을 제거할 때는 `monitor.stop()`을 호출하세요. 별도 요청을 시작하거나 조작권을 넘길 때는 `pending`도 함께 비우세요. 중복 예매 방지는 서버에서 처리해야 합니다. 감지기는 입력값, 누른 키, 좌표를 저장하지 않습니다. 예시의 폼 데이터는 서비스 코드가 보냅니다.

**v1.0 연동 변경**  활성 관찰기는 조작 신호가 없어도 `x-stele-sdk: 1`을 보냅니다. 교차 출처 요청은 사전 요청(OPTIONS)이 생길 수 있으므로 서버 패키지에서 내보낸 `requestHeaders`를 기존 CORS 허용 헤더 목록에 더하세요. 이 값은 프로토콜 버전이며 인증 수단으로 쓸 수 없습니다. 이전 클라이언트의 신호도 처리하되 버전 표시가 없으면 `missing`으로 집계합니다.

이벤트 수집 없이 현재 환경만 확인하려면 `inspectBrowser()`를 쓰세요. [WebDriver](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/webdriver)와 Browser Use 표시를 확인합니다. 두 방식 모두 `{ webdriver, headless, browserUse, automatedClick, keylessFill, repeatedCenter, activity, headers }`를 반환합니다. `inspectBrowser()`의 `activity`는 항상 `unknown`입니다.

### Aside와 ego-lite에서 직접 조작과 자동화 구분하기

브라우저의 `monitor.inspect()`와 서버의 `guard.check(request)`는 요청마다 `activity`를 판정합니다. 같은 브라우저에서 사람이 입력하다가 에이전트에게 맡겨도 브라우저 이름은 판정에 쓰지 않습니다.

| `activity` | 판단 근거 | 아래 정책에서의 처리 |
| --- | --- | --- |
| `unknown` | 접속만 했거나 조작을 판정할 정보가 부족함 | 통과 |
| `manual-like` | 같은 입력칸에서 키 누름 직후 문자 입력, IME 조합 종료 또는 일반적인 마우스 클릭을 관찰함 | 통과 |
| `suspicious` | 자동 클릭, 키 입력 없는 채우기, 정중앙 반복 클릭 징후가 있으나 근거가 부족함 | 관찰 후 통과 |
| `likely-automated` | `automated-click`, `keyless-fill`, `browser-use` 중 두 종류 이상을 감지함 | `automation`으로 403 차단 |

다음 설정은 위 판정과 별개로 `agents` 목록에 등록한 제품도 차단합니다. 기본 설정에서는 `automation`을 관찰만 합니다.

```js
import { createGuard } from "antiforeign-stele"

const guard = createGuard({
  blockOn: ["agent", "automation"],
})
app.post("/api/reservations", guard.middleware(), reserve)
```

`manual-like`는 사람임을 증명하지 않습니다. 브라우저가 [신뢰하는 이벤트](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted)도 자동화 도구가 만들 수 있습니다. 브라우저는 직접 조작과 비슷할 때 `x-stele-direct-input: 1`을 보냅니다. 이 헤더로 자동화 신호나 서버 차단을 취소할 수 없습니다. 교차 출처 요청을 쓴다면 이 헤더도 CORS 설정에 포함하세요.

`automated-click`은 [마우스를 누를 때의 압력](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/pressure), 누른 시간, 요소 중앙과의 거리를 조합합니다. 터치와 펜은 제외합니다. `keyless-fill`은 3초 안에 서로 다른 두 텍스트 입력란이 키 입력 없이 채워질 때 잡힙니다. 붙여넣기, IME 조합 입력, 비밀번호 칸을 제외해도 자동 완성이나 보조 입력 도구가 감지될 수 있습니다. 처음에는 관찰 모드로 확인하세요.

`repeated-center`는 30초 안에 서로 다른 두 요소를 각각 가로·세로 중앙에서 0.25 CSS 픽셀 이내로 클릭하면 켜집니다. 같은 버튼을 두 번 누르면 이 신호는 켜지지 않습니다. 사람도 정중앙을 누를 수 있어 기본 정책과 위 예시에서는 관찰만 합니다.

### 도구별로 확인한 범위

저장소에서 `npm run probe`를 실행하고 출력된 로컬 주소를 여세요. 패키지를 설치한 프로젝트에서는 `node node_modules/antiforeign-stele/examples/probe.mjs`로 실행합니다. 이 페이지는 입력값을 전송하지 않습니다. `npm run probe -- --shadow`로 차단 없이 실험하고 같은 주소의 `/metrics`에서 누적 지표를 확인할 수 있습니다.

v0.4.0에서 위 정책으로 두 브라우저를 테스트했습니다. 모두 처음 접속했을 때는 `unknown`으로 통과했습니다.

| 브라우저 | CLI로 두 칸을 채우고 버튼 클릭 | Peekaboo로 macOS 키를 하나씩 입력하고 Enter로 제출 |
| --- | --- | --- |
| Aside | `likely-automated` · 403 | `manual-like` · 200 |
| ego-lite | `likely-automated` · 403 | `manual-like` · 200 |

각 방식으로 한 번씩 제출했습니다. 두 CLI 모두 `automated-click`과 `keyless-fill`이 함께 잡혔습니다. Peekaboo도 자동화 도구이므로 이 실험으로 실제 사용자의 오탐률을 알 수 없습니다.

#### 이전 버전의 실험

두 칸을 채우고 제출하는 작업을 테스트했습니다. 처음 세 도구는 로컬에서, 피클은 모든 요청을 통과시키는 Vercel 실험 페이지에서 확인했습니다.

| 도구 | 척화비 버전 | 제출 시 감지한 신호 | 결과 |
| --- | --- | --- | --- |
| Browser Use 1.0.12, 로컬 헤드리스 Chromium | v0.2.0 | `browser-use`, `automated-click`, `webdriver`, `headless` | 403 |
| ego-lite 0.6.5.30 | v0.2.0 | `automated-click`, `keyless-fill` | 403 |
| Aside CLI 2.26.1213.1715 | v0.2.0 | `automated-click`, `keyless-fill` | 403 |
| 피클, 첫 제출 | v0.2.0 | 감지 신호 없음 | 통과 |
| 피클, 두 번째 제출 | v0.3.0 | `repeated-center` | 관찰 후 통과 |

피클의 두 번째 제출에서는 마우스를 누른 3회 중 2회가 서로 다른 두 요소의 정중앙에 맞아 `repeated-center`가 기록됐습니다. 첫 제출 때는 두 대상이 달랐는지 집계하지 않았습니다. 버전별로 한 번씩 테스트했으므로 이 결과만으로 감지율이나 오탐률을 추정할 수 없습니다.

[피클은 자체 브라우저에서 작업하며 사용자가 조작을 넘겨받을 수 있습니다.](https://www.pickle.com/help/tasks/take-over-browser) 이 표의 행동 신호만으로 제품명을 판별할 수는 없습니다. 일반 브라우저로 페이지를 읽기만 하거나 브라우저가 신호를 생략하면 감지하지 못할 수 있습니다. [User-Agent도 변경할 수 있으므로](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Browser_detection_using_the_user_agent) 접근 권한은 서버에서 별도로 확인하세요.

`tool`은 User-Agent에 `Pickle`, `PickleAI`, `Browser-Use`, `BrowserUse`, `ego-lite`, `ego-browser`, `EgoLite`, `Aside`가 제품명으로 적혀 있을 때만 잡힙니다. 일반 Chrome으로 표시되면 `tool`은 `null`입니다. 대소문자를 무시하고 제품명 전체를 비교하므로 `Pickleball`은 `Pickle`에 걸리지 않습니다.

**v0.4.0 변경점** — 도구 이름은 `tool`과 `byTool`에 집계합니다. `agent`와 `byAgent`에는 `agents` 목록과 일치한 이름만 남습니다. `tool` 신호만 있으면 기본 동작은 `allow`입니다. `agents`로 기본 목록을 대체해 브라우저 이름을 직접 등록하거나 `blockOn`에 `tool`을 넣으면 직접 조작도 차단될 수 있습니다.

## 반복 요청 집계하기

예매 API에서 10초 구간마다 같은 키의 **31번째 요청부터** 관찰하는 설정입니다. `activityKey`는 서비스가 인증 후 부여한 임시 집계용 문자열입니다. 세션 토큰이나 원본 IP를 넣지 마세요.

```js
import { createGuard } from "antiforeign-stele"

const guard = createGuard({
  blockOn: [],
  burst: { limit: 30, windowMs: 10_000, maxKeys: 1024 },
})

app.post("/api/reservations", guard.middleware(req => req.user?.activityKey), reserve)
```

- 모든 키가 같은 고정 시간 구간을 씁니다. 구간이 바뀌면 다음 요청이나 통계 조회 때 키를 비웁니다. 별도 타이머는 없습니다.
- 키는 1~128자이며 구간별 최대 개수는 기본 1,024개입니다. 키가 없거나 길이가 맞지 않거나 한도에 도달한 뒤 새 키가 들어오면 해당 요청의 빈도 집계만 건너뛰고 `burst.skipped`를 올립니다.

`burst.skippedBy`는 `missing`, `invalid`, `capacity`로 누락 이유를 구분합니다. `blockOn`에 `burst`를 넣고 이 신호만 차단 사유이면 HTTP 429와 다음 구간까지 남은 초를 `Retry-After`로 보냅니다. 다른 차단 사유가 있거나 이름을 붙인 규칙이 차단하면 403입니다. 차단 응답에는 `Cache-Control: no-store`가 붙습니다.

집계는 가드 인스턴스별 메모리에 남고 재시작하면 사라집니다. 집계 키는 해당 구간 동안 메모리에 그대로 보관하며 통계에는 노출하지 않습니다. 서버가 여러 대일 때는 인스턴스마다 한도가 적용됩니다. 서비스 전체의 한도를 보장하려면 공용 저장소나 게이트웨이에서 별도로 제한하세요.

## 운영 지표와 오탐 확인하기

`guard.stats()`는 누적 통계의 복사본을 반환합니다. 비율은 0~1이며 분모가 0이면 `null`입니다. 같은 요청은 `check`, `response`, 미들웨어 중 하나로 한 번만 판정하세요.

| 지표 | 해석 |
| --- | --- |
| `requests`, `allowed`, `observed`, `blocked` | 전체 요청 수와 세 동작별 건수. `observed`도 통과합니다. `rateLimited`는 실제 429 건수입니다. |
| `byMode.shadow`, `byMode.enforce` | 모드별 `wouldBlockRate`는 차단 조건 충족률, `blockRate`는 실제 차단률입니다. |
| `signals`, `byRule`, `byActivity`, `byAgent`, `byTool` | 한 요청이 신호나 규칙 여러 개에 잡힐 수 있습니다. |
| `bySdk`, `sdkMissingRate` | `current`, `missing`, `unsupported` 건수와 전체 중 표시 누락률입니다. 브라우저용 경로에서 배포 전후를 비교하세요. |
| `byMode[mode].falsePositiveRate`, `automationBlockRate` | 각각 사람 또는 자동화로 별도 확인된 요청 중 차단 조건에 걸린 비율입니다. |
| `byMode[mode].conversionRate` | 성공·실패를 보고한 요청 중 성공 비율입니다. |
| `durationMs`, `callbackErrors` | 판정 시간의 합과 누적 히스토그램, 콜백 오류 횟수입니다. 판정 시간에 콜백과 네트워크는 포함되지 않습니다. |

오탐률과 전환율에는 서비스가 확인한 결과가 필요합니다. 아래 Fetch 예시는 `reserve`가 예매 성공 여부와 HTTP 응답을 반환하고, `verifiedActor`는 별도로 검증한 값(`human`, `automation` 또는 미확인 시 `undefined`)이라고 가정합니다.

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

같은 가드에서 원본 판정 객체당 한 번만 보고하세요. `manual-like`를 사람으로 간주하거나 클라이언트가 보낸 분류를 정답으로 쓰면 오탐률을 신뢰할 수 없습니다. 위 전환율의 분모에는 예매 처리까지 간 요청만 들어갑니다. 차단을 포함한 전체 예매 시도의 전환율은 서비스에서 별도로 추적하세요.

`createGuard({ onDecision })`로 매 판정마다 읽기 전용 결과를 받을 수 있습니다. 원본 헤더, URL, IP, 집계 키는 전달하지 않습니다. 콜백의 예외와 Promise 거부는 `callbackErrors`에 집계합니다. 가드는 Promise를 기다리거나 재시도하지 않습니다. 동기 처리는 짧게 유지하고 외부 전송이 필요하면 서비스에서 대기열 크기를 제한하세요.

### Prometheus 연결하기

다음 핸들러는 접근이 제한된 내부 `/metrics` 경로에 연결하세요. 여러 가드의 통계를 전달할 때 `policyId`와 `policyVersion` 조합은 각각 달라야 합니다.

```js
import { renderPrometheus, prometheusContentType } from "antiforeign-stele/metrics"

export function metrics() {
  return new Response(renderPrometheus(guard.stats()), {
    headers: { "Content-Type": prometheusContentType, "Cache-Control": "no-store" },
  })
}
```

최근 5분간 정책별 예상 차단률은 각 인스턴스의 건수를 합쳐 계산합니다. 요청이 없는 구간은 제외합니다.

```promql
sum by (job, policy, version, mode) (rate(stele_would_block_total[5m]))
/
(sum by (job, policy, version, mode) (rate(stele_requests_total[5m])) > 0)
```

실제 차단률은 분자에 `stele_blocked_total`을 쓰세요. 출시 전에는 `shadow`에서 확인된 사람 표본 수와 오탐률을 함께 보고, 적용 후에는 전환율과 실제 차단률을 비교하세요. `stele_callback_errors_total`과 `stele_burst_skipped_total`의 증가, SDK 누락률 급등, `stele_decision_duration_seconds`의 지연 상승을 모니터링하세요.

[알림 규칙 예시](./examples/stele.rules.yml)를 Prometheus의 `rule_files`에 추가할 수 있습니다. 최근 30분간 확인된 사람 요청이 200건 이상이고 예상 차단률이 1%를 넘거나, 최근 10분간 `reservations` 요청이 100건 이상이고 SDK 누락률이 20%를 넘는 상태가 각각 5분 지속되면 경고합니다. 키 한도 초과와 콜백 오류는 최근 5분간 발생 여부를 봅니다. 이 기준은 예시입니다. 서비스 표본 수와 평소 트래픽에 맞춰 정책 이름, 집계 범위, 기준값을 조정하세요. 알림 수신처는 운영 환경의 Alertmanager에서 설정합니다.

## 검증과 라이선스

`npm test`는 빌드와 동작을 검증합니다. `npm run test:pack`은 패키지 구성과 외부 프로젝트의 오프라인 설치, 타입, 동작을 검사합니다. `npm run release:check`는 전체 검사 후 같은 파일로 `npm publish --dry-run`을 실행하고 검증된 압축 파일을 저장합니다. 레지스트리에 업로드하지 않습니다.

[변경 이력](./CHANGELOG.md) · [MIT 라이선스](./LICENSE) · 삽화는 GPT Image로 만들었습니다.
