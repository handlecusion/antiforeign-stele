# 척화비(antiforeign-stele) · AI 에이전트 감지와 차단

척화비는 웹사이트에서 AI 에이전트의 요청을 감지하고 원하는 경로에서만 차단하는 npm 패키지입니다. 브라우저에서 클릭과 입력 패턴을 살피고 서버에서 이 신호와 User-Agent를 함께 확인합니다. Node.js와 Express, Fetch API를 지원합니다.

[English](https://github.com/handlecusion/antiforeign-stele/blob/main/README.en.md) · [설치](#설치) · [서버 설정](#nodejs에서-에이전트-차단하기) · [브라우저 연동](#브라우저에서-에이전트-감지하기) · [차단 실험](#에이전트-차단-실험-기록) · [운영 지표](#차단율과-오탐률-확인하기)

![등산길에서 척화비 위에 한 발을 척 올린 흥선대원군](https://raw.githubusercontent.com/handlecusion/antiforeign-stele/main/assets/cheokhwabi.webp)

> 흥선대원군식 쇄국정책은 안타깝지만, 굳이 척화비를 세워야 한다면 예매 버튼 앞에만 세웁시다.

공연 시간을 대신 알아봐 주는 에이전트까지 막고 싶지는 않았습니다. 그래서 공연 목록은 열어 두고 예매 요청만 골라서 차단할 수 있게 만들었습니다.

## 설치

Node.js 20 이상에서 사용할 수 있는 ESM 패키지입니다. TypeScript 타입 선언을 포함하며 런타임 의존성은 없습니다.

프런트엔드와 서버에서 같은 [npm 패키지](https://www.npmjs.com/package/antiforeign-stele)를 씁니다. 두 프로젝트를 따로 관리한다면 각각 설치하세요.

```sh
npm install antiforeign-stele
```

## Node.js에서 에이전트 차단하기

서버에만 설치해도 `GPTBot`처럼 User-Agent에 이름을 밝힌 에이전트를 차단할 수 있습니다. 클릭과 입력 패턴까지 확인하려면 [브라우저에도 척화비를 연결하세요](#브라우저에서-에이전트-감지하기).

아래 예시에서는 Express로 만든 예매 API에만 에이전트 차단 정책을 적용합니다. `shadow` 모드에서는 예매 요청을 막지 않고 어떤 요청이 차단 대상인지 기록합니다.

`createGuard()`로 요청을 검사할 가드를 만들고 예매 처리 함수 `reserve` 앞에 미들웨어를 붙이세요. 통계가 초기화되지 않도록 가드는 요청 처리 함수 밖에서 경로별로 한 번만 만듭니다.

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

`createGuard()`의 기본 모드는 `enforce`입니다. 별도 설정이 없으면 User-Agent에 `agents` 목록의 제품명이 있을 때만 차단합니다.

위 예시처럼 `shadow`를 쓰면 차단 대상도 `action: "observe"`로 처리합니다. `wouldBlock`으로 차단 여부를, `blockedBy`로 그 이유를 확인하세요. 검토를 마치면 `guard.setMode("enforce")`로 차단을 시작합니다. 문제가 생기면 `guard.setMode("shadow")`로 되돌리세요. 모드를 바꾸면 해당 가드의 다음 요청부터 적용됩니다.

### 여러 규칙에 동시에 걸리면 어떻게 되나요?

차단(`block`)이 가장 우선이고 그다음은 관찰(`observe`), 허용(`allow`) 순입니다. 특정 행동을 허용해도 다른 규칙의 차단 조건을 충족하면 차단합니다.

- `policies`로 행동 유형별 기본 동작을 정합니다. `blockOn`에 등록한 신호는 하나만 감지해도 차단합니다. `blockOn: []`는 이 목록만 비웁니다.
- `rules`에는 `observe` 또는 `block`을 지정합니다. `allOf`에 적은 신호는 모두 일치해야 하고 `anyOf`에 적은 신호는 하나만 일치해도 됩니다. 두 조건을 함께 쓰면 둘 다 충족해야 합니다. 위 예시에서는 WebDriver를 쓰는 브라우저가 자동으로 클릭하거나 키를 누르지 않고 여러 칸을 채우면 차단 대상이 됩니다.
- `matchedRules`에는 관찰 규칙을 포함해 요청과 일치한 규칙의 ID가 모두 들어갑니다.
- `policyId`, `policyVersion`, 규칙 `id`는 1~64자로 정하세요. 첫 글자는 영문자나 숫자여야 하며 그 뒤에는 `.`, `_`, `-`도 쓸 수 있습니다. 같은 정책 안에서 규칙 이름은 겹치지 않게 정하세요. 정책을 바꿀 때 버전을 올리면 이전 결과와 비교하기 좋습니다.

Fetch에서는 위 가드를 그대로 쓸 수 있습니다. `guard.response(request, key)`는 요청을 허용하면 `null`을, 차단하면 HTTP 403 또는 429 응답을 반환합니다. `key`는 요청 빈도를 집계할 때만 필요합니다.

```js
export function POST(request) {
  return guard.response(request) ?? reserve(request)
}
```

### 기본 설정에서 어떤 요청을 차단하나요?

| 신호 | 감지 기준 | 기본 동작 |
| --- | --- | --- |
| `agent` | User-Agent에서 차단 목록에 등록한 제품명을 확인함 | HTTP 403 |
| `tool` | User-Agent에 브라우저나 도구 이름이 있음 | 이름만 집계 |
| `automation` | 자동 클릭, 키 입력 없이 여러 칸 채우기, Browser Use 표시 중 두 종류 이상을 감지함 | 관찰 |
| `browser-use` | 페이지에서 Browser Use가 남긴 표시를 여러 개 확인함 | 관찰 |
| `automated-click` | 마우스 클릭에서 자동화 패턴이 나타남 | 관찰 |
| `repeated-center` | 30초 안에 서로 다른 두 요소의 정중앙을 마우스로 누름 | 관찰 |
| `keyless-fill` | 키 입력 없이 여러 입력란을 연달아 채움 | 관찰 |
| `headless` | User-Agent에 `HeadlessChrome`이 있음 | 관찰 |
| `webdriver` | 브라우저가 `x-stele-webdriver: 1`을 보냄 | 관찰 |
| `burst` | 같은 키로 정해진 시간 안에 한도보다 많은 요청을 보냄 | 빈도 집계를 켜면 관찰 |

기본 차단 목록에는 [OpenAI](https://developers.openai.com/api/docs/bots)의 `ChatGPT-User`, `GPTBot`, `OAI-SearchBot`, [Anthropic](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler)의 `Claude-User`, `ClaudeBot`, `Claude-SearchBot`, [Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers)의 `Perplexity-User`, `PerplexityBot`이 들어 있습니다.

검색용 크롤러도 이 목록에 있습니다. 검색 결과에 노출할 공연 소개 페이지는 열어 두고 예매 API에만 가드를 붙이면 됩니다.

## 브라우저에서 에이전트 감지하기

예매 폼에 `observeAutomation()`을 붙이고 **요청을 보내기 직전**에 `inspect()`를 호출하세요. User-Agent가 일반 Chrome과 같고 WebDriver가 꺼져 있어도 클릭과 입력 패턴에서 브라우저 자동화 징후를 찾습니다.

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

`observeAutomation()`에 인수를 넘기지 않으면 문서 전체를 관찰합니다. 클릭과 입력 신호는 15초 뒤에 사라집니다. 위 예시처럼 같은 내용으로 다시 제출할 때는 처음 보낸 헤더를 그대로 쓰세요.

제출에 성공하면 `monitor.reset()`으로 초기화하고 폼을 제거할 때는 `monitor.stop()`을 호출하세요. 새로 입력을 시작하거나 조작권을 넘길 때는 `pending`도 함께 비우세요. 중복 예매는 서버에서 막아야 합니다.

척화비는 입력값, 누른 키, 좌표를 저장하지 않습니다. 위 예시에서는 서비스가 `fetch`로 예매에 필요한 폼 데이터를 직접 보냅니다.

v1.0부터 `observeAutomation()`을 켜 두면 클릭이나 입력이 없어도 `inspect()`가 반환하는 헤더에 `x-stele-sdk: 1`이 들어갑니다. 숫자 `1`은 프로토콜 버전입니다. 인증 수단으로 쓸 수 없습니다. 이전 클라이언트가 보낸 신호도 처리하지만 버전 표시가 없으면 `missing`으로 집계합니다.

다른 출처로 요청을 보내면 브라우저가 먼저 `OPTIONS` 요청을 보낼 수 있습니다. 서버 패키지에서 내보낸 `requestHeaders`를 기존 CORS 허용 헤더 목록에 추가하세요.

이벤트 수집 없이 현재 환경만 확인하려면 `inspectBrowser()`를 쓰세요. [WebDriver](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/webdriver)와 Browser Use 표시를 확인합니다. 두 방식 모두 `{ webdriver, headless, browserUse, automatedClick, keylessFill, repeatedCenter, activity, headers }`를 반환합니다. `inspectBrowser()`의 `activity`는 항상 `unknown`입니다.

### Aside나 ego-lite에서 직접 입력해도 차단되나요?

기본 설정에서는 브라우저 이름만으로 차단하지 않습니다. 같은 탭에서 사람이 입력하다가 에이전트에게 작업을 맡길 수도 있습니다. 브라우저의 `monitor.inspect()`와 서버의 `guard.check(request)`는 매번 클릭과 입력 패턴을 보고 `activity`를 판정합니다.

| `activity` | 판단 근거 | 아래 예시의 동작 |
| --- | --- | --- |
| `unknown` | 처음 접속했거나 판단할 단서가 부족함 | 허용 |
| `manual-like` | 같은 칸에서 키를 누른 직후 글자를 입력하거나 IME 조합을 마침. 일반적인 마우스 클릭도 포함 | 허용 |
| `suspicious` | 자동 클릭, 키 입력 없이 여러 칸 채우기, 정중앙 반복 클릭 등 일부 징후만 감지함 | 관찰 |
| `likely-automated` | `automated-click`, `keyless-fill`, `browser-use` 중 두 종류 이상을 감지함 | `automation`으로 403 차단 |

기본 설정에서는 `automation`을 관찰만 합니다. 아래처럼 `blockOn`에 `automation`을 추가하면 자동화 가능성이 높은 요청도 차단합니다. `agents` 목록에 등록한 제품은 행동 판정과 관계없이 차단합니다.

```js
import { createGuard } from "antiforeign-stele"

const guard = createGuard({
  blockOn: ["agent", "automation"],
})
app.post("/api/reservations", guard.middleware(), reserve)
```

`manual-like`만으로 사람이 직접 입력했다고 단정할 수는 없습니다. 브라우저가 [신뢰하는 이벤트](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted)도 자동화 도구가 만들 수 있습니다. `manual-like`로 판정하면 브라우저는 `x-stele-direct-input: 1`을 보냅니다. 이 헤더로 자동화 신호나 서버 차단을 취소할 수 없습니다. 교차 출처 요청을 쓴다면 이 헤더도 CORS 설정에 포함하세요.

### 한글 입력이나 붙여넣기도 자동화로 감지하나요?

한글 입력기(IME)로 글자를 조합하는 동안의 입력은 `keyless-fill` 판정에서 제외합니다. 글자 조합을 마치면 직접 입력한 흔적으로 봅니다. 붙여넣기나 비밀번호 입력도 `keyless-fill`로 분류하지 않습니다.

`keyless-fill`은 키를 누르지 않고 3초 안에 서로 다른 텍스트 입력란 두 곳을 채울 때 감지합니다. 자동 완성이나 보조 입력 도구를 쓸 때도 이 신호가 나타날 수 있으니 처음에는 `shadow`로 확인하세요.

### 자동 클릭은 어떻게 감지하나요?

`automated-click`은 [마우스 버튼을 누를 때의 압력](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/pressure), 누른 시간, 클릭한 지점과 요소 중앙 사이의 거리를 함께 봅니다. 터치와 펜은 제외합니다.

30초 안에 서로 다른 두 요소의 정중앙을 클릭하면 `repeated-center` 신호가 켜집니다. 가로와 세로 모두 중앙에서 0.25 CSS 픽셀 이내여야 합니다. 같은 버튼을 두 번 눌러도 이 신호는 켜지지 않습니다. 사람도 정중앙을 누를 수 있어 기본 정책과 위 예시에서는 관찰만 합니다.

## 에이전트 차단 실험 기록

Browser Use, Aside, ego-lite로 테스트 폼 두 칸을 채우고 제출 버튼을 눌렀습니다. 서버가 실제로 요청을 차단하고 HTTP 403을 반환한 사례만 기록했습니다.

| 척화비 버전 | 자동화 도구 | 테스트 환경과 요청 경로 | 감지한 신호 | 서버 응답 |
| --- | --- | --- | --- | --- |
| v0.4.0 | Aside CLI | 로컬 `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |
| v0.4.0 | ego-lite CLI | 로컬 `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |
| v0.2.0 | Browser Use 1.0.12 (헤드리스 Chromium) | 로컬 `POST /check` | `browser-use`, `automated-click`, `webdriver`, `headless` | HTTP 403 |
| v0.2.0 | ego-lite 0.6.5.30 | 로컬 `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |
| v0.2.0 | Aside CLI 2.26.1213.1715 | 로컬 `POST /check` | `automated-click`, `keyless-fill` | HTTP 403 |

두 버전의 테스트 페이지는 차단 조건이 달랐습니다.

- v0.4.0에서는 `blockOn: ["agent", "automation"]`을 썼습니다. 두 CLI 모두 키 입력 없이 두 칸을 채운 뒤 제출 버튼을 클릭했습니다. 척화비는 두 신호를 함께 감지해 `likely-automated`로 판정하고 `automation` 규칙으로 차단했습니다. 당시 CLI 버전은 따로 기록하지 않았습니다.
- v0.2.0에서는 `blockOn: ["browser-use", "automated-click"]`을 썼습니다. 둘 중 하나만 감지해도 차단했습니다.

각 조합으로 한 번씩 제출한 결과입니다. 이 기록만으로 도구별 감지율이나 실제 사용자의 오탐률을 추정할 수는 없습니다.

### 피클(Pickle)도 차단할 수 있나요?

피클의 차단 여부는 아직 검증하지 않았습니다. Vercel에서 차단 기능을 끄고 관찰했을 때 척화비 v0.3.0이 `repeated-center`를 감지했습니다. 사람이 직접 눌러도 나타날 수 있는 신호입니다. [피클에서는 작업 도중 사용자가 브라우저 조작을 넘겨받을 수도 있습니다.](https://www.pickle.com/help/tasks/take-over-browser)

클릭과 입력 패턴만으로는 어떤 제품을 쓰는지 알 수 없습니다. 페이지를 읽기만 하거나 브라우저가 신호를 보내지 않으면 자동화를 놓칠 수 있습니다. [User-Agent도 바꿀 수 있으므로](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Browser_detection_using_the_user_agent) 접근 권한은 서버에서 별도로 확인하세요.

User-Agent에 `Pickle`, `PickleAI`, `Browser-Use`, `BrowserUse`, `ego-lite`, `ego-browser`, `EgoLite`, `Aside`가 제품명으로 표시되면 그 이름을 `tool`에 기록합니다. 일반 Chrome으로 표시되면 `tool`은 `null`입니다. 대소문자를 무시하고 제품명 전체를 비교하므로 `Pickleball`은 `Pickle`에 걸리지 않습니다.

v0.4.0부터 도구 이름은 `tool`과 `byTool`에 기록합니다. `agent`와 `byAgent`에는 `agents` 목록과 일치한 이름만 남습니다. `tool` 신호만 있으면 기본 동작은 `allow`입니다. `agents`를 지정하면 기본 목록을 대체합니다. 이 목록에 브라우저 이름을 넣거나 `blockOn`에 `tool`을 넣으면 사람이 직접 쓸 때도 차단할 수 있습니다.

### 내 환경에서 차단 여부 확인하기

저장소에서 `npm run probe`를 실행하고 터미널에 나온 로컬 주소를 여세요. 이미 패키지를 설치했다면 `node node_modules/antiforeign-stele/examples/probe.mjs`로 실행해도 됩니다. 테스트 페이지는 입력값을 전송하지 않습니다.

같은 주소의 `/metrics`에서 누적 지표를 볼 수 있습니다. `npm run probe -- --shadow`로 실행하면 요청을 막지 않고 차단 여부를 미리 확인할 수 있습니다.

실험 기록을 추가할 때는 서버가 실제로 차단 응답을 보냈는지 먼저 확인하세요. 표에는 척화비와 도구의 버전, 실행 환경, 요청 경로, 감지한 신호와 HTTP 상태 코드를 적고 표 아래에 해당 버전의 차단 조건을 남겨 주세요.

직접 입력과 자동화를 같은 조건에서 비교하는 방법은 [실험 가이드](https://github.com/handlecusion/antiforeign-stele/blob/main/lab/README.md)에 정리했습니다.

## 반복 요청 제한하기

아래 설정은 시간을 10초씩 나눠 같은 키로 들어오는 예매 요청을 셉니다. 각 구간에서 **31번째 요청부터** 관찰합니다. `activityKey`는 인증을 마친 뒤 서비스에서 발급하는 임시 집계 키입니다. 세션 토큰이나 원본 IP를 넣지 마세요.

```js
import { createGuard } from "antiforeign-stele"

const guard = createGuard({
  blockOn: [],
  burst: { limit: 30, windowMs: 10_000, maxKeys: 1024 },
})

app.post("/api/reservations", guard.middleware(req => req.user?.activityKey), reserve)
```

- 모든 키가 같은 고정 시간 구간을 씁니다. 구간이 바뀌면 다음 요청을 받거나 통계를 조회할 때 이전 키를 비웁니다. 별도 타이머는 없습니다.
- 키 길이는 1~128자이며 한 구간에 기본 1,024개까지 보관합니다. 키가 없거나 길이가 맞지 않거나 한도에 도달한 뒤 새 키가 들어오면 해당 요청의 빈도 집계만 건너뛰고 `burst.skipped`를 올립니다.

`burst.skippedBy`를 보면 키가 없었는지(`missing`), 형식이 잘못됐는지(`invalid`), 한도에 도달했는지(`capacity`) 알 수 있습니다.

빈도 제한을 넘은 요청을 차단하려면 `blockOn`에 `burst`를 넣으세요. 이 신호만으로 차단하면 HTTP 429를 반환하고 다음 구간까지 남은 시간을 초 단위로 `Retry-After`에 담습니다. 다른 차단 사유가 있거나 `rules`에 등록한 규칙으로 차단하면 HTTP 403을 반환합니다. 차단 응답에는 `Cache-Control: no-store`가 붙습니다.

가드마다 메모리에 통계를 따로 보관하므로 서버를 재시작하면 집계가 초기화됩니다. 집계 키는 해당 구간 동안 메모리에 그대로 보관하며 통계에는 노출하지 않습니다. 서버가 여러 대일 때는 인스턴스마다 한도가 적용됩니다. 서비스 전체의 한도를 보장하려면 공용 저장소나 게이트웨이에서 별도로 제한하세요.

## 차단율과 오탐률 확인하기

`guard.stats()`는 누적 통계의 복사본을 반환합니다. 비율은 0~1이며 분모가 0이면 `null`입니다. 같은 요청은 `check`, `response`, 미들웨어 중 하나로 한 번만 판정하세요.

| 지표 | 해석 |
| --- | --- |
| `requests`, `allowed`, `observed`, `blocked` | 전체 요청 수와 허용, 관찰, 차단 건수입니다. 관찰한 요청은 허용합니다. `rateLimited`는 HTTP 429를 반환한 건수입니다. |
| `byMode.shadow`, `byMode.enforce` | `wouldBlockRate`는 차단 조건에 걸린 비율, `blockRate`는 실제로 차단한 비율입니다. |
| `signals`, `byRule`, `byActivity`, `byAgent`, `byTool` | 한 요청이 신호나 규칙 여러 개에 잡힐 수 있습니다. |
| `bySdk`, `sdkMissingRate` | `current`, `missing`, `unsupported` 건수와 전체 요청 중 SDK 버전 표시가 빠진 비율입니다. 브라우저용 경로에서 배포 전후를 비교하세요. |
| `byMode[mode].falsePositiveRate`, `automationBlockRate` | 각각 사람이 보낸 요청과 자동화 도구가 보낸 요청 중 차단 조건에 걸린 비율입니다. 별도로 확인한 요청만 셉니다. |
| `byMode[mode].conversionRate` | 성공 여부를 보고한 요청 중 성공한 비율입니다. |
| `durationMs`, `callbackErrors` | 판정 시간의 합과 누적 히스토그램, 콜백 오류 횟수입니다. 콜백 실행 시간과 네트워크 지연은 판정 시간에서 제외합니다. |

오탐률과 전환율을 계산하려면 서비스에서 확인한 결과를 `guard.recordOutcome()`에 전달하세요. 아래 Fetch 예시에서 `reserve`는 예매 성공 여부와 HTTP 응답을 반환합니다. `verifiedActor`에는 별도로 확인한 값(`human` 또는 `automation`)을 넣고 누가 보낸 요청인지 모르면 `undefined`로 둡니다.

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

판정을 내린 가드에 원본 판정 객체를 한 번만 전달하세요. `manual-like`를 사람으로 간주하거나 클라이언트가 보낸 분류를 정답으로 쓰면 오탐률을 신뢰할 수 없습니다. 위 예시에서는 예매 처리 함수가 실행된 요청만 전환율 계산에 포함합니다. 차단을 포함한 전체 예매 시도의 전환율은 서비스에서 별도로 추적하세요.

`createGuard({ onDecision })`로 판정할 때마다 읽기 전용 결과를 받을 수 있습니다. 원본 헤더, URL, IP, 집계 키는 전달하지 않습니다. 콜백의 예외와 Promise 거부는 `callbackErrors`에 집계합니다. 가드는 Promise를 기다리거나 재시도하지 않습니다. 동기 처리는 짧게 유지하고 외부 전송이 필요하면 서비스에서 대기열 크기를 제한하세요.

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

최근 5분간 정책별 예상 차단율은 각 인스턴스의 건수를 합쳐 계산합니다. 요청이 없는 구간은 제외합니다.

```promql
sum by (job, policy, version, mode) (rate(stele_would_block_total[5m]))
/
(sum by (job, policy, version, mode) (rate(stele_requests_total[5m])) > 0)
```

실제 차단율을 보려면 분자에 `stele_blocked_total`을 쓰세요. `shadow` 모드에서는 오탐률을 계산할 때 실제 사용자 요청을 몇 건이나 확인했는지도 살펴보세요. 차단을 시작한 뒤에는 전환율과 실제 차단율을 비교하세요.

`stele_callback_errors_total`과 `stele_burst_skipped_total`이 늘거나 SDK 누락률이 급증하는지 확인하세요. 판정에 걸린 시간은 `stele_decision_duration_seconds`로 볼 수 있습니다.

[알림 규칙 예시](https://github.com/handlecusion/antiforeign-stele/blob/main/examples/stele.rules.yml)를 Prometheus의 `rule_files`에 추가하면 다음 두 조건 중 하나가 5분 동안 이어질 때 경고합니다.

- 최근 30분간 사람이 보낸 것으로 확인한 요청이 200건 이상이고 그중 차단 조건에 걸린 비율이 1%를 넘었습니다.
- 최근 10분간 `reservations` 요청이 100건 이상이고 SDK 누락률이 20%를 넘었습니다.

키 한도 초과와 콜백 오류는 최근 5분간 한 번이라도 발생하면 알립니다. 표본 수와 평소 트래픽에 맞춰 정책 이름, 집계 범위, 기준값을 조정하세요. 알림 수신처는 Alertmanager에서 설정합니다.

## 오류 신고와 기여

정상적인 요청이 차단됐거나 자동화 신호를 놓쳤다면 [이슈 양식](https://github.com/handlecusion/antiforeign-stele/issues/new/choose)을 이용하세요. 새 도구 지원을 제안하거나 감지 규칙을 수정할 때는 [기여 가이드](https://github.com/handlecusion/antiforeign-stele/blob/main/CONTRIBUTING.md)를 참고하세요.

취약점이나 차단을 우회하는 구체적인 방법은 [보안 제보 안내](https://github.com/handlecusion/antiforeign-stele/security/policy)에 따라 비공개로 알려 주세요.

## 검증과 라이선스

`npm test`는 빌드와 동작을 검증합니다. `npm run test:pack`은 패키지 구성과 외부 프로젝트의 오프라인 설치, 타입, 동작을 검사합니다. `npm run release:check`는 전체 검사 후 같은 파일로 `npm publish --dry-run`을 실행하고 검증된 압축 파일을 저장합니다. 레지스트리에 업로드하지 않습니다.

[변경 이력](https://github.com/handlecusion/antiforeign-stele/blob/main/CHANGELOG.md) · [MIT 라이선스](https://github.com/handlecusion/antiforeign-stele/blob/main/LICENSE) · 삽화는 GPT Image로 만들었습니다.
