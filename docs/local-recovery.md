# 로컬 CLI와 MCP 복구 절차

로컬 CLI와 stdio MCP 2.3.0 기준입니다. 공개 원격 MCP는 종료됐습니다. 2.2.0에서 업데이트하려면 `npm install -g daiso@2`를 실행하고 `daiso --version`을 확인하세요. 직접 빌드한 경우 아래 예시의 `daiso`를 `node dist/bin.js`로 바꿔 실행하세요.

## 1. 실행 경로와 인증 확인

```sh
which daiso
daiso --version
daiso health
daiso setup status
daiso setup status --json
```

`health`는 로컬 실행 준비만 확인합니다. `setup status`는 인증값을 출력하지 않으며 파일과 환경변수의 설정 여부를 보여 줍니다. 실제 권한과 데이터는 아래 조회로 확인하세요. MCP 클라이언트가 예전 파일을 실행한다면 실행 경로를 확인하고 같은 빌드의 `node dist/bin.js mcp --stdio`로 다시 연결하세요.

| 필요한 기능 | 터미널에서 실행 | 입력과 확인 방법 |
|---|---|---|
| 한국 다이소 상품 검색 | `daiso setup` | 선택 사항입니다. 저장된 Zyte 키를 확인할 때 상품 요청 비용이 발생할 수 있습니다. |
| CGV 거리순 검색 | `daiso setup kakao` | 카카오 REST API 키로 강남역 장소 검색을 확인합니다. |
| 주변 장소 | `daiso setup naver` | 네이버 지역 검색용 ID와 Secret을 차례대로 입력하면 강남역 카페를 검색합니다. |
| 유가 | `daiso setup opinet` | 오피넷 키로 전국 평균 유가를 조회합니다. |
| GS25 재고 | `daiso setup gs25` | [정상 로그인](gs25-auth-login-guide.md)으로 만든 비공개 세션 JSON의 절대 경로를 입력합니다. 파일 권한·형식·만료를 검사하고 경로만 저장합니다. 실제 접근 권한은 재고 조회로 확인합니다. |

인증값을 채팅이나 명령 인자에 넣지 마세요. macOS와 Linux의 대화형 터미널에서 입력은 표시되지 않습니다. 설정 파일은 `~/.config/daiso/`에 본인만 읽고 쓸 수 있는 평문 파일로 저장합니다. 서비스별 파일은 `kakao.json`, `naver.json`, `opinet.json`, `gs25.json`입니다. 환경변수가 우선하며 네이버 인증 쌍을 서로 다른 출처에서 조합하지 않습니다. 기존 환경변수 설정은 [로컬 가이드](local-cli-migration.md)를 참고하세요.

확인 실패 시 기존 파일은 유지합니다. 설정을 되돌리려면 해당 파일만 비공개 위치로 옮기고 이전 설정을 복원하세요. GS 세션 원본과 Zyte 키, 다른 서비스 설정을 삭제하지 마세요. 이 빌드에서 Zyte 파일을 변경하면 다음 다이소 상품 검색부터 반영됩니다. 환경변수나 다른 서비스 설정을 변경하면 MCP를 재시작하세요.

### 설정을 바꾸기 전에

`daiso setup status --json`의 `providers`는 서비스별 설정 출처만 반환합니다. `upstreamChecked`는 `false`입니다. 출력에 키, 세션 내용, 파일 경로는 없습니다.

| 상태 | 확인할 내용 |
|---|---|
| `missing` | 키가 필요한 기능만 위 표에 따라 설정하세요. Zyte는 선택 사항입니다. |
| `environment`, `file` | 환경변수 또는 비공개 파일에 값이 있습니다. 실제 검색과 재고는 각각 확인하세요. |
| `incomplete`, `conflict` | 네이버 ID와 Secret을 같은 출처에 함께 지정하세요. GS25 세션 파일과 토큰·기기 ID 쌍은 한 가지 방식만 사용하세요. |
| `invalid_environment` | 키에 공백이 있는지, GS25 세션 파일 경로가 절대 경로인지 확인하세요. |
| `invalid_file` | 본인이 소유한 일반 파일인지 확인하세요. 링크를 따라가지 않습니다. 권한은 소유자만 읽고 쓸 수 있게 설정하세요. |

Zyte 연결 확인은 다이소몰에 상품 검색을 한 번 요청하며 비용이 발생할 수 있습니다. `daiso setup`에서 Enter로 기존 키를 확인하거나 2로 교체합니다. 환경변수가 있으면 파일을 교체하기 전에 환경변수부터 확인하세요. 입력을 취소하거나, 응답이 비어 있거나, 인증 또는 저장이 실패하면 기존 키 파일을 유지합니다. 키를 다시 입력하기 전에 `Zyte API`의 401은 키 인증을, 429는 한도를 확인하세요. `Zyte 대상`의 401, 403, 429는 다이소몰의 응답입니다. 키를 반복해서 교체하지 마세요.

### 다이소 재고 조회와 비용

`daiso inventory --name 수납박스 --keyword 강남역 --productLimit 5 --json`은 최대 다섯 후보 중 한 상품을 선택합니다. `selectedProduct.id`와 상품명이 맞는지 먼저 확인하세요. 상품 후보가 없으면 재고 요청을 생략합니다. 위치를 찾지 못하면 `DAISO_LOCATION_UNRESOLVED`가 반환되며, 서울에서 임의로 찾아 보여주지 않습니다. 정확한 ID가 있다면 `daiso inventory 1034604 --keyword 강남역 --json`처럼 ID로 조회하세요.

Zyte 설정 시 상품 검색 외에 상품 정보 확인을 포함하는 가격 조회, 상품명·ID 재고 조회, 다이소를 포함한 가격 비교에서도 상품 검색 요청 비용이 발생할 수 있습니다. 다이소 매장 목록, 온라인 수량, 매장별 수량은 직접 요청합니다. 서비스별 상품 검색은 한 건씩 검사하고 401, 403, 429가 나오면 반복 실행하기 전에 오류 주체를 확인하세요. 같은 지점에서 같은 상품 수량이 서로 다르게 돌아오면 `null`로 표시합니다.

## 2. 같은 입력으로 CLI와 MCP 비교

| 상황 | 재현 명령 | 복구 및 판정 기준 |
|---|---|---|
| 올리브영 직접 요청 실패 | `daiso get /api/oliveyoung/products --keyword 선크림 --size 1 --json` | 403이면 재시도를 멈추고 공식 앱에서 확인합니다. 상품, 매장, 재고, 오특은 개별 검사합니다. 이전 중계의 준비 상태만으로 정상 판정하지 않습니다. |
| 세븐일레븐 상품만 성공 | `daiso seveneleven-stores 강남 --limit 1 --json` | 403이면 매장과 재고는 미확인입니다. 공식 앱에서 확인합니다. 인기 검색어가 비어 있으면 `available`과 `reason`을 확인합니다. |
| CU 좌표 연결 시간 초과 | `daiso cu-stores 강남 --limit 2 --json` | 매장명 조회는 별도 웹 경로입니다. 좌표 검색과 재고가 복구됐다는 뜻은 아닙니다. `daiso cu-inventory 커피 --storeKeyword 강남 --json`으로 재고를 따로 확인합니다. |
| 이마트24 재고 403 | `daiso emart24-inventory 커피 --storeKeyword 강남 --storeLimit 10 --json` | 잠시 뒤 동일 조건으로 한 번 비교합니다. 상품 PLU와 점포 번호가 맞는지 확인하고 수량 0, null, 응답 누락을 구별합니다. |
| GS25 인증 오류 | `daiso gs25-inventory 콜라 --lat 37.4979 --lng 127.0276 --storeLimit 1 --json` | 세션 만료 시 정상 로그인으로 갱신합니다. 선택한 상품 코드와 점포별 수량을 확인합니다. 기존 운영 중계 세션을 자동으로 가져오지 않습니다. |
| CGV 위치 검색 | `daiso cgv-theaters 강남 --json` | 카카오 키가 없어도 공식 지점명이 한 곳에 정확히 일치하면 그 지점을 반환합니다. 거리는 null입니다. 좌표와 주변 검색에는 카카오 키가 필요합니다. |
| CGV 시간표 | `daiso cgv-timetable 강남 --json` | 선택된 지점 코드와 회차별 극장 코드가 일치해야 합니다. 임의의 전국 첫 지점으로 바꾸지 않습니다. |
| 네이버와 오피넷 | `daiso places 강남역 --category cafe --json`, `daiso opinet-average --json` | 인증 설정 후 장소명과 유종별 가격을 확인합니다. 평균 유가와 주변·최저가·상세 조회는 각각 검사합니다. |

MCP에서는 상품과 매장, 재고를 각각 `search_products`, `find_stores`, `check_inventory`로 조회합니다. CGV는 `find_places`와 `get_showtimes`에 `service=cgv`를 전달합니다. 응답의 `isError`, 요청한 지점과 상품 코드, 실제 수량을 함께 확인하세요. 접근 거부나 타임아웃은 재고 0개로 집계하지 않습니다.

### 이마트24 수량을 읽는 방법

상품명을 입력하면 이름이 일치하는 후보를 우선 선택합니다. `selectionReason`이 `first_candidate`이면 선택된 상품의 이름과 PLU 코드를 먼저 확인하세요. 코드가 확실하면 `daiso emart24-inventory 8800244010504 --bizNoArr 28339,05015 --json`처럼 앞자리 0을 보존해 점포 코드를 지정할 수 있습니다. MCP에서는 `check_inventory`의 `service`를 `emart24`로 지정하고 `pluCd`와 `bizNoArr`를 문자열로 전달합니다.

CLI JSON의 `data.summary`와 MCP의 `inventory.summary`에서 요청한 점포 수(`requestedStoreCount`), 확인된 점포 수(`confirmedStoreCount`)와 수량 미확인 점포 코드(`unknownStoreCodes`)를 비교하세요. 원본에서 점포가 누락되거나 같은 점포의 수량이 서로 다르면 미확인입니다. `outOfStockCount`에는 실제 수량이 0인 매장만 포함합니다. 매장 검색 조건으로 조회하면 원본이 응답한 점포만 재고 행에 포함하며, 점포 코드를 직접 지정하면 미응답 점포도 수량 `null`로 표시합니다.

### CU에서 상품과 매장 재고 구분하기

`daiso cu-inventory 커피 --storeLimit 0 --json`은 상품만 조회합니다. 매장 수량도 확인하려면 `--storeKeyword 강남` 또는 `--lat 37.4979 --lng 127.0276`을 사용하세요. 매장 키워드와 좌표가 모두 없으면 서울 기본 위치(`default_seoul`)를 사용합니다. 키워드로 찾은 매장 주소를 좌표로 확인할 수 없으면 `store_keyword`로 표시하고 다른 지역의 재고를 가져오지 않습니다.

`inventory.available`은 상품 조회 결과이고 `nearbyStores.available`은 매장 조회 결과입니다. 매장 목록이 있어도 상품 코드가 없거나 수량을 받지 못하면 `stock`은 `null`입니다. 실제 0개만 `outOfStockCount`에 포함합니다. 연결 시간이 초과되면 즉시 반복하지 말고 포켓CU에서 확인하세요.

### 실행 파일과 연결 복구

1. 변경 전 `command -v daiso`, `daiso --version`과 MCP 등록 명령의 Node 및 실행 파일 경로를 확인합니다. 별도 개발본은 절대 경로로 실행합니다.
2. 문제가 생기면 기존 실행 파일로 돌아가 `health`와 `--version`을 확인합니다. MCP도 이전 실행 경로를 복원하고 클라이언트를 다시 시작합니다. 개발본을 확인하기 위해 기존 설정을 지우거나 로그인 세션을 갱신할 필요는 없습니다.
3. 저장소에서는 `npm run mcp:smoke -- --tools-only`로 로컬 조회 도구 9개만 확인합니다. 이후 한 가지 입력으로 CLI와 MCP의 상품·지점 코드, 수량과 미확인 표시를 비교합니다. 인증이 필요한 원본은 설정 후에만 확인합니다.

조회 명령에 `--json`을 붙이면 API 성공 결과는 표준 출력으로, API 오류는 표준 오류 출력으로 JSON 한 건씩 전달합니다. 명령 구문 오류와 대화형 설정 안내는 일반 문장으로 표시합니다.

## 3. 복구 범위

기존 [Safari 중계](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/oliveyoung-safari-relay.md)는 호환 Python 도우미와 별도 설치·복원 검증을 요구합니다. 로컬 CLI의 필수 구성 요소가 아닙니다. 이 절차로 공개 서비스, 운영 중계, 공용 예약 장부를 다시 가동하지 않습니다. 원본 차단이 지속되면 브라우저 인증 정보 복사나 반복 요청 없이 확인 시각, 명령, 오류 상태만 남깁니다.
