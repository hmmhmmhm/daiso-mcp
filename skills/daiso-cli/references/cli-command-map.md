# 로컬 CLI 명령 맵

확인된 로컬 전환 빌드를 `daiso`로 실행한다고 가정한다. 공개된 이전 npm 패키지의 동작은 보장하지 않는다. `--json`은 구조화된 응답을 반환한다. 공백이 포함된 값은 셸에서 따옴표로 감싼다. 오류나 수량 미확인을 품절로 바꾸지 않는다.

## 실행과 설정

```bash
daiso --version
daiso health
daiso setup status --json
```

2.3.0부터 제공하는 `setup status`는 설정 출처만 확인한다. 원본에 연결하지 않으며 키와 파일 경로를 출력하지 않는다. 키나 세션을 채팅으로 받지 않는다. 사용자가 직접 설정할 때는 터미널에서 `daiso`를 열고 5번을 선택하면 된다. npm 2.2.0에는 이 메뉴와 `setup status`가 없다.

## 상품과 재고

```bash
daiso products 수납박스 --json
daiso product 1034604 --json
daiso stores 강남역 --limit 10 --json
daiso inventory 1034604 --keyword 강남역 --json
daiso inventory --name 수납박스 --keyword 강남역 --productLimit 5 --json
daiso display-location 1034604 04515 --json
daiso jp-products 収納 --json
daiso jp-stores 東京 --json
daiso compare 콜라 --limit 3 --json
```

일본은 매장별 재고를 지원하지 않는다. 가격 비교 결과는 후보이며 실제 매장 재고나 행사 가격을 보장하지 않는다.

## 편의점과 올리브영

```bash
daiso cu-stores 강남 --json
daiso cu-inventory 과자 --storeKeyword 강남 --json
daiso gs25-products 콜라 --limit 20 --json
daiso gs25-stores 강남 --limit 10 --json
daiso gs25-inventory 오감자 --storeKeyword 강남 --storeLimit 10 --json
daiso gs25-inventory --itemCode 8801094017200 --lat 37.4981 --lng 127.0276 --json
daiso seveneleven-products 삼각김밥 --size 20 --json
daiso seveneleven-stores "안산 중앙역" --limit 10 --json
daiso seveneleven-inventory 핫식스 --storeKeyword "안산 중앙역" --storeLimit 10 --json
daiso emart24-products 커피 --pageSize 10 --json
daiso emart24-inventory 커피 --storeKeyword 강남 --storeLimit 10 --json
daiso emart24-inventory 8800244010504 --bizNoArr 28339,05015 --json
daiso get /api/oliveyoung/products --keyword 선크림 --json
```

직접 원본 연결이 실패할 수 있다. GS25 재고 인증과 이 작업본의 실제 확인 결과는 `docs/local-cli-migration.md`를 참고한다.

### 2.4.2의 추가 조회

`--inquiry`는 상품과 지점을 각각 찾는다. 취급 여부와 수량은 확인하지 않는다. CU 상품안내의 분류는 간편식사, 즉석조리, 과자류, 아이스크림, 식품, 음료, 생활용품 중 하나다. 올리브영 오특을 읽으려면 사용자가 macOS Safari 방식을 선택해야 한다.

```bash
daiso cu-inventory 커피 --inquiry --category 음료 --storeKeyword 강남역 --json
daiso gs25-inventory 오감자 --inquiry --storeKeyword 강남 --json
daiso emart24-inventory 커피 --inquiry --storeKeyword 강남 --json
daiso seveneleven-inventory 핫식스 --inquiry --storeKeyword 강남 --json
daiso oliveyoung-inventory 선크림 --inquiry --storeKeyword 강남 --json
daiso oliveyoung-products 선크림 --source deals --size 3 --json
daiso oliveyoung-stores 강남 --source seoul --limit 2 --json
daiso seveneleven-stores 강남 --source website --lat 37.4979 --lng 127.0276 --limit 2 --json
```

세븐일레븐 매장에서 사용자가 유료 조회를 선택한 경우에만 `--source website`를 `--source zyte`로 바꾼다. 지정한 지점명이나 지역명을 Zyte로 전송한다. 인기 검색어가 비었을 때 기획전은 `daiso seveneleven-catalog --limit 3`으로 따로 확인한다.

## 영화관

```bash
daiso cgv-theaters 강남 --limit 10 --json
daiso cgv-movies --playDate '<YYYYMMDD>' --theaterCode '<theaterCode>' --json
daiso cgv-timetable --playDate '<YYYYMMDD>' --theaterCode '<theaterCode>' --json
daiso megabox-theaters 강남 --json
daiso megabox-seats --theaterId '<theaterId>' --movieId '<movieId>' --playDate '<YYYYMMDD>' --json
daiso lottecinema-theaters 잠실 --json
daiso lottecinema-seats --theaterId '<theaterId>' --movieId '<movieId>' --playDate '<YYYYMMDD>' --json
daiso dtryx-cinemas 모모 --json
daiso dtryx-movies --cinemaCode 000067 --json
daiso dtryx-seats --cinemaCode 000067 --json
```

따옴표 안의 꺾쇠 표시는 실제 값으로 바꾼다. 날짜가 오늘이면 한국 시간으로 계산한다. 디트릭스 좌석 전용 명령은 극장 하나의 코드를 요구한다. 원본 응답의 `failedCinemas`와 미확인 좌석은 그대로 보고한다.

## 장소와 유가

```bash
daiso places 강남역 --category cafe --json
daiso places 성수동 --keyword 브런치 --json
daiso opinet-average --json
daiso opinet-lowest --fuelCode B027 --count 5 --json
daiso opinet-around 강남역 --radiusMeters 1000 --json
daiso opinet-station '<stationId>' --json
```

네이버 장소와 오피넷에는 사용자 키가 필요하다. 위치명 좌표 변환에 별도 키가 필요할 수 있다. `daiso help <command>`로 자세한 옵션을 확인한다.
