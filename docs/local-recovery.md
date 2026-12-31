# 로컬 CLI와 MCP 복구 절차

로컬 CLI와 stdio MCP 2.4.2 기준입니다. 공개 원격 MCP는 종료됐습니다. 이전 버전에서 업데이트하려면 `npm install -g daiso@2`를 실행하고 `daiso --version`을 확인하세요. 직접 빌드한 경우 아래 예시의 `daiso`를 `node dist/bin.js`로 바꿔 실행하세요.

## 1. 실행 경로와 인증 확인

```sh
which daiso
daiso --version
daiso health
daiso setup status
daiso setup status --json
```

`health`는 로컬 실행 준비만 확인합니다. `setup status`는 인증값을 출력하지 않으며 파일과 환경변수의 설정 여부를 보여 줍니다. 실제 권한과 데이터는 아래 조회로 확인하세요. MCP 클라이언트가 예전 파일을 실행한다면 실행 경로를 확인하고 같은 빌드의 `node dist/bin.js mcp --stdio`로 다시 연결하세요.

| 필요한 기능                                         | 터미널에서 실행      | 입력과 확인 방법                                                                                                                                                                       |
| --------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 한국 다이소 상품 검색                               | `daiso setup`        | 선택 사항입니다. 저장된 Zyte 키를 확인할 때 상품 요청 비용이 발생할 수 있습니다.                                                                                                       |
| 세븐일레븐 점포찾기                                 | `daiso setup zyte`   | `--source zyte`를 선택하면 매장명이나 지역명을 Zyte에 보내며 비용이 발생할 수 있습니다. `--source website`에는 키가 필요하지 않습니다.                                                 |
| 좌표를 주소에서 찾거나 CGV 주변 검색 범위를 넓힐 때 | `daiso setup kakao`  | 카카오 REST API 키로 강남역 장소 검색을 확인합니다.                                                                                                                                    |
| 네이버 장소                                         | `daiso setup naver`  | 네이버 지역 검색용 ID와 Secret을 차례대로 입력하면 강남역 카페를 검색합니다.                                                                                                           |
| 오피넷 일반 API                                     | `daiso setup opinet` | 오피넷 키로 전국 평균 유가 API가 동작하는지 확인합니다.                                                                                                                                |
| GS25 재고                                           | `daiso setup gs25`   | [정상 로그인](gs25-auth-login-guide.md)으로 만든 비공개 세션 JSON의 절대 경로를 입력합니다. 파일 권한·형식·만료를 검사하고 경로만 저장합니다. 실제 접근 권한은 재고 조회로 확인합니다. |

- [네이버 개발자센터의 지역 검색 안내](https://developers.naver.com/docs/serviceapi/search/local/local.md)에서 검색 API를 사용할 앱과 Client ID, Client Secret을 확인하세요.
- [오피넷 API 안내](https://www.opinet.co.kr/user/custapi/custApiInfo.do)에서 일반 API를 신청하고 발급받은 키를 사용하세요.
- [카카오 로컬 API 안내](https://developers.kakao.com/docs/ko/local/dev-guide)에서 앱의 REST API 키와 사용 권한을 확인하세요.

인증값을 채팅이나 명령 인자에 넣지 마세요. macOS와 Linux의 대화형 터미널에서 입력은 표시되지 않습니다. 설정 파일은 `~/.config/daiso/`에 본인만 읽고 쓸 수 있는 평문 파일로 저장합니다. 서비스별 파일은 `kakao.json`, `naver.json`, `opinet.json`, `gs25.json`입니다. 환경변수가 우선하며 네이버 인증 쌍을 서로 다른 출처에서 조합하지 않습니다. 기존 환경변수 설정은 [로컬 가이드](local-cli-migration.md)를 참고하세요.

확인 실패 시 기존 파일은 유지합니다. 설정을 되돌리려면 해당 파일만 비공개 위치로 옮기고 이전 설정을 복원하세요. GS 세션 원본과 Zyte 키, 다른 서비스 설정을 삭제하지 마세요. Zyte 키 파일을 변경하면 다음 다이소 상품 검색이나 세븐일레븐의 `--source zyte` 조회부터 반영됩니다. 환경변수나 다른 서비스 설정을 변경하면 MCP를 재시작하세요.

GS25 재고를 요청하면 먼저 로컬 인증을 확인합니다. `GS25_LOCAL_AUTH_REQUIRED`이면 상품명이나 위치를 전송하지 않은 상태입니다. `daiso setup gs25`로 세션을 지정하세요. `GS25_LOCAL_AUTH_INVALID`이면 세션 파일과 환경변수를 중복 지정했는지, 파일과 API 키의 형식이 맞는지 확인하세요. `GS25_LOCAL_SESSION_EXPIRED`이면 본인 계정으로 다시 로그인해 세션을 갱신해야 합니다. 상품 검색과 일반 매장 검색은 별도로 확인할 수 있습니다.

### 설정을 바꾸기 전에

`daiso setup status --json`의 `providers`는 서비스별 설정 출처만 반환합니다. `upstreamChecked`는 `false`입니다. 출력에 키, 세션 내용, 파일 경로는 없습니다.

| 상태                     | 확인할 내용                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `missing`                | 키가 필요한 기능만 위 표에 따라 설정하세요. Zyte는 선택 사항입니다.                                             |
| `environment`, `file`    | 환경변수 또는 비공개 파일에 값이 있습니다. 실제 검색과 재고는 각각 확인하세요.                                  |
| `incomplete`, `conflict` | 네이버 ID와 Secret을 같은 출처에 함께 지정하세요. GS25 세션 파일과 토큰·기기 ID 쌍은 한 가지 방식만 사용하세요. |
| `invalid_environment`    | 키에 공백이 있는지, GS25 세션 파일 경로가 절대 경로인지 확인하세요.                                             |
| `invalid_file`           | 본인이 소유한 일반 파일인지 확인하세요. 링크를 따라가지 않습니다. 권한은 소유자만 읽고 쓸 수 있게 설정하세요.   |

Zyte 연결 확인은 다이소몰에 상품 검색을 한 번 요청하며 비용이 발생할 수 있습니다. `daiso setup`에서 Enter로 기존 키를 확인하거나 2로 교체합니다. 환경변수가 있으면 파일을 교체하기 전에 환경변수부터 확인하세요. 입력을 취소하거나, 응답이 비어 있거나, 인증 또는 저장이 실패하면 기존 키 파일을 유지합니다.

다이소 상품 검색과 세븐일레븐 점포찾기에서 Zyte 설정이나 전송에 실패하면 CLI의 `--json` 결과와 로컬 MCP 오류의 `diagnostics.retryable`이 `false`입니다. 자동 재시도를 멈추고 `diagnostics.hint`를 확인하세요.

- Zyte API가 401 또는 403을 반환하면 `daiso setup status`로 키 출처를 확인하고 계정의 인증과 권한을 점검하세요. 402 또는 429이면 요금제와 한도를 확인하세요.
- 다이소몰이나 세븐일레븐 공식 점포찾기가 거절한 경우에는 해당 사이트의 이용 가능 여부를 확인하세요. 이 응답만으로 Zyte 키를 교체할 필요는 없습니다.
- CLI는 기존 조회별 오류 코드를 유지합니다. 로컬 MCP에서 이 오류는 `isError=true`이고 첫 번째 텍스트에 `error`와 `diagnostics`를 담은 JSON이 있습니다. 응답 상태를 확인했을 때만 `upstreamStatus`를 제공합니다.

### 다이소 재고 조회와 비용

`daiso inventory --name 수납박스 --keyword 강남역 --productLimit 5 --json`은 최대 다섯 후보 중 한 상품을 선택합니다. `selectedProduct.id`와 상품명이 맞는지 먼저 확인하세요. 상품 후보가 없으면 재고 요청을 생략합니다. 위치를 찾지 못하면 `DAISO_LOCATION_UNRESOLVED`가 반환되며, 서울에서 임의로 찾아 보여주지 않습니다. 정확한 ID가 있다면 `daiso inventory 1034604 --keyword 강남역 --json`처럼 ID로 조회하세요.

Zyte 설정 시 상품 검색 외에 상품 정보 확인을 포함하는 가격 조회, 상품명·ID 재고 조회, 다이소를 포함한 가격 비교에서도 상품 검색 요청 비용이 발생할 수 있습니다. 다이소 매장 목록, 온라인 수량, 매장별 수량은 직접 요청합니다. 서비스별 상품 검색은 한 건씩 검사하고 401, 403, 429가 나오면 반복 실행하기 전에 오류 주체를 확인하세요. 같은 지점에서 같은 상품 수량이 서로 다르게 돌아오면 `null`로 표시합니다.

## 2. 같은 입력으로 CLI와 MCP 비교

| 상황                    | 재현 명령                                                                      | 복구 및 판정 기준                                                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 올리브영 직접 요청 실패 | `daiso oliveyoung-products 선크림 --size 1 --json`                             | 403이면 재시도를 멈추고 공식 앱에서 확인합니다. 상품, 매장, 재고, 오특은 각각 검사합니다.                                                                                                                     |
| 세븐일레븐 상품만 성공  | `daiso seveneleven-stores 강남 --limit 1 --json`                               | `storeSource`가 `official_website`라면 점포명·주소·좌표와 웹의 서비스 표시를 확인할 수 있습니다. 재고와 픽업 가능 여부는 공식 앱을 확인하세요. 인기 검색어가 비어 있으면 `available`과 `reason`을 확인합니다. |
| CU 좌표 연결 시간 초과  | `daiso cu-stores --lat 37.4979 --lng 127.0276 --limit 2 --json`                | `partial`이 true이면 확인한 일부 매장만 표시합니다. 매장명은 `daiso cu-stores 강남 --limit 2 --json`으로 검색하세요.                                                                                          |
| 이마트24 매장 응답 누락 | `daiso emart24-inventory 커피 --storeKeyword 강남 --storeLimit 10 --json`      | 상품 PLU와 점포 번호가 맞는지 확인하고 수량 0, null, 응답 누락을 구별합니다.                                                                                                                                  |
| GS25 인증 오류          | `daiso gs25-inventory 콜라 --lat 37.4979 --lng 127.0276 --storeLimit 1 --json` | 세션 만료 시 정상 로그인으로 갱신합니다. 선택한 상품 코드와 점포별 수량을 확인합니다. 기존 운영 중계 세션을 자동으로 가져오지 않습니다.                                                                       |
| CGV 위치 검색           | `daiso cgv-theaters --lat 37.4979 --lng 127.0276 --limit 2 --json`             | 카카오 키가 없으면 서울의 일부 지점만 거리순으로 확인할 수 있습니다. `coordinateSource`와 극장 코드를 확인하세요. 지점명만으로 찾으면 거리가 null일 수 있습니다.                                              |
| CGV 시간표              | `daiso cgv-timetable 강남 --json`                                              | 선택된 지점 코드와 회차별 극장 코드가 일치해야 합니다. 임의의 전국 첫 지점으로 바꾸지 않습니다.                                                                                                               |
| 네이버와 오피넷         | `daiso places 강남역 --category cafe --json`, `daiso opinet-average --json`    | 인증 설정 후 장소명과 유종별 가격을 확인합니다. 평균 유가와 주변·최저가·상세 조회는 각각 검사합니다.                                                                                                          |

MCP에서는 상품과 매장, 재고를 각각 `search_products`, `find_stores`, `check_inventory`로 조회합니다. CGV는 `find_places`와 `get_showtimes`에 `service=cgv`를 전달합니다. 응답의 `isError`, 요청한 지점과 상품 코드, 실제 수량을 함께 확인하세요. 접근 거부나 타임아웃은 재고 0개로 집계하지 않습니다.

### 재고를 확인할 수 없을 때 상품과 지점 찾기

수량을 확인하지 않고 상품명과 문의할 매장을 찾으려면 로컬 CLI에서 `--inquiry`를 지정하세요. 먼저 상품을 최대 3개 찾습니다. 상품이 있으면 지점을 최대 2곳 찾습니다. 매장 수는 `--storeLimit`으로 1~5곳 중에서 선택할 수 있습니다. 두 목록은 각각 검색한 결과입니다. 매장이 상품을 취급하는지, 지금 구매할 수 있는지는 확인되지 않습니다.

```sh
daiso gs25-inventory 오감자 --inquiry --storeKeyword 강남
daiso cu-inventory 커피 --inquiry --category 음료 --storeKeyword 강남역
daiso emart24-inventory 커피 --inquiry --storeKeyword 강남
daiso seveneleven-inventory 핫식스 --inquiry --storeKeyword 강남
DAISO_OLIVEYOUNG_SAFARI=1 daiso oliveyoung-inventory 선크림 --inquiry --storeKeyword 강남
```

로컬 MCP의 `check_inventory`에도 같은 조건을 전달할 수 있습니다.

```json
{
  "service": "cu",
  "inquiry": true,
  "keyword": "커피",
  "storeKeyword": "강남역",
  "category": "음료",
  "storeLimit": 2
}
```

- 편의점은 해당 업체의 상품 검색에 상품명을 보내고 매장 검색에 지점명이나 지역명을 보냅니다. 추가 키와 세션은 필요하지 않습니다. 조회 실패 시 자동으로 문의 모드로 바뀌지 않습니다.
- CU는 [공식 상품안내](https://cu.bgfretail.com/product/product.do?category=product&depth2=4&sf=N)에서 분류 하나의 첫 페이지를 검색합니다. `category`는 CU에서만 쓰며 간편식사, 즉석조리, 과자류, 아이스크림, 식품, 음료, 생활용품 중 하나가 필요합니다. `id`는 웹 상품 상세 번호입니다. 이 번호로 재고를 조회할 수 없습니다.
- 올리브영은 Safari를 허용한 Mac에서만 오특과 서울시 매장 후보를 검색합니다. 상품과 매장의 검색어는 로컬에서 대조합니다. `storeAvailabilityUrl`에서 직접 구매 가능 매장을 확인하세요.
- CLI JSON의 `data`와 MCP의 `structuredContent`에 `mode=inventory_inquiry`, `partial=true`, `stockChecked=false`가 표시됩니다. `products`와 `stores`만으로 해당 지점의 상품 취급 여부를 판단할 수 없습니다. 가격이나 공개 대표번호를 모르면 `price`, `phone`은 `null`입니다. 상품이 없으면 지점 조회를 생략하고 `storeSource=null`로 표시합니다. 프로그램은 전화를 걸지 않습니다.
- 이 모드는 재고 API와 Zyte를 호출하지 않습니다. 평소 재고 조회로 돌아갈 때는 `--inquiry`와 CU의 `--category`를 빼세요. MCP에서는 `inquiry`와 `category`를 모두 생략하세요.

### 영화관 조회가 늦거나 실패할 때

- CGV에서 `daiso cgv-movies --theaterCode 0056 --json`을 실행하면 해당 지점의 시간표에서 영화별로 한 건씩 보여 줍니다. `movies`의 `movieCode`를 같은 날짜와 지점의 `cgv-timetable --movieCode`에 넣어 회차를 확인하세요.
- 메가박스에서 `daiso megabox-movies --theaterId 1372 --json`으로 지점을 지정하면 그날 회차가 있는 영화만 나옵니다. `movies`의 대표 영화 번호를 `megabox-seats --movieId`에 넣으면 연결된 회차가 모두 검색 대상입니다. 개별 회차의 `movieId`는 대표 번호인 `representativeMovieId`와 다를 수 있습니다. 원본에 대표 번호가 없으면 개별 번호로 검색하세요.
- MCP에서는 `get_showtimes`에 같은 날짜와 지점 코드를 지정하세요. `operation=movies`에서 받은 영화 코드로 CGV는 `operation=timetable`, 메가박스는 `operation=seats`를 조회합니다.

메가박스는 후보 지점의 거리를 비교한 뒤 `--limit`을 적용합니다. 롯데시네마는 지점별로 영화 회차를 조회합니다. 지점과 영화 코드를 모두 알면 `daiso lottecinema-seats --theaterId 1016 --movieId 23816 --json`처럼 두 코드를 지정하세요. 코드는 예시이므로 현재 목록에서 확인한 값으로 바꿔야 합니다.

- 한 번의 조회에서 메가박스 지점 상세 또는 롯데시네마 회차 요청을 동시에 최대 6건 보냅니다. 전체 상세 요청이 제한 시간 하나를 공유합니다. 기본값은 15초입니다. 후보가 많으면 실제 요청 수는 6건을 넘습니다.
- 같은 로컬 MCP 연결에서 롯데시네마 영화와 좌석을 함께 조회하면 날짜, 지점 코드, 영화 코드, 제한 시간이 같을 때 진행 중인 회차 조회를 공유합니다. 완료 뒤에 요청하면 좌석을 다시 확인합니다. 별도 CLI 실행끼리는 공유하지 않습니다.
- 접근 거절, 연결 실패 또는 요청 한도 초과가 확인되면 대기 중인 상세 요청을 중단합니다. 메가박스 지점 정보 요청이 모두 실패하면 오류를 표시합니다. `diagnostics.upstreamStatus`와 `diagnostics.retryable`을 확인하세요. 오류가 발생하면 극장이나 잔여 좌석이 없다고 판단할 수 없습니다.

### 공개 자료로 조회하기

기본 네이버 검색과 오피넷 일반 API를 이용하려면 위의 인증 설정이 필요합니다. 아래의 출처를 직접 선택하면 해당 서비스 키 없이 공개 자료를 조회합니다. `daiso setup status`는 설정 상태와 명령 예시만 보여줍니다. 설치본에서 옵션을 찾을 수 없으면 `daiso places --help`와 `daiso opinet-lowest --help`를 확인하세요.

| 목적            | CLI                                                              | 로컬 MCP                                                                                        |
| --------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 서울 음식점     | `daiso places 강남역 --category cafe --source seoul`             | `find_places`에서 `service=places`, `location=강남역`, `category=cafe`, `source=seoul`          |
| 시도별 최저가   | `daiso opinet-lowest --region 서울 --count 5`                    | `get_fuel_info`에서 `operation=lowest`, `region=서울`, `count=5`                                |
| 주변 주유소     | `daiso opinet-around --region 서울 --lat 37.4979 --lng 127.0276` | `get_fuel_info`에서 `operation=around`, `region=서울`, `latitude=37.4979`, `longitude=127.0276` |
| 주유소 상세     | `daiso opinet-station A0009912 --region 서울`                    | `get_fuel_info`에서 `operation=detail`, `region=서울`, `stationId=A0009912`                     |
| CU 매장         | `daiso cu-stores 강남역 --source website`                        | `find_stores`에서 `service=cu`, `keyword=강남역`, `source=website`                              |
| 세븐일레븐 매장 | `daiso seveneleven-stores 강남 --source website`                 | `find_stores`에서 `service=seveneleven`, `keyword=강남`, `source=website`                       |

**서울시 음식점**은 [휴게음식점](https://data.seoul.go.kr/dataList/OA-16095/S/1/datasetView.do)과 [일반음식점](https://data.seoul.go.kr/dataList/OA-16094/S/1/datasetView.do) 인허가 자료를 사용합니다. 입력한 동·구는 지번 주소에서, 도로명은 도로명 주소에서, 역명 등은 상호에서 찾습니다. 예를 들어 강남역은 상호에 강남역이 들어간 곳을 찾습니다. 서울시에 검색어를 보내며 위치와 추가 키워드를 함께 넣으면 위치만 보내고 추가 키워드는 로컬에서 대조합니다. 리뷰 정렬은 지원하지 않습니다.

영업 신고가 유지된 업소가 현재 영업 중이라고 단정할 수 없습니다. `partial=true`이면 자료별 첫 1,000행까지만 검토했으며 `totalCount`는 그 안에서 이름과 주소를 대조한 결과입니다. 화면에는 최대 5곳을 표시합니다. 좌표는 서울시 중부원점 자료를 WGS84로 변환하며 확인되지 않으면 `null`로 남깁니다.

**오피넷 지역별 공시**는 [오피넷 지역별 검색](https://www.opinet.co.kr/searRgSelect.do)에서 지정한 시도의 주유소나 LPG 충전소 자료를 읽습니다. 서울·경기처럼 시도명 하나를 입력하고, 주유소 ID는 조회한 시도의 목록에서 선택하세요. `areaCode`와 `region`은 함께 사용할 수 없습니다. `--fuelCode K015`는 자동차용 LPG입니다. 상세 검색은 주유소 공시에 해당 ID가 없을 때 LPG 공시까지 확인합니다.

주변 검색은 위치명 대신 위도·경도 또는 KATEC 좌표를 사용합니다. 오피넷에 시도를 보내고 거리는 로컬에서 계산합니다. 시도 경계를 넘어선 지점은 반경 안에 있어도 빠집니다. 시도별 자료가 크면 시간이 걸릴 수 있습니다. `tradeDate`와 `tradeTime`이 각 유종의 마지막 보고 시점이며 조회 시각과 다를 수 있습니다. 표시된 가격 단위는 원/L입니다.

### 네이버 지역 검색

[네이버 지역 검색](https://developers.naver.com/docs/serviceapi/search/local/local.md)은 최대 5건을 제공합니다. `daiso places 강남역 --category cafe --limit 5`처럼 조회하세요. CLI의 `--start`와 MCP의 `start`는 생략하거나 1을 지정하세요. 다른 숫자를 입력하면 검색어를 전송하기 전에 오류를 표시합니다. 다른 결과를 찾으려면 지역이나 검색어를 구체적으로 지정하세요.

### 오피넷 전국 평균 유가

`daiso opinet-average --json` 또는 MCP `get_fuel_info`의 `operation=average`로 확인합니다. API 키가 없으면 한국석유공사 오피넷의 [전국 평균판매가격](https://www.opinet.co.kr/user/dopttot/doptTotSelect.do)에 공시된 고급휘발유, 보통휘발유, 자동차용경유와 실내등유 가격을 읽습니다. 응답에서 `sourceType=official_website`와 `tradeDate`를 확인하세요. 이 값은 공시된 날짜의 원/L 단위 평균 가격으로, 한국 날짜 기준 어제와 오늘만 허용합니다.

키를 지정하면 API를 사용합니다. 인증 실패와 한도 초과 때는 공시표로 전환하지 않습니다. `opinet-lowest`, `opinet-around`, `opinet-station`에서 `--region`을 생략하면 일반 API 키가 필요합니다. 주유소 상세 조회에는 실제 검색 결과의 `stationId`를 사용하세요. 주변 주유소를 위치명으로 검색할 때는 오피넷 키와 유종을 먼저 확인합니다. 키가 없거나 지원하지 않는 유종이면 카카오와 네이버에 위치명을 보내지 않습니다.

### 올리브영 상품, 매장, 재고와 오특

```sh
daiso oliveyoung-products 선크림 --size 3 --json
daiso oliveyoung-stores 강남 --lat 37.4979 --lng 127.0276 --limit 2 --json
daiso oliveyoung-inventory 선크림 --lat 37.4979 --lng 127.0276 --size 1 --stockCheckLimit 1 --json
daiso oliveyoung-today-deals --json
```

좌표를 생략하면 서울시청이 기준입니다. `stockSource`가 `global_search`인 상품은 해당 매장의 재고를 확인하지 않은 상태입니다. `nearby_store`인 상품은 `storeInventory.stores`에서 매장명, 코드와 `stockStatus`를 확인하세요. `unknown`은 미확인, `not_sold`는 미판매입니다. `stockUncheckedCount`는 매장 조회를 생략한 상품 수이고 `unknownStockCount`는 조회 결과만으로 판단할 수 없는 상품 수입니다.

MCP의 오특 조회는 `get_catalog`에 `service=oliveyoung`과 `operation=today_deals`를 전달합니다. `truncated=true`이면 일부 목록만 읽은 상태입니다. `upcomingDeals=null`은 예고 미확인, 빈 배열은 예고 상품이 없다는 뜻입니다.

#### 서울시 자료와 오특에서 찾기

`daiso oliveyoung-stores --source seoul --lat 37.4979 --lng 127.0276 --limit 2`는 [서울시 건강기능식품일반판매업 인허가 정보](https://data.seoul.go.kr/dataList/OA-16070/S/1/datasetView.do)에서 상호와 주소를 대조합니다. 서울시에는 ‘올리브영’만 보내고 매장명과 좌표는 기기에서 대조합니다. Safari 없이도 사용할 수 있습니다. 매장명이나 지역명으로 검색하려면 `daiso oliveyoung-stores 강남 --source seoul`을 사용하세요. 좌표가 있으면 직선거리 3km 이내만 표시합니다.

로컬 MCP는 `find_stores`에 `service=oliveyoung`, `source=seoul`과 `keyword` 또는 `latitude`와 `longitude`를 입력합니다. `storeSource=seoul_oa_16070`, `partial=true`는 서울시 인허가 자료에서 확인한 지점 후보입니다. 실시간 영업 여부나 픽업, 상품 취급 여부는 확인할 수 없습니다.

Safari를 허용했다면 `daiso oliveyoung-products 선크림 --source deals --size 3`을 사용하세요. 로컬 MCP의 `search_products`에는 `service=oliveyoung`, `source=deals`, `keyword=선크림`을 지정합니다. 오특·브랜드 특가를 읽은 뒤 검색어는 기기에서만 대조합니다. 전체 상품과 다음 특가 예고는 검색 대상에서 제외합니다. `onlineSoldOut`은 온라인 판매 상태이며, `priceFrom=true`면 표시한 가격은 옵션별 최저가입니다. 지점별 재고는 `stockStatus=unknown`으로 남습니다.

#### macOS의 선택 사항

기본 방식은 직접 조회입니다. `daiso` 첫 화면에서 5번 설정을 열고 6번 올리브영을 선택하면 현재 방식을 확인하고 변경할 수 있습니다. Enter만 누르면 그대로 유지합니다. `daiso setup oliveyoung`은 현재 설정만 표시합니다. `daiso setup oliveyoung safari`를 실행하고 MCP를 다시 시작하면 올리브영 조회에 Safari를 사용합니다. 한 번만 확인할 때는 `DAISO_OLIVEYOUNG_SAFARI=1 daiso oliveyoung-today-deals --json`을 실행하세요. `DAISO_OLIVEYOUNG_SAFARI=0`은 파일 설정보다 우선해 직접 조회합니다. 저장된 설정을 되돌리려면 환경변수를 해제하고 `daiso setup oliveyoung direct`를 실행하세요.

Safari가 실행 중이어야 하며 실행 프로그램의 macOS 자동화 권한과 Safari의 Apple 이벤트를 통한 JavaScript 실행 허용이 필요합니다. 프로그램이 이 권한을 변경하지 않습니다. 설정은 `~/.config/daiso/oliveyoung-mode`에 저장됩니다. 사용자가 조회할 때 새 창을 만들고 최소화합니다. 기존 사용자 탭을 재사용하지 않습니다. 공식 페이지를 열 때는 Safari의 사이트 설정이 적용됩니다. 페이지 안에서 보내는 네 개의 조회 API 요청은 로그인 쿠키를 제외합니다. 원본이 거부하거나 확인 화면을 표시하면 중단하세요.

Safari를 허용한 Mac에서 공개 화면을 선택하려면 `daiso oliveyoung-products 선크림 --size 1 --source website` 또는 `daiso oliveyoung-stores 강남 --limit 2 --source website`를 사용합니다. MCP의 `search_products`와 `find_stores`는 `service=oliveyoung`, `source=website`, `keyword`가 필요합니다. Safari 설정만으로는 공개 화면 검색을 선택하지 않습니다. 브라우저에 로그인한 상태와 사이트 설정이 적용되며 검색어가 방문 기록에 남을 수 있습니다. 로컬 창 회수 파일에는 검색어를 저장하지 않습니다.

상품은 기본 정렬 첫 화면의 온라인 판매가, 매장은 픽업매장 찾기에 표시된 지점입니다. 매장 검색은 좌표를 받지 않습니다. 상품 수와 지점 수는 각각 최대 20개입니다. `storeAvailabilityUrl`은 사용자가 공식 화면을 열 수 있는 링크입니다. 프로그램은 링크를 따라가지 않으며 재고 수량을 추정하지 않습니다. 접근 제한이나 사용자 확인을 안내받으면 조회를 중단하세요.

프로세스, 창, 단일 탭, 최소화 상태와 주소를 확인한 뒤 전용 창을 닫습니다. 중단 시 `~/.config/daiso/safari/`의 해당 작업 기록을 보존합니다. 창 종료 확인 실패와 탭 0개가 함께 표시되면 Safari에 창 번호만 남았을 수 있습니다. 다른 창을 일괄 종료하지 마세요. 조회가 끝나지 않았거나 본인 창인지 불명확하면 기록과 창을 그대로 두세요.

### 세븐일레븐 매장 확인

공식 웹을 지정한 점포찾기는 제한 시간이 10초 이상 남았을 때, 절반이 지나도록 HTTP 응답을 받지 못하면 같은 조건으로 한 번 더 확인합니다. 두 요청과 본문 읽기는 처음 정한 제한 시간을 함께 씁니다. 응답을 받은 경우에는 상태 코드나 본문에 관계없이 다시 요청하지 않습니다. 이 동작은 상품·재고 API와 자동 전환에는 적용하지 않습니다.

매장 검색은 `daiso seveneleven-stores 강남 --source website --lat 37.4979 --lng 127.0276 --limit 2`로 실행하세요. 이름·지역 검색 결과에 위도와 경도를 함께 입력하면 기기에서 3km 이내 지점을 거리순으로 추립니다. 이름만 일치하면 다른 도시의 동명 지점도 포함될 수 있습니다.

**Zyte를 선택하면 비용이 발생할 수 있습니다.** `daiso setup zyte`로 키를 설정한 뒤 위 명령에서 `--source website`를 `--source zyte`로 바꾸세요. 로컬 MCP의 `find_stores`는 `service=seveneleven`, `source=zyte`, `keyword=강남`을 지정하고 필요하면 `latitude`와 `longitude`를 추가합니다. 점포찾기 양식에 필요한 1~50자의 매장명·지역명을 Zyte로 한 번 전송합니다. 좌표와 로그인 세션은 보내지 않습니다. 실패하면 유료 요청을 반복하지 않습니다. 키가 있어도 이 옵션을 빼면 세븐일레븐 조회에 Zyte를 사용하지 않습니다. 웹에서 재고용 지점 코드는 제공하지 않습니다.

앱의 매장명 검색이 403을 반환하면 로컬 CLI와 MCP는 [공식 점포찾기](https://www.7-eleven.co.kr/)에서 같은 키워드를 확인합니다. 처음부터 웹에서 확인하려면 `DAISO_SEVEN_STORE_SOURCE=website daiso seveneleven-stores 강남 --limit 2 --json`을 실행하세요. 이 경로로 찾은 점포에는 앱 재고 조회용 코드가 없습니다. 상품과 매장이 모두 검색돼도 `stockAvailable=false`이거나 수량이 -1이면 재고는 미확인입니다. 인기 검색어 목록이 비어 있으면 `available=false`와 `reason=upstream_empty`로 표시합니다. 기획전은 아래 카탈로그에서 따로 조회하세요.

`daiso seveneleven-inventory 핫식스 --storeKeyword 강남 --storeSource website`는 앱에서 상품을, 공식 웹에서 지점을 찾습니다. MCP의 `check_inventory`에 `service=seveneleven`과 `storeSource=website`를 지정해도 같습니다. `inventory.unavailableReason=store_code_unavailable`은 웹의 지점에 재고 코드가 없어 조회를 생략했다는 뜻입니다. `confirmedStoreCount`와 `unknownStoreCount`를 함께 확인하세요. `services`는 화면에 보인 서비스 목록이며, 미표시인 항목은 이용 가능 여부를 알 수 없습니다.

### 세븐일레븐 카탈로그 확인

`daiso seveneleven-catalog --limit 2 --json`과 MCP `get_catalog`의 `operation=snapshot`은 상품(`pages`), 이슈 상품(`issues`), 기획전(`exhibitions`)을 구분합니다.

- 목록을 정상적으로 받았는데 상품이 없으면 `totalCount=0`입니다. 아예 요청하지 않은 목록에는 `requested=false`가 붙습니다.
- 일부만 확인한 경우 `partial=true`가 표시됩니다. 실패한 목록은 `available=false`와 `totalCount=null`을 반환합니다. `error.code`와 `error.message`를 확인하세요.
- 요청한 목록이 모두 실패하면 오류를 반환합니다. 접근 거절과 요청 한도에 도달한 경우 같은 요청을 반복하지 마세요.

### 이마트24 수량을 읽는 방법

인증이나 접근이 거절되거나 한도가 초과되면 요청을 자동 반복하지 않습니다. 매장 상세 요청이 거절되면 이미 진행 중인 요청만 마치고 나머지는 건너뜁니다. 확인한 수량은 유지됩니다. 403이 표시되면 수량은 미확인입니다. `daiso emart24-stores 강남`처럼 매장명이나 지역으로 검색하면 공식 목록에 대표번호가 있는 매장에 문의할 수 있습니다. [이마트24 안내](https://emart24.co.kr/helpdesk/faq/search?search=%EC%9E%AC%EA%B3%A0)를 참고하세요.

상품명을 입력하면 이름이 일치하는 후보를 우선 선택합니다. `selectionReason`이 `first_candidate`이면 선택된 상품의 이름과 PLU 코드를 먼저 확인하세요. 코드가 확실하면 `daiso emart24-inventory 8800244010504 --bizNoArr 28339,05015 --json`처럼 앞자리 0을 보존해 점포 코드를 지정할 수 있습니다. MCP에서는 `check_inventory`의 `service`를 `emart24`로 지정하고 `pluCd`와 `bizNoArr`를 문자열로 전달합니다.

CLI JSON의 `data.summary`와 MCP의 `inventory.summary`에서 요청한 점포 수(`requestedStoreCount`), 확인된 점포 수(`confirmedStoreCount`)와 수량 미확인 점포 코드(`unknownStoreCodes`)를 비교하세요. 원본에서 점포가 누락되거나 같은 점포의 수량이 서로 다르면 미확인입니다. `outOfStockCount`에는 실제 수량이 0인 매장만 포함합니다. 매장 검색 조건으로 조회하면 원본이 응답한 점포만 재고 행에 포함하며, 점포 코드를 직접 지정하면 미응답 점포도 수량 `null`로 표시합니다.

매장명으로 찾은 점포 중 수량 응답에서 빠진 곳은 CLI의 `data.missingStores`와 MCP의 `inventory.missingStores`에서 같은 점포 코드로 확인할 수 있습니다. `bizQty`는 null입니다. `--bizNoArr`로 점포를 직접 지정하면 미응답 점포도 기존처럼 `stores`에 포함됩니다.

### CU에서 상품과 매장 재고 구분하기

재고 조회를 준비하다가 인증 요구, 요청 거절 또는 한도 초과를 받으면 상품명과 위치를 추가로 보내지 않습니다. 상품 검색 단계에서 거절된 경우에도 좌표·매장명 전송을 생략합니다. `inventory.available=false`일 때는 재고를 확인하지 못한 상태입니다. 매장 정보만 필요하면 `daiso cu-stores 강남역 --source website`를 직접 실행하세요.

`daiso cu-stores 강남역 --json`처럼 매장명으로 검색하면 CU 공식 웹에서 확인한 매장명과 주소를 표시합니다. `storeSource=official_website`일 때는 `storeNotice`에서 조회 범위를 확인하세요. 서울시 자료와 이름과 건물 주소가 모두 일치하고 점포 코드가 있는 매장만 좌표를 보완합니다. 매장명으로 검색하면 기준점이 없으므로 거리는 `null`입니다. 픽업·배달·예약 여부는 미확인입니다. `services`의 택배는 택배 접수 서비스입니다.

2.4.1부터 CU 매장 좌표와 상품 가격, 픽업·배달·예약 여부를 읽을 때 `null`을 처리하세요. 미확인 가격은 `null`이고 원본에서 0원을 확인한 경우만 `0`입니다. 서비스 이용 불가는 `false`이고 확인할 수 없으면 `null`입니다. 한쪽 좌표가 없거나 국내 범위를 벗어나면 위도와 경도를 모두 `null`로 표시합니다.

`daiso cu-inventory 커피 --storeLimit 0 --json`은 상품만 조회합니다. 매장 수량도 확인하려면 `--storeKeyword 강남` 또는 `--lat 37.4979 --lng 127.0276`을 사용하세요. 매장 키워드와 좌표가 모두 없으면 서울 기본 위치(`default_seoul`)를 사용합니다. 키워드로 찾은 매장 주소를 좌표로 확인할 수 없으면 `store_keyword`로 표시하고 다른 지역의 재고를 가져오지 않습니다.

`inventory.available`은 상품 조회 결과이고 `nearbyStores.available`은 매장 조회 결과입니다. 매장 목록이 있어도 상품 코드가 없거나 수량을 받지 못하면 `stock`은 `null`입니다. 실제 0개만 `outOfStockCount`에 포함합니다. 연결 시간이 초과되면 즉시 반복하지 말고 포켓CU에서 확인하세요.

포켓CU에 연결할 수 없을 때 로컬 좌표 검색은 [서울시 안전상비의약품 판매업소 인허가 정보](https://data.seoul.go.kr/dataList/OA-16483/S/1/datasetView.do)와 [서울시 담배소매업 인허가 정보](https://data.seoul.go.kr/dataList/OA-16144/S/1/datasetView.do)에서 1.5km 이내 후보를 가까운 순으로 최대 네 곳까지 대조합니다. [CU 매장 찾기](https://cu.bgfretail.com/store/list.do?category=store)에서 이름과 건물 주소가 일치하는 한 곳을 확인해야 목록에 표시합니다. `partial=true`인 경우 전체 점포 수와 영업 여부는 확인할 수 없습니다. 각 지점의 `coordinateSource`와 `coordinateDate`를 확인하세요. 두 출처를 함께 쓰면 전체 응답의 `coordinateSource`는 `seoul_oa_16483_16144`이고 날짜가 섞이면 전체 기준일은 생략합니다. 포켓CU 연결 대기를 건너뛰려면 `daiso cu-stores --lat 37.4979 --lng 127.0276 --limit 2 --source website` 또는 `DAISO_CU_STORE_SOURCE=website`를 사용하세요. 웹 매장 검색에는 지점명만 보냅니다.

### 서울 좌표 자료 갱신

서울특별시가 서울 열린데이터광장에 공개한 인허가 자료를 사용했습니다. CU 기본 자료와 CGV 자료는 2026년 12월 26일, CU 추가 자료는 12월 28일 내려받아 가공했습니다. 날짜는 내려받은 날이고 인허가 변동은 늦게 반영될 수 있습니다. 인허가 자료의 좌표는 EPSG:5174에서 WGS84로 변환해 소수점 다섯 자리까지 저장합니다. 거리는 직선거리입니다. 상영 시간, 영업 정보와 재고 수량은 좌표 자료에 포함하지 않습니다.

- CU는 OA-16483의 CSV를 내려받아 저장소에서 `node scripts/ops/build-cu-seoul.mjs <CSV경로> YYYY-MM-DD > cu-seoul.new.json`을 실행합니다. 영업상태코드 01, 점포명, 도로명 건물 주소와 좌표를 확인한 뒤 생성된 목록을 검토하고 `src/local/cu-seoul.json`을 교체합니다. 기존 정보와 실제 웹 검색 결과가 다르면 새 점포로 추정하지 않습니다.
- CU 추가 자료는 OA-16144 CSV를 위와 같은 방식으로 `cu-extra-candidates.json`으로 변환하세요. `node scripts/ops/supplement-cu-seoul.mjs src/local/cu-seoul.json cu-extra-candidates.json > cu-extra.new.json`을 실행하고 결과를 검토한 뒤 `src/local/cu-seoul-extra.json`을 교체합니다. 두 자료에서 이름과 건물 주소가 각각 한 번만 나오는 추가 지점만 사용합니다. 기본 자료를 바꿀 때도 추가 자료를 다시 생성하세요.
- CGV는 [서울시 영화상영관 인허가 정보](https://data.seoul.go.kr/dataList/OA-16053/S/1/datasetView.do)의 영업상태코드 01인 행과 현재 CGV 공식 극장 목록의 서울 지역 코드 01을 대조합니다. ‘씨지브이’와 ‘CGV’ 표기를 통일하고 ‘영등포타임스퀘어’는 ‘영등포’의 주소를 확인합니다. 강남은 강남대로 438, 압구정 본관은 논현로 848입니다. 여러 상영관이 같은 주소를 쓰면 한 번만 저장합니다. `src/services/cgv/seoul.ts`에 극장 코드, 공식 지점명, 건물 주소, 좌표와 기준일을 반영하세요. 현재 26개 지점 중 코드와 이름이 계속 일치하고 입력 좌표에서 5km 이내인 곳만 사용합니다.

### 실행 파일과 연결 복구

1. 변경 전 `command -v daiso`, `daiso --version`과 MCP 등록 명령의 Node 및 실행 파일 경로를 확인합니다. 별도 개발본은 절대 경로로 실행합니다.
2. 문제가 생기면 기존 실행 파일로 돌아가 `health`와 `--version`을 확인합니다. MCP도 이전 실행 경로를 복원하고 클라이언트를 다시 시작합니다. 개발본을 확인하기 위해 기존 설정을 지우거나 로그인 세션을 갱신할 필요는 없습니다.
3. 저장소에서는 `npm run mcp:smoke -- --tools-only`로 로컬 조회 도구 9개만 확인합니다. 이후 한 가지 입력으로 CLI와 MCP의 상품·지점 코드, 수량과 미확인 표시를 비교합니다. 인증이 필요한 원본은 설정 후에만 확인합니다.

조회 명령에 `--json`을 붙이면 API 성공 결과는 표준 출력으로, API 오류는 표준 오류 출력으로 JSON 한 건씩 전달합니다. 명령 구문 오류와 대화형 설정 안내는 일반 문장으로 표시합니다.

### 2.4.2에서 이전 버전으로 돌아가기

같은 Node 환경에서 `npm install -g daiso@2.4.1`을 실행하고 `daiso --version`, `daiso health`, `daiso setup status --json`을 확인하세요. 실행 중인 로컬 MCP를 다시 연결하고 `serverInfo.version`을 확인합니다. 설정 파일과 세션은 그대로 둡니다. 이전 버전의 클라이언트에는 `inquiry`, `source=zyte`, `source=deals`, `source=seoul`, `region` 등 새 옵션을 보내지 마세요. 다시 올리려면 `npm install -g daiso@2.4.2`을 실행하고 같은 항목을 확인합니다.

### 2.4.1에서 이전 버전으로 돌아가기

npm 전역 설치본을 2.4.0으로 되돌리려면 설치할 때 사용한 Node 환경에서 실행하세요. 실행 중인 MCP 클라이언트는 업데이트 후 다시 연결합니다.

```sh
npm install -g daiso@2.4.0
command -v daiso
daiso --version
daiso health
daiso setup status --json
```

`--version`이 `2.4.0`인지 확인하세요. 다른 버전이 보이면 `npm prefix -g`와 `command -v daiso`가 같은 설치 경로를 가리키는지 확인합니다. MCP의 `initialize` 응답에서 `serverInfo.version`도 확인하세요. 설정 파일과 세션은 보존합니다. 2.4.0에서는 영화관 상세 요청이 한꺼번에 전송될 수 있으므로 연속 조회를 피하세요. 2.4.1로 다시 올릴 때는 `npm install -g daiso@2.4.1`을 실행하세요.

저장소에서 직접 빌드해 사용한다면 별도 폴더에 보관한 이전 빌드로 MCP 실행 경로를 되돌리세요. 이 경우 전역 패키지를 바꿔도 MCP가 바라보는 빌드는 바뀌지 않습니다.

## 3. 복구 범위

기존 [Safari 중계](https://github.com/hmmhmmhm/daiso-mcp/blob/main/docs/oliveyoung-safari-relay.md)는 호환 Python 도우미와 별도 설치·복원 검증을 요구합니다. 로컬 CLI의 필수 구성 요소가 아닙니다. 이 절차로 공개 서비스, 운영 중계, 공용 예약 장부를 다시 가동하지 않습니다. 원본 차단이 지속되면 브라우저 인증 정보 복사나 반복 요청 없이 확인 시각, 명령, 오류 상태만 남깁니다.
