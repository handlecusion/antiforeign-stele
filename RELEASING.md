# 척화비 npm 출시 절차

## GitHub 저장소 공개 시 확인할 사항

저장소 공개와 npm 배포는 별도 작업입니다. 비공개 상태에서 문서나 보호 규칙을 바꿔도 npm에 배포되지 않습니다.

- 공개 전에는 최신 커밋과 이전 이력, Actions 실행 로그와 아티팩트에 실험 링크나 인증 정보가 없는지 확인합니다. [저장소 공개 범위 변경 안내](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility)를 참고하세요.
- 공개한 직후 [비공개 취약점 제보](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository)를 활성화합니다. 보안 권고 페이지에서 **Report a vulnerability** 버튼과 [보안 제보 안내](./SECURITY.md)의 링크를 확인합니다.
- `main`의 강제 푸시와 삭제, `v*` 태그의 변경과 삭제를 막는 규칙이 계속 적용되는지 확인합니다. 외부 기여자의 워크플로 실행 승인 설정과 Dependabot 알림도 점검합니다.

## 배포 전 확인

1. `package.json`과 `package-lock.json`의 버전과 MIT 표기, `LICENSE`의 저작권자, `CHANGELOG.md`와 한·영 README를 확인합니다.
2. 소스, 예제, 테스트, 배포 스크립트와 워크플로가 출시할 Git 커밋에 들어 있는지 확인합니다. 개인 실험 기록과 인증 정보가 있는 `.stele-lab/`, 빌드 결과와 압축 파일은 커밋하지 않습니다.
3. 깨끗한 체크아웃에서 아래 명령을 실행합니다. Node.js 24 이상과 npm 11.15.0 이상을 권장합니다.

```sh
npm ci --ignore-scripts
npm run release:check
npm audit
version=$(node -p "require('./package.json').version")
archive="./antiforeign-stele-$version.tgz"
tar -tzf "$archive"
```

`release:check`는 빌드, 테스트, 배포 파일 목록과 SHA-512 무결성 검사, 별도 프로젝트의 오프라인 설치, TypeScript 타입 검사와 설치 후 테스트를 수행합니다. 그 압축 파일로 [npm publish의 드라이런](https://docs.npmjs.com/cli/v11/commands/npm-publish/)을 실행하고 마지막에 파일명과 무결성 값을 표시합니다. 실패한 실행에서 이전 파일이 남아 있을 수 있으므로 성공 메시지와 해시를 확인합니다.

[Prometheus의 promtool](https://prometheus.io/docs/prometheus/latest/configuration/unit_testing_rules/)이 설치된 환경에서는 `npm run test:alerts`로 예제 규칙과 경고 발생·해제 조건을 검증합니다. `npm run probe -- --shadow`가 출력한 로컬 주소의 `/metrics`를 `promtool check metrics`로 검사할 수 있습니다. 알림 기준은 예시이며 자동 적용되지 않습니다.

## npm 첫 공개

처음 공개할 때는 npm 계정에서 2단계 인증을 설정하고, 공개할 계정 및 패키지 이름과 배포 권한을 확인합니다. 조회 시 404가 나와도 이름 사용이 보장되지는 않습니다. [npm의 단계별 배포](https://docs.npmjs.com/staged-publishing/)에는 Node.js 22.14.0 이상과 npm 11.15.0 이상이 필요합니다.

```sh
npm whoami --registry=https://registry.npmjs.org/
npm view antiforeign-stele version --registry=https://registry.npmjs.org/
```

**다음 단계는 외부 공개 작업입니다.** 새 패키지의 경우 검토용 업로드만 해도 npm에 `0.0.0-stage`라는 공개 버전이 생성됩니다. 실제 버전의 내용은 승인 전까지 공개되지 않습니다. 공개를 결정한 뒤에만 검증한 파일을 그대로 사용합니다.

```sh
npm stage publish "$archive" --access public --ignore-scripts --registry=https://registry.npmjs.org/
npm stage list antiforeign-stele
```

npm 웹사이트의 Staged Packages에서 이름, 버전, 공개 범위, 태그와 파일을 검토합니다. 필요하면 `npm stage download <stage-id>`로 내려받아 검증한 압축 파일과 대조합니다. 문제가 있으면 거절하고, 이상이 없으면 유지관리자가 2단계 인증으로 승인합니다.

## 후속 버전과 GitHub Actions

- 기본 브랜치에 `.github/workflows/release.yml`이 있어야 합니다. GitHub 저장소에 `npm` 환경을 만들고 승인 권한과 허용하는 버전 태그 범위를 설정합니다.
- npm 패키지 설정의 [Trusted publishing](https://docs.npmjs.com/trusted-publishers/)에 GitHub Actions, 소유자 `handlecusion`, 저장소 `antiforeign-stele`, 워크플로 `release.yml`, 환경 `npm`을 등록합니다. 검토용 업로드 권한만 허용합니다. 워크플로는 OIDC를 사용하며 장기 npm 토큰이 필요하지 않습니다.
- 배포할 커밋에 `v`와 패키지 버전을 결합한 태그를 붙입니다. PR과 기본 브랜치, 버전 태그에 대한 CI는 Node.js 20·22·24·26에서 테스트합니다. Node 20은 호환성 확인용입니다.
- CI 통과 후 해당 태그를 지정해 **Stage verified npm release**를 수동 실행합니다. 예를 들어 패키지 버전이 `1.1.0`이면 `gh workflow run release.yml --ref v1.1.0`을 사용합니다. 워크플로는 저장소와 태그, 패키지 이름 및 버전을 확인하고 같은 작업에서 검증한 파일을 npm에 검토용으로 올립니다. 최종 승인은 유지관리자가 npm에서 진행합니다.

## 공개 후 확인

```sh
npm view "antiforeign-stele@$version" version license dist.integrity --registry=https://registry.npmjs.org/
npm view antiforeign-stele dist-tags --registry=https://registry.npmjs.org/
```

`dist.integrity`와 검증 로그의 SHA-512 값, MIT 표기, `latest` 태그를 확인합니다. 새 프로젝트에서 공개 버전을 설치해 서버, 브라우저, 지표 모듈을 가져올 수 있는지 확인합니다. 첫 배포 검증을 마치면 한·영 README에 `npm install antiforeign-stele`과 공식 패키지 링크를 반영합니다. 운영 적용은 `shadow`에서 시작하고 문제가 생기면 각 인스턴스를 다시 `shadow`로 전환합니다.
