# 로컬 CLI와 MCP 복구 절차

2026-12-19 기준 개발본에서 확인하는 절차입니다. 공개 원격 MCP는 종료됐습니다. npm 2.2.0에는 아래의 서비스별 설정 명령이 없으므로 저장소에서 `npm run build`를 실행한 뒤 아래 예시의 `daiso`를 `node dist/bin.js`로 바꿔 실행하세요.

## 1. 실행 경로와 인증 확인

```sh
which daiso
daiso --version
daiso health
daiso setup status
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

확인 실패 시 기존 파일은 유지합니다. 설정을 되돌리려면 해당 파일만 비공개 위치로 옮기고 이전 설정을 복원하세요. GS 세션 원본과 Zyte 키, 다른 서비스 설정을 삭제하지 마세요. MCP는 설정 변경 뒤 재시작합니다.

## 2. 같은 입력으로 CLI와 MCP 비교

| 상황 | 재현 명령 | 복구 및 판정 기준 |
|---|---|---|
| 올리브영 직접 요청 실패 | `daiso get /api/oliveyoung/products --keyword 선크림 --size 1 --json` | 403이면 재시도를 멈추고 공식 앱에서 확인합니다. 상품, 매장, 재고, 오특은 개별 검사합니다. 이전 중계의 준비 상태만으로 정상 판정하지 않습니다. |
| 세븐일레븐 상품만 성공 | `daiso seveneleven-stores 강남 --limit 1 --json` | 403이면 매장과 재고는 미확인입니다. 공식 앱에서 확인합니다. 인기 검색어가 비어 있으면 `available`과 `reason`을 확인합니다. |
| CU 좌표 연결 시간 초과 | `daiso cu-stores 강남 --limit 2 --json` | 매장명 조회는 별도 웹 경로입니다. 좌표 검색과 재고가 복구됐다는 뜻은 아닙니다. `daiso cu-inventory 커피 --storeKeyword 강남 --json`으로 재고를 따로 확인합니다. |
| 이마트24 재고 403 | `daiso get /api/emart24/inventory --keyword 커피 --storeKeyword 강남 --storeLimit 10 --json` | 잠시 뒤 동일 조건으로 한 번 비교합니다. 상품 PLU와 점포 번호가 맞는지 확인하고 수량 0, null, 응답 누락을 구별합니다. |
| GS25 인증 오류 | `daiso gs25-inventory 콜라 --lat 37.4979 --lng 127.0276 --storeLimit 1 --json` | 세션 만료 시 정상 로그인으로 갱신합니다. 선택한 상품 코드와 점포별 수량을 확인합니다. 기존 운영 중계 세션을 자동으로 가져오지 않습니다. |
| CGV 위치 검색 | `daiso cgv-theaters 강남 --json` | 카카오 키가 없어도 공식 지점명이 한 곳에 정확히 일치하면 그 지점을 반환합니다. 거리는 null입니다. 좌표와 주변 검색에는 카카오 키가 필요합니다. |
| CGV 시간표 | `daiso cgv-timetable 강남 --json` | 선택된 지점 코드와 회차별 극장 코드가 일치해야 합니다. 임의의 전국 첫 지점으로 바꾸지 않습니다. |
| 네이버와 오피넷 | `daiso places 강남역 --category cafe --json`, `daiso opinet-average --json` | 인증 설정 후 장소명과 유종별 가격을 확인합니다. 평균 유가와 주변·최저가·상세 조회는 각각 검사합니다. |

MCP에서는 상품과 매장, 재고를 각각 `search_products`, `find_stores`, `check_inventory`로 조회합니다. CGV는 `find_places`와 `get_showtimes`에 `service=cgv`를 전달합니다. 응답의 `isError`, 요청한 지점과 상품 코드, 실제 수량을 함께 확인하세요. 접근 거부나 타임아웃은 재고 0개로 집계하지 않습니다.

## 3. 복구 범위

기존 [Safari 중계](oliveyoung-safari-relay.md)는 호환 Python 도우미와 별도 설치·복원 검증을 요구합니다. 로컬 CLI의 필수 구성 요소가 아닙니다. 이 절차로 공개 서비스, 운영 중계, 공용 예약 장부를 다시 가동하지 않습니다. 원본 차단이 지속되면 브라우저 인증 정보 복사나 반복 요청 없이 확인 시각, 명령, 오류 상태만 남깁니다.
