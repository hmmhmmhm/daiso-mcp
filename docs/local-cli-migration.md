# 로컬 CLI와 MCP 사용 안내

DAISO는 사용자 컴퓨터에서 실행하는 CLI와 선택형 stdio MCP를 제공합니다. 조회는 각 서비스의 원본에 직접 접근하며, 원격 DAISO 서버로 자동 전환하지 않습니다.

## 시작하기

Node.js 22 이상이 필요합니다. 저장소에서 실행하려면 다음 명령을 사용하세요.

```sh
npm ci
npm run build
node dist/bin.js health
node dist/bin.js products 수납박스 --json
node dist/bin.js stores 강남역 --limit 5 --json
node dist/bin.js inventory 1034604 --keyword 강남역 --json
```

npm으로 설치했다면 `daiso setup`에서 Zyte 키 사용 여부를 선택할 수 있습니다. 키를 입력할 때 화면에 표시되지 않으며, 상품 검색 연결이 확인된 키만 사용자 전용 파일에 저장합니다. 이미 키를 저장했다면 같은 명령으로 연결을 확인하거나 키를 바꿀 수 있습니다. Zyte 없이도 직접 조회로 시작할 수 있습니다. 연결 확인과 Zyte를 통한 상품 검색에는 비용이 발생할 수 있습니다.

키 파일 저장과 자동 읽기는 macOS와 Linux의 POSIX 환경에서 지원합니다. 지원하지 않는 환경에서는 `ZYTE_API_KEY` 환경 변수를 설정해 사용하세요.

`health`는 로컬 프로그램의 준비 상태이며 원본 서비스 상태를 확인하지 않습니다. 재고 조회의 상품 ID는 검색 결과에서 선택하세요. `--json`으로 전체 응답을 볼 수 있습니다.

## 로컬 MCP 연결

`daiso mcp --stdio`는 표준 입출력으로 MCP 클라이언트와 통신합니다. 클라이언트 설정에 설치된 Node와 DAISO 실행 파일의 절대 경로를 지정하세요.

```json
{
  "mcpServers": {
    "daiso-local": {
      "command": "node",
      "args": ["/절대/경로/daiso-mcp/dist/bin.js", "mcp", "--stdio"]
    }
  }
}
```

Codex와 Claude Code에서 `daiso codex`, `daiso claude`는 `daiso-local` 등록 명령을 출력합니다. `--exec`를 붙이면 설정을 변경합니다. 같은 이름의 설정이 이미 있으면 기존 설정을 보존하고 다른 이름으로 등록하세요. 에이전트는 [로컬 CLI 스킬](../skills/daiso-cli/SKILL.md)과 [명령 맵](../skills/daiso-cli/references/cli-command-map.md)을 사용할 수 있습니다.

## 인증과 사용자별 설정

로컬 다이소 상품 검색에 `daiso setup`으로 저장한 키 또는 `ZYTE_API_KEY` 환경 변수를 사용합니다. 환경 변수가 저장된 키보다 우선합니다. POSIX 환경에서 CLI와 같은 사용자 계정의 MCP 서버는 저장된 키를 자동으로 읽습니다. 상품 검색과 상품 ID로 가격을 찾는 요청에 유료 Zyte 호출이 발생할 수 있습니다. 매장·재고와 다른 서비스는 이 설정을 사용하지 않습니다. Zyte 오류는 실패로 반환하며 직접 조회로 자동 전환하지 않습니다. 키를 설정하지 않으면 기존 직접 조회를 사용합니다.

GS25 재고는 인증이 필요합니다. `GS25_API_KEY`를 사용하거나, `GS25_LOCAL_ACCESS_TOKEN`과 `GS25_LOCAL_DEVICE_ID`를 함께 지정할 수 있습니다. 또는 `GS25_LOCAL_SESSION_FILE`에 비공개 세션 JSON의 절대 경로를 지정하세요. 파일은 현재 사용자가 소유한 비공개 일반 파일이어야 하며 POSIX 환경에서 지원합니다. 심볼릭 링크는 허용하지 않습니다. 환경변수와 파일 방식은 동시에 지정하지 않습니다.

로컬 세션은 읽기만 하며 자동으로 저장하거나 갱신하지 않습니다. 토큰이 만료됐거나 만료까지 1분 이하이면 `GS25_LOCAL_SESSION_EXPIRED`를 반환합니다. 기존 운영 중계 세션은 자동으로 사용하지 않습니다. 새 세션이 필요한 경우 [GS25 로그인 안내](gs25-auth-login-guide.md)를 참고하세요. 인증값을 명령 인자나 저장소에 넣지 마세요.

상품 코드를 알고 있다면 `daiso gs25-inventory --itemCode 코드 --lat 위도 --lng 경도 --json`으로 검색 단계를 건너뛸 수 있습니다.

네이버 장소 검색에는 `NAVER_CLIENT_ID`와 `NAVER_CLIENT_SECRET`, 오피넷에는 `OPINET_API_KEY`가 필요합니다. 위치 변환에는 `KAKAO_REST_API_KEY` 또는 네이버 키가 사용될 수 있습니다. 키는 해당 서비스에 전달되므로 안전한 환경변수로 설정하세요.

## 지원 범위와 결과 해석

- 다이소의 상품·매장·재고·진열 위치를 조회할 수 있습니다. 상품 ID 조회는 검색 결과에서 정확히 일치하는 상품만 반환합니다.
- GS25 재고에는 별도 인증이 필요합니다. CU·세븐일레븐 재고와 올리브영 직접 조회는 원본의 접근 조건에 따라 실패할 수 있습니다. 실패나 미확인 수량은 품절이 아닙니다.
- 일본 다이소의 매장별 재고는 지원하지 않습니다. 롯데마트는 지원이 종료됐습니다. 기존 원격 서버의 개발자 요청 제출 기능은 로컬 MCP에 없습니다.
- 상품명 재고 조회에서 상품 후보가 없으면 조회하지 않은 `onlineStock`과 `storeInventory`는 null입니다. 지정한 위치를 확인하지 못하고 좌표도 없으면 다른 지역으로 대신 조회하지 않습니다.
- 상품 검색 전체 건수가 확인되지 않으면 MCP의 `totalCount`는 null입니다. CLI JSON에서는 `meta.total`을 생략하고 `data.totalCount`를 null로 제공합니다.
- GS25의 일부 매장 수량이 미확인이면 알려진 수량만 합산합니다. `unknownStockStoreCount`를 함께 확인하세요. 수량이 null인 매장의 `isSoldOut=false`는 재고가 있다는 뜻이 아닙니다.
- 다이소 진열 위치와 상품·매장 목록은 원본 응답이 불완전하면 빈 결과로 단정하지 않고 오류를 반환합니다.

로컬 조회는 기존 원격 서버의 공유 캐시와 호출 제한을 사용하지 않습니다. 로컬 MCP는 한 프로세스 안에서 동일한 진행 중 요청을 공유하지만, 프로세스 간 공유 쿼터나 공통 호출 제한은 없습니다. 필요한 만큼만 조회하세요.

## 추가 명령

오피넷은 `daiso opinet-average`, `daiso opinet-lowest`, `daiso opinet-around 강남역`, `daiso opinet-station 주유소ID`를 제공합니다. 주변 검색은 위치명, `--lat`/`--lng` 또는 `--x`/`--y`를 지정합니다.

디트릭스는 `daiso dtryx-cinemas [극장명]`으로 코드를 찾고 `daiso dtryx-movies --cinemaCode 코드`로 영화를 조회합니다. `daiso dtryx-seats --cinemaCode 코드`는 한 극장의 좌석을 조회합니다. 범용 `get`과 MCP에는 이 CLI 명령의 단일 극장 제한이 적용되지 않으므로 입력 범위를 직접 지정하세요.
