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

### 처음 한 번 조회해 보기

이 저장소를 빌드했다면 아래의 `daiso`를 `node dist/bin.js`로 바꿔 실행하세요. 설치된 버전에서는 `daiso help`에 표시되는 명령과 메뉴를 확인하세요.

| 하려는 일 | 입력 | 확인할 내용 |
| --- | --- | --- |
| 키 없이 시작 | `daiso stores 강남역 --limit 3` | 매장명과 주소를 확인합니다. |
| 상품명으로 재고 찾기 | `daiso inventory --name 수납박스 --keyword 강남역` | 수량이 0인 경우와 미확인을 구분합니다. Zyte를 설정했다면 상품 검색에 비용이 들 수 있습니다. |
| 설정만 확인 | `daiso setup status` | 키를 표시하지 않고 설정 여부만 확인합니다. 원본 서비스에 연결하지 않습니다. |
| 서비스별 명령 찾기 | `daiso help 편의점` 또는 `daiso help 영화` | `daiso help cu`처럼 서비스 하나만 고를 수도 있습니다. |
| 옵션과 예시 확인 | `daiso inventory -h` | 도움말을 표시합니다. 조회, 연결 검사, MCP 등록은 실행하지 않습니다. |

터미널에서 `daiso`를 실행하면 번호를 고르거나 `수납박스 강남역`을 바로 입력할 수 있습니다. 상품명 하나만 쓰면 매장명이나 지역을 추가로 묻습니다. `강남역`처럼 역이나 지점 이름만 쓰면 상품명을 묻습니다. 입력을 보충할 때는 Enter 또는 0으로 취소할 수 있습니다. 처음 화면에서 `?`를 입력하면 도움말, `0`을 입력하면 종료입니다.

- **5번**에서 인증 설정과 연결을 확인합니다. 키는 안내에 따라 숨김 입력창에만 입력하세요. 설정 확인에는 `status`를 사용할 수 있습니다.
- **6번**에서 CU, GS25, 이마트24, 세븐일레븐, 올리브영의 상품과 문의할 지점을 따로 찾습니다. CU는 상품 분류를 고릅니다. 올리브영은 Safari 사용을 선택한 Mac의 당일 특가와 서울시 매장 후보로 범위가 제한됩니다. 문의용 조회에서는 매장의 취급 여부와 수량을 확인할 수 없으며 전화를 걸지 않습니다.

### Zyte 사용 선택

npm으로 설치했다면 `daiso setup`에서 Zyte 키 사용 여부를 선택할 수 있습니다. 키를 입력할 때 화면에 표시되지 않으며, 상품 검색 연결이 확인된 키만 사용자 전용 파일에 저장합니다. 이미 키를 저장했다면 같은 명령으로 연결을 확인하거나 키를 바꿀 수 있습니다. Zyte 없이도 직접 조회로 시작할 수 있습니다. 연결 확인, Zyte를 통한 다이소 상품 검색, `--source zyte`를 선택한 세븐일레븐 점포찾기에는 비용이 발생할 수 있습니다.

키 파일 저장과 자동 읽기는 macOS와 Linux의 POSIX 환경에서 지원합니다. 지원하지 않는 환경에서는 `ZYTE_API_KEY` 환경 변수를 설정해 사용하세요.

`health`는 로컬 프로그램의 준비 상태이며 원본 서비스 상태를 확인하지 않습니다. 재고 조회의 상품 ID는 검색 결과에서 선택하세요. `--json`으로 전체 응답을 볼 수 있습니다.

### 2.4.2부터 조회 방법 선택하기

- 세븐일레븐은 `daiso seveneleven-stores 강남 --source website --lat 37.4979 --lng 127.0276`으로 지점명과 거리를 확인하세요. `--source zyte`로 바꾸면 매장명·지역명을 Zyte로 보내며 유료 요청이 발생할 수 있습니다. 좌표는 기기에서만 사용합니다. 점포찾기로 지점 재고는 알 수 없습니다.
- `daiso cu-inventory 커피 --inquiry --category 음료 --storeKeyword 강남역`은 상품과 지점을 따로 찾습니다. 로컬 MCP는 `check_inventory`에서 `inquiry=true`를 지정합니다. 수량을 확인하지 않았으므로 `stockChecked=false`가 표시됩니다. [서비스별 입력과 제한](local-recovery.md#재고를-확인할-수-없을-때-상품과-지점-찾기)을 확인하세요.
- 추가 인증 없이 서울시 매장 후보는 `daiso oliveyoung-stores 강남 --source seoul`로 찾습니다. Safari를 허용한 Mac에서는 `daiso oliveyoung-products 선크림 --source deals`로 오특과 브랜드 특가를 검색할 수 있습니다.
- 세븐일레븐 카탈로그의 일부 목록이 실패하면 `partial=true`입니다. `available=false`인 목록의 `totalCount`는 `null`일 수 있습니다. 전부 실패했다면 오류 사유를 확인하세요.

### 2.4.0부터 매장과 상품 확인하기

올리브영은 `oliveyoung-products`, `oliveyoung-stores`, `oliveyoung-inventory`, `oliveyoung-today-deals`로 확인합니다. 기존 `get /api/oliveyoung/...` 방식도 사용할 수 있습니다. macOS에서 Safari 사용 여부는 `daiso setup oliveyoung`으로 확인합니다. CU·세븐일레븐의 공식 웹 매장 정보와 매장별 재고 확인은 서로 구분합니다. 이마트24는 수량 응답에서 빠진 점포를 별도로 표시합니다. [서비스별 복구 절차](local-recovery.md)를 참고하세요.

`daiso seveneleven-popwords --json`의 `available=false`와 `reason=upstream_empty`는 원본이 빈 목록을 반환했다는 뜻입니다. `daiso seveneleven-catalog`는 카탈로그 상품과 기획전을 보여 줍니다. 인기 검색어와 카탈로그는 서로 다른 목록입니다.

### 2.3.0부터 조회 결과 처리하기

조회 명령에 `--json`을 붙이면 성공 시 표준 출력으로 결과를 받습니다. 입력이나 API 요청이 실패하면 종료 코드는 1이고 표준 오류에 JSON 한 건이 남습니다. 오류 코드는 `error.code`, 안내는 `error.message`와 선택 항목인 `diagnostics.hint`를 확인하세요. 성공한 응답에서도 원본이 수량을 제공하지 않은 매장은 `null`일 수 있습니다. 수량이 0인 매장과 구별하세요.

상품명을 알면 `node dist/bin.js inventory --name 수납박스 --keyword 강남역 --productLimit 5 --json`을 사용하세요. MCP의 `check_inventory`에서 `service=daiso`, `operation=by_name`으로 조회하는 것과 같습니다. `productLimit`은 상품 후보 수이고, 재고는 `selectedProduct` 한 상품만 확인합니다. 정확한 상품 ID를 알고 있다면 `--name` 대신 ID를 사용하세요. 두 방식 모두 상품 정보 검색에 설정한 Zyte를 사용할 수 있습니다. 상품 후보가 없을 때는 수량을 조회하지 않습니다.

CU 매장은 `node dist/bin.js cu-stores 강남 --limit 2 --json`처럼 검색할 수 있습니다. 좌표 검색에는 `--lat`과 `--lng`를 함께 지정하세요. 위치와 매장명 모두 생략하면 서울 기본 위치를 사용합니다. `locationSource`는 각각 `store_keyword`, `coordinates`, `default_seoul`입니다.

### 설정 확인하기

npm 2.2.0에서 `daiso setup`은 Zyte를 설정합니다. 5번 메뉴와 `setup status` 등 서비스별 설정 명령은 2.3.0부터 사용할 수 있습니다. npm 설치본은 아래의 `node dist/bin.js` 대신 `daiso`를 사용하세요.

```sh
node dist/bin.js setup status
node dist/bin.js setup status --json
node dist/bin.js setup --help
```

처음 실행할 때는 `node dist/bin.js`에서 **5번**을 선택하세요. `설정`이나 `setup status`를 입력해도 됩니다. 목록을 열거나 상태를 보는 동안 원본 서비스에는 요청하지 않습니다. 키가 필요하면 해당 서비스를 선택한 뒤 **표시되지 않음**이라는 문구가 보일 때만 입력하세요. 일반 검색창과 명령 인자에는 키를 입력하지 마세요.

저장한 Zyte 키를 바꾸려면 `node dist/bin.js setup`에서 **2**를 입력합니다. 연결을 확인한 경우에만 기존 파일을 교체합니다. `ZYTE_API_KEY`를 환경변수로 지정하면 이 값이 파일보다 우선합니다. 상품 검색과 매장 재고의 연결을 따로 확인하는 방법은 [로컬 복구 절차](local-recovery.md)를 참고하세요.

## 로컬 MCP 연결

로컬 표준 입출력 서버는 조회 도구 9개를 제공합니다. 공개 서비스에 있던 `submit_request`는 제공하지 않습니다. 저장소에서 `npm run mcp:smoke -- --tools-only`를 실행하면 빌드한 서버에 실제로 연결해 도구 목록만 비교합니다. 이 검사는 서비스 인증이나 원본 데이터의 정상 여부를 판정하지 않습니다.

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

로컬 다이소 상품 검색에 `daiso setup`으로 저장한 키 또는 `ZYTE_API_KEY` 환경 변수를 사용합니다. 환경 변수가 저장된 키보다 우선합니다. POSIX 환경에서 CLI와 같은 사용자 계정의 MCP 서버는 저장된 키를 자동으로 읽습니다. 상품 검색과 상품 ID로 가격을 찾는 요청에 유료 Zyte 호출이 발생할 수 있습니다. 세븐일레븐 공식 점포찾기는 `--source zyte` 또는 MCP `source=zyte`로 명시한 경우에만 키를 사용합니다. 다이소 매장 검색과 직접 수량 조회, 다른 서비스는 이 설정을 사용하지 않습니다. Zyte 오류는 실패로 반환하며 직접 조회로 자동 전환하지 않습니다. 키를 설정하지 않으면 기존 직접 조회를 사용합니다.

GS25 재고는 인증이 필요합니다. `GS25_API_KEY`를 사용하거나, `GS25_LOCAL_ACCESS_TOKEN`과 `GS25_LOCAL_DEVICE_ID`를 함께 지정할 수 있습니다. 또는 `GS25_LOCAL_SESSION_FILE`에 비공개 세션 JSON의 절대 경로를 지정하세요. 파일은 현재 사용자가 소유한 비공개 일반 파일이어야 하며 POSIX 환경에서 지원합니다. 심볼릭 링크는 허용하지 않습니다. 환경변수와 파일 방식은 동시에 지정하지 않습니다.

로컬 세션은 읽기만 하며 자동으로 저장하거나 갱신하지 않습니다. 토큰이 만료됐거나 만료까지 1분 이하이면 `GS25_LOCAL_SESSION_EXPIRED`를 반환합니다. 기존 운영 중계 세션은 자동으로 사용하지 않습니다. 새 세션이 필요한 경우 [GS25 로그인 안내](gs25-auth-login-guide.md)를 참고하세요. 인증값을 명령 인자나 저장소에 넣지 마세요.

상품 코드를 알고 있다면 `daiso gs25-inventory --itemCode 코드 --lat 위도 --lng 경도 --json`으로 검색 단계를 건너뛸 수 있습니다.

기본 네이버 장소 검색에는 `NAVER_CLIENT_ID`와 `NAVER_CLIENT_SECRET`, 오피넷의 일반 API에는 `OPINET_API_KEY`가 필요합니다. `--source seoul`로 서울시 음식점 인허가 자료를, `--region 서울`처럼 시도를 지정해 오피넷 [지역별 공시](local-recovery.md#공개-자료로-조회하기)를 선택하면 해당 키 없이 조회합니다. 키가 없으면 전국 평균 유가는 오피넷의 공개 일별 표에서 확인합니다. 위치 변환에는 `KAKAO_REST_API_KEY` 또는 네이버 키가 사용될 수 있습니다. 키는 해당 서비스에 전달되므로 안전한 환경변수로 설정하세요.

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

오피넷은 `daiso opinet-average`, `daiso opinet-lowest`, `daiso opinet-around 강남역`, `daiso opinet-station 주유소ID`를 제공합니다. 주변 검색은 위치명, `--lat`/`--lng` 또는 `--x`/`--y`를 지정합니다. 지역별 공시에서는 위치명을 생략하고 좌표를 입력하세요.

디트릭스는 `daiso dtryx-cinemas [극장명]`으로 코드를 찾고 `daiso dtryx-movies --cinemaCode 코드`로 영화를 조회합니다. `daiso dtryx-seats --cinemaCode 코드`는 한 극장의 좌석을 조회합니다. 범용 `get`과 MCP에는 이 CLI 명령의 단일 극장 제한이 적용되지 않으므로 입력 범위를 직접 지정하세요.
