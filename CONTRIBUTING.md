# 척화비에 기여하기

정상 요청이 차단됐다면 **오탐**, 자동화 징후를 놓쳤다면 **미탐**, 새 브라우저나 도구를 다루고 싶다면 **새 도구 지원** 양식을 [이슈 목록](https://github.com/handlecusion/antiforeign-stele/issues/new/choose)에서 선택하세요. 미리 이슈를 만들지 않고 PR을 보내도 됩니다.

취약점과 구체적인 우회 방법은 [보안 제보 안내](./SECURITY.md)를 따라 주세요.

## 로컬에서 확인하기

Node.js 20 이상과 npm을 사용합니다. 저장소 루트에서 다음 명령을 실행하세요.

```sh
npm ci --ignore-scripts
npm test
npm run test:pack
```

`npm test`는 TypeScript를 빌드하고 테스트를 실행합니다. `npm run test:pack`은 배포 파일을 별도 프로젝트에 설치해 모듈과 타입 선언, 동작을 다시 검사합니다. Prometheus 알림 규칙을 바꿨다면 `promtool`이 있는 환경에서 `npm run test:alerts`도 실행하세요.

## 감지 규칙을 제안할 때

같은 브라우저에서 사람이 직접 조작할 수도 있고 자동화 도구가 작업할 수도 있습니다. 어떤 동작을 근거로 판정했는지 설명하고, 같은 신호가 정상적인 사용 중에도 나타나는지 확인해 주세요.

1. [실험 가이드](./lab/README.md)에 따라 같은 폼과 정책으로 직접 입력과 자동화를 각각 확인합니다. 사용한 버전, 조작 방법, 신호와 판정을 기록합니다.
2. 브라우저에서 수집할 신호는 [browser.ts](./src/browser.ts), 행동 분류는 [signals.ts](./src/signals.ts), 서버 판정은 [server.ts](./src/server.ts)와 [policy.ts](./src/policy.ts)에서 확인합니다. 입력값이나 누른 키 자체를 수집하지 마세요.
3. 자동화 사례와 오탐이 우려되는 사례를 함께 테스트합니다. 한글 조합 입력, 붙여넣기, 키보드 탐색, 자동 완성 등 관련된 동작을 골라 보세요. [브라우저 테스트](./test/automation.test.mjs)와 [정책 테스트](./test/policy.test.mjs)에 예시가 있습니다.
4. `shadow`와 `enforce`에서 판정이 어떻게 달라지는지 확인합니다. `wouldBlock`이 참이어도 실제 차단 응답이 없으면 README의 차단 실험 표에 넣지 않습니다.

## PR을 보내기 전

- 변경 이유와 검증 결과를 적고 확인하지 못한 환경은 구분해 주세요. 기본 차단 정책이나 헤더가 바뀐다면 기존 사용자에게 미칠 영향도 적습니다.
- 사용법이 바뀌면 [한국어 README](./README.md)와 [영문 README](./README.en.md)를 함께 고쳐 주세요.
- 실제 요청이나 실험 기록 대신 가상의 예시를 사용하세요. `.stele-lab/`, 인증 파일, 로컬 로그, 빌드 결과는 커밋에서 제외합니다.

## English

Contributions in Korean or English are welcome. Run the commands above and describe the expected and observed behavior. For detection changes, cover both automated and direct input, identify the policy mode and document false positive risks. Use synthetic data and follow the [security policy](./SECURITY.md) for sensitive reports.
