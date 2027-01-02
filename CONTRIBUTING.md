# Contributing Guide

이 문서는 `daiso-mcp` 저장소에 기여할 때 필요한 개발 환경, 작업 흐름, 품질 기준을 정리합니다.

## 사전 준비

- Node.js: `24.x` (`.nvmrc` 참고)
- npm: `11.x` (Node.js 24에 포함된 버전 사용 권장)
- Python 3: `npm test`, `npm run test:coverage`, `npm run cli:smoke`, `npm run mcp:smoke`는 `scripts/ops/resource-guard.py`로 검사 중복과 자원 고갈을 막습니다. 이 가드는 macOS와 Linux를 기준으로 작성돼 있어 Python이 없거나 Windows인 환경에서는 `npm run test:unguarded`로 Vitest를 직접 실행하세요.

```bash
nvm use
npm ci
cp .env.example .env
```

빌드와 타입 검사는 `@typescript/native`라는 이름으로 설치한 [TypeScript 7](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)의 `tsc`를 사용합니다. [typescript-eslint가 지원하는 범위](https://typescript-eslint.io/users/dependency-versions/)에 맞추기 위해 `typescript`에는 6.x 호환 패키지를 설치합니다. `npm ci`로 두 버전을 함께 설치하세요.

로컬 CLI와 MCP는 Zyte 키 없이 시작할 수 있습니다. `daiso setup`으로 키를 설정하면 일부 조회에 비용이 발생할 수 있습니다. [로컬 실행 안내](README.md)와 [기존 서버의 비용 정책](docs/zyte-free-access.md)을 확인하세요.

## 개발 명령어

```bash
# 로컬 실행
npm run dev

# 포맷/린트/타입/테스트
npm run format:check
npm run lint
npm run typecheck
npm test

# 전체 검증
npm run check
```

### 검사 도구의 역할

- Prettier(`format:check`): 문서와 설정 파일의 형식을 검사합니다. `src` 코드는 대상이 아닙니다.
- ESLint(`lint`): `src`, `tests`, `scripts`의 TypeScript 규칙을 검사합니다.
- Biome(`lint:biome`): ESLint가 다루지 않는 규칙을 보완하는 추가 린트입니다.
- `tsc`(`typecheck`): 타입만 검사하며 파일을 생성하지 않습니다.

## 브랜치 및 PR 규칙

- 기능/수정 단위로 브랜치를 분리하세요.
- PR 본문은 `.github/PULL_REQUEST_TEMPLATE.md`를 따라 작성하세요.
- 병합 전 CI(Format/Lint/Typecheck/Test/Build)가 모두 통과해야 합니다.

## 커밋 메시지 규칙

접두사는 영어, 메시지는 한국어를 사용합니다.

- `feat:` 새로운 기능
- `fix:` 버그 수정
- `docs:` 문서 수정
- `refactor:` 리팩토링
- `test:` 테스트
- `chore:` 기타 설정/의존성 작업
- `ci:` CI/CD 변경

예시:

```text
feat: 올리브영 재고 조회 필터 옵션 추가
fix: 매장 검색 파라미터 검증 오류 수정
ci: PR 검증 워크플로우 추가
```

## 코드 작성 기준

- TypeScript `strict` 모드를 유지합니다.
- 비동기/외부 API 호출에는 에러 처리를 포함합니다.
- 주석은 한국어로 작성합니다.
- 모든 `src/**/*.ts` 파일은 450줄 이하로 유지합니다.
- 450줄 제한은 CI에서 자동으로 강제되며 `npm run check:source-lines`로 로컬 확인합니다.
- 길이가 커지는 파일은 기능 단위 모듈 분리를 우선 검토하세요.

## 테스트 원칙

- 새 기능에는 테스트를 함께 추가하세요.
- 정상 케이스와 에러/엣지 케이스를 함께 검증하세요.
- 외부 API 의존 로직은 가능한 한 mock 기반으로 테스트하세요.

## 보안 주의사항

- API 키, 토큰, 비밀번호, 개인정보를 커밋하지 마세요.
- `.env`, `.env.*`, `.dev.vars`는 커밋 금지입니다.
- 보안 이슈는 공개 이슈가 아니라 [SECURITY.md](./SECURITY.md) 절차를 따라 제보하세요.
