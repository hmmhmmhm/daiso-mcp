---
name: daiso-cli
description: Use the locally installed DAISO CLI or local stdio MCP for Korean and Japanese Daiso, supported convenience stores, cinemas, places, or fuel information. Choose a service-specific query and report unavailable or unverified stock honestly.
metadata:
  openclaw:
    requires:
      bins:
        - node
    homepage: https://github.com/hmmhmmhm/daiso-mcp
---

# DAISO 로컬 조회

상품, 매장, 재고, 영화관 및 유가 조회는 로컬 전환을 지원하는 설치본의 CLI를 우선 사용한다. 사용자 또는 실행 환경이 명시한 로컬 stdio MCP도 사용할 수 있다. 이 스킬은 공개 MCP 서버나 웹 조회로 자동 전환하지 않는다. 사용자가 명시한 도구·설치 제한이 있으면 따른다.

로컬 CLI는 DAISO 2.0 이상을 사용한다. `daiso --version`으로 설치된 버전을 확인한다. 저장소 작업본은 빌드 후 `node /절대/경로/dist/bin.js`로 실행하고, 확인된 설치본이 PATH에 있으면 아래의 `daiso` 예시를 사용한다. 사용할 설치본이 없거나 설치를 허용하지 않으면 실행하지 않은 조회를 성공으로 보고하지 말고 제약을 알린다. 자세한 설치와 서비스 조건은 패키지의 `docs/local-cli-migration.md`를 확인한다.

```bash
daiso products 수납박스 --json
daiso stores 강남역 --limit 5 --json
daiso inventory 1034604 --keyword 강남역 --json
daiso compare 콜라 --limit 3 --json
daiso places 강남역 --category cafe --json
daiso gs25-inventory 오감자 --storeKeyword 강남 --storeLimit 10 --json
daiso dtryx-cinemas 모모 --json
daiso dtryx-seats --cinemaCode 000067 --json
```

원하는 브랜드와 검색어를 유지한다. 다이소 상품명 재고는 상품을 검색해 ID를 고른 다음 위치를 확인한다. 위치가 없으면 사용자에게 지역이나 매장을 요청한다. 영화 날짜가 필요하고 사용자가 오늘을 뜻하면 한국 시간 기준 `YYYYMMDD`를 쓴다. 상세 명령은 [명령 맵](references/cli-command-map.md)을 확인한다.

## 결과와 제한

- 오류, HTTP 차단, 인증 만료, 수량 미확인과 실제 품절을 구분한다. 확인되지 않은 재고를 0으로 만들지 않는다. 실패하거나 미지원인 요청을 성공으로 보고하지 않는다.
- GS25 재고에는 사용자가 설정한 인증이 필요하고 로컬 세션 자동 갱신은 아직 없다. 네이버 장소, 오피넷 일반 API와 일부 좌표 변환에는 사용자 키가 필요하다. 전국 평균 유가는 키가 없으면 오피넷 공시표의 기준일을 확인한다. 인증값을 출력하거나 저장소에 넣지 않는다.
- 키가 없고 사용자가 서울시 음식점 자료 조회를 선택하면 `daiso places 강남역 --category cafe --source seoul`처럼 상호나 주소를 서울시에 보낸다. `partial=true`이면 자료별 첫 1,000건만 검토한 결과다. 인허가 정보로 현재 영업 여부를 추정하지 않는다.
- 시도별 공시는 `daiso opinet-lowest --region 서울`, `daiso opinet-around --region 서울 --lat 37.4979 --lng 127.0276`처럼 조회한다. 선택 시도와 유종별 보고 시각을 알린다. 상세 조회는 같은 시도의 검색 결과에서 얻은 지점 ID를 사용한다.
- 2.4.2부터 사용자가 Zyte 유료 조회를 선택한 경우에만 세븐일레븐 매장 검색에 `--source zyte`를 쓴다. 매장명이나 지역명을 보내며 좌표는 로컬에서만 쓴다. 인증·거절을 해결하기 위해 재고 요청을 반복하지 않는다.
- 사용자가 상품 후보와 문의할 지점을 원하면 2.4.2의 편의점·올리브영 재고 명령에 `--inquiry --storeKeyword 강남`을 쓴다. CU는 `--category 음료`처럼 분류도 지정한다. `stockChecked=false`이므로 지점별 판매나 수량을 추정하지 않는다. 올리브영은 Safari를 설정한 Mac에서 오특과 서울시 지점 후보만 확인한다.
- 올리브영 매장 후보는 `--source seoul`, Safari로 읽은 오특 상품은 `--source deals`를 사용한다. 구매 가능 매장 링크를 재고 응답으로 해석하지 않는다.
- CU와 세븐일레븐에서 `--source website`를 사용하면 공식 웹의 매장 정보를 조회한다. `services`는 화면에 표시된 항목이다. 매장별 수량이나 미표시 서비스의 이용 가능 여부를 추측하지 않는다. 이마트24의 `missingStores`는 수량 미응답이다.
- 올리브영은 `oliveyoung-products`, `oliveyoung-stores`, `oliveyoung-inventory`, `oliveyoung-today-deals`로 조회한다. `stockSource=global_search`를 지점 재고로 해석하지 않는다. 설정은 사용자가 명시적으로 선택한 범위를 유지한다. Safari 사용을 허용한 경우 상품과 픽업매장만 `--source website`를 지원하며 검색어가 브라우저 방문 기록에 남을 수 있다. 접근 제한이나 사용자 확인 화면이 나타나면 중단한다.
- 올리브영 직접 상품 조회와 CU·세븐일레븐 직접 재고 조회는 원본 접근 조건에 따라 실패할 수 있다. 운영 중계의 상태와 혼동하지 않는다. 롯데마트는 지원 종료, 일본 다이소 매장별 재고는 미지원이다.
- 원본 조회는 공유 서버의 캐시·쿼터를 거치지 않는다. 불필요한 재시도나 여러 서비스 동시 조회를 피한다. `health`는 로컬 프로그램 상태만 나타내며 실제 원본의 정상 여부를 입증하지 않는다.
- 상품 이미지는 해당 응답의 `imageUrl`만 사용한다. 웹 검색 이미지나 다른 상품 이미지로 대체하지 않는다.
- 개발자 요청 제출은 로컬 MCP와 CLI에서 지원하지 않는다. 외부 메시지를 임의로 보내지 않는다.

## 로컬 MCP

Codex 또는 Claude Code에서는 각각 `daiso codex`, `daiso claude`로 별도 `daiso-local` 등록 명령을 출력할 수 있다. 실행 전 이름 충돌을 확인한다. 사용자 설정을 바꾸는 `--exec`는 사용자가 실제 등록을 요청한 경우에만 실행한다. 사용자가 MCP 연결을 원하고 클라이언트가 stdio를 지원하면 확인된 작업본으로 `node /절대/경로/dist/bin.js mcp --stdio`를 설정한다. 로컬 도구는 9개이며 개발자 요청 제출은 포함하지 않는다. 인증과 키는 사용자 환경에서 안전하게 설정한다. MCP나 셸을 사용할 수 없으면 실제 제약을 보고한다.
