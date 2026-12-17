# 보안 제보

척화비의 취약점이나 차단을 우회하는 구체적인 방법을 발견했다면 이슈, 토론, 공개 PR에 재현 절차를 올리지 마세요.

## 비공개로 알리는 방법

1. [저장소의 보안 권고 페이지](https://github.com/handlecusion/antiforeign-stele/security/advisories)에서 **Report a vulnerability**를 선택하세요. 버튼이 보이면 [제보 양식](https://github.com/handlecusion/antiforeign-stele/security/advisories/new)을 바로 열어도 됩니다.
2. 버튼이 보이지 않으면 이미 알고 있는 비공개 연락 경로로 유지관리자에게 알려 주세요. 연락 경로가 없다면 이슈에 비공개 연락 방법만 문의하고 기술적인 내용은 보류해 주세요.
3. 제보에는 영향을 받는 척화비 버전이나 커밋, 실행 환경, 예상한 동작과 실제 동작, 영향 범위를 적어 주세요. 재현 예시는 본인이 관리하는 테스트 환경에서 가상 데이터로 만드세요.

토큰, 쿠키, 원본 요청 헤더, IP 주소, 실험 링크, 확인 코드, 실제 입력값은 보내지 마세요. 실험 원본 로그와 화면 녹화에도 이런 정보가 남을 수 있습니다.

## 오탐과 미탐은 어떻게 구분하나요?

일반 사용자가 차단된 사례나 자동화 신호를 놓친 사례는 [이슈 양식](https://github.com/handlecusion/antiforeign-stele/issues/new/choose)으로 알려 주세요. 제보에 구체적인 우회 절차나 비공개 서비스 정보가 필요하면 위의 비공개 경로를 이용하세요.

브라우저가 보내는 신호와 User-Agent만으로 사용자의 신원을 확인할 수 없습니다. 서비스의 인증과 권한 검사는 서버에서 별도로 처리하세요.

## Reporting in English

Use **Report a vulnerability** under [Security advisories](https://github.com/handlecusion/antiforeign-stele/security/advisories) for vulnerabilities or specific bypass techniques. If unavailable, ask for a private contact channel without posting technical details. Include the affected version, environment, impact and a minimal example using synthetic data. Omit credentials, raw requests, private links and personal data.
