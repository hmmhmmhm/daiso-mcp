/** CLI 도움말 정의 */

export type CommandName =
  | 'setup'
  | 'jp-products'
  | 'jp-product'
  | 'jp-stores'
  | 'help'
  | 'version'
  | 'mcp'
  | 'url'
  | 'health'
  | 'claude'
  | 'codex'
  | 'get'
  | 'products'
  | 'product'
  | 'stores'
  | 'inventory'
  | 'display-location'
  | 'compare'
  | 'places'
  | 'cu-stores'
  | 'cu-inventory'
  | 'opinet-average'
  | 'opinet-lowest'
  | 'opinet-around'
  | 'opinet-station'
  | 'dtryx-cinemas'
  | 'dtryx-movies'
  | 'dtryx-seats'
  | 'cgv-theaters'
  | 'cgv-movies'
  | 'cgv-timetable'
  | 'lottecinema-theaters'
  | 'lottecinema-movies'
  | 'lottecinema-seats'
  | 'megabox-theaters'
  | 'megabox-movies'
  | 'megabox-seats'
  | 'lottemart-stores'
  | 'lottemart-products'
  | 'emart24-stores'
  | 'emart24-products'
  | 'emart24-inventory'
  | 'gs25-stores'
  | 'gs25-products'
  | 'gs25-inventory'
  | 'seveneleven-products'
  | 'seveneleven-stores'
  | 'seveneleven-inventory'
  | 'seveneleven-popwords'
  | 'seveneleven-catalog';

export const COMMAND_LIST: CommandName[] = [
  'setup',
  'jp-products',
  'jp-product',
  'jp-stores',
  'help',
  'version',
  'mcp',
  'url',
  'health',
  'claude',
  'codex',
  'get',
  'products',
  'product',
  'stores',
  'inventory',
  'display-location',
  'compare',
  'places',
  'cu-stores',
  'cu-inventory',
  'opinet-average',
  'opinet-lowest',
  'opinet-around',
  'opinet-station',
  'dtryx-cinemas',
  'dtryx-movies',
  'dtryx-seats',
  'cgv-theaters',
  'cgv-movies',
  'cgv-timetable',
  'lottecinema-theaters',
  'lottecinema-movies',
  'lottecinema-seats',
  'megabox-theaters',
  'megabox-movies',
  'megabox-seats',
  'emart24-stores',
  'emart24-products',
  'emart24-inventory',
  'gs25-stores',
  'gs25-products',
  'gs25-inventory',
  'seveneleven-products',
  'seveneleven-stores',
  'seveneleven-inventory',
  'seveneleven-popwords',
  'seveneleven-catalog',
];

export const COMMAND_SUMMARY: Record<CommandName, string> = {
  setup: 'Zyte 및 서비스별 인증 설정과 상태 확인',
  'jp-products': '일본 다이소 온라인 상품 검색 (JPY)',
  'jp-product': '일본 다이소 온라인 상품 상세',
  'jp-stores': '일본 다이소 매장 검색 (재고 미지원)',
  help: '도움말 출력',
  version: 'CLI 버전 출력',
  mcp: '로컬 MCP 서버 실행',
  url: '로컬 MCP 실행 방법 출력',
  health: '로컬 실행 준비 상태 확인',
  claude: 'Claude Code MCP 등록 명령 출력/실행',
  codex: 'Codex MCP 등록 명령 출력/실행',
  get: '임의 API 경로 GET 호출',
  products: '다이소 제품 검색',
  product: '다이소 제품 상세 조회',
  stores: '다이소 매장 검색',
  inventory: '다이소 재고 조회',
  'display-location': '다이소 진열 위치 조회',
  compare: '키 없는 통합 상품 가격 후보 비교',
  places: '음식점/카페 등 주변 장소 검색',
  'cu-stores': 'CU 매장 검색',
  'cu-inventory': 'CU 재고 조회',
  'opinet-average': '오피넷 전국 평균 유가',
  'opinet-lowest': '오피넷 최저가 주유소',
  'opinet-around': '오피넷 주변 주유소',
  'opinet-station': '오피넷 주유소 상세',
  'dtryx-cinemas': '디트릭스 극장 검색',
  'dtryx-movies': '디트릭스 상영 영화 조회',
  'dtryx-seats': '디트릭스 잔여 좌석 조회',
  'cgv-theaters': 'CGV 극장 검색',
  'cgv-movies': 'CGV 영화 검색',
  'cgv-timetable': 'CGV 시간표 조회',
  'lottecinema-theaters': '롯데시네마 주변 지점 조회',
  'lottecinema-movies': '롯데시네마 영화/회차 조회',
  'lottecinema-seats': '롯데시네마 잔여 좌석 조회',
  'megabox-theaters': '메가박스 주변 지점 조회',
  'megabox-movies': '메가박스 영화/회차 조회',
  'megabox-seats': '메가박스 잔여 좌석 조회',
  'lottemart-stores': '롯데마트 매장 검색',
  'lottemart-products': '롯데마트 상품 검색',
  'emart24-stores': '이마트24 매장 검색',
  'emart24-products': '이마트24 상품 검색',
  'emart24-inventory': '이마트24 재고 조회',
  'gs25-stores': 'GS25 매장 검색',
  'gs25-products': 'GS25 상품 검색',
  'gs25-inventory': 'GS25 재고 조회',
  'seveneleven-products': '세븐일레븐 상품 검색',
  'seveneleven-stores': '세븐일레븐 매장 검색',
  'seveneleven-inventory': '세븐일레븐 재고 조회',
  'seveneleven-popwords': '세븐일레븐 인기 검색어 조회',
  'seveneleven-catalog': '세븐일레븐 카탈로그 스냅샷 조회',
};

export const COMMAND_DETAIL: Record<CommandName, string[]> = {
  setup: ['사용법: daiso setup [status|zyte|kakao|naver|opinet|gs25]', 'status [--json]은 설정 여부만 확인하며 원본을 호출하지 않습니다. kakao는 CGV 주변 검색, naver는 장소, opinet은 유가, gs25는 재고 세션 파일을 설정합니다.', 'Zyte 키를 선택적으로 설정하고 연결을 확인합니다. 상품 검색에 비용이 발생할 수 있습니다.'],
  codex: ['사용법: daiso codex [--exec] (daiso-local 등록 명령 출력 또는 실행)'],
  'opinet-average': ['사용법: daiso opinet-average [--json]'],
  'opinet-lowest': ['사용법: daiso opinet-lowest [--fuelCode 코드] [--areaCode 코드] [--count N] [--json]'],
  'opinet-around': ['사용법: daiso opinet-around <위치명> | --lat 위도 --lng 경도 | --x X --y Y [--radiusMeters N] [--fuelCode 코드] [--sort price|distance] [--json]'],
  'opinet-station': ['사용법: daiso opinet-station <주유소ID> [--json]'],
  'dtryx-cinemas': ['사용법: daiso dtryx-cinemas [keyword] [--region 값] [--brandCode 값] [--limit N] [--json]'],
  'dtryx-movies': ['사용법: daiso dtryx-movies [keyword] [--cinemaCode 코드] [--brandCode 값] [--includePlayDates 값] [--timeoutMs N] [--json]'],
  'dtryx-seats': ['사용법: daiso dtryx-seats --cinemaCode 코드 [--playDate YYYYMMDD] [--movieName 이름] [--limit N] [--timeoutMs N] [--json]'],
  mcp: [
    '명령: mcp',
    '설명: 로컬 MCP 서버를 표준 입출력으로 실행합니다.',
    '사용법: daiso mcp [--stdio]',
  ],
  help: [
    '명령: help',
    '설명: 전체 도움말 또는 특정 명령 상세 도움말을 출력합니다.',
    '사용법: daiso help [command]',
    '예시: daiso help products',
  ],
  version: ['명령: version', '설명: 설치된 daiso CLI 버전을 출력합니다.', '사용법: daiso version'],
  url: [
    '명령: url',
    '설명: 로컬 MCP 실행 방법을 출력합니다.',
    '사용법: daiso url',
    '출력 예시: daiso mcp --stdio',
  ],
  health: [
    '명령: health',
    '설명: 로컬 실행 준비 상태를 확인합니다. 원본 서비스 연결은 확인하지 않습니다.',
    '사용법: daiso health [--json]',
    '출력: status, mode, upstreamChecked, checkedAt(JSON)',
  ],
  claude: [
    '명령: claude',
    '설명: 현재 Node와 이 작업본 경로를 사용하는 Claude Code MCP 등록 명령을 출력하거나 실행합니다.',
    '사용법: daiso claude [--exec]',
    '옵션: --exec 실제 claude 명령 실행',
    '출력 명령은 POSIX 셸 기준이며 --exec는 셸을 거치지 않습니다.',
    '예시: daiso claude --exec',
  ],
  get: [
    '명령: get',
    '설명: 임의 API 경로를 GET으로 호출합니다.',
    '사용법: daiso get <path|url> [--queryKey value ...] [--json]',
    '필수: <path|url>',
    '옵션: --json 원본 JSON 출력',
    '예시: daiso get /api/cgv/movies --playDate 20260307 --theaterCode 0056',
  ],
  'jp-products': ['사용법: daiso jp-products <일본어 검색어> [--page N] [--json]', '예시: daiso jp-products ボウル', '일본 온라인몰 상품과 JPY 가격입니다. 매장 재고는 지원하지 않습니다.'],
  'jp-product': ['사용법: daiso jp-product <13자리 상품 ID> [--json]', '예시: daiso jp-product 4550746075917', 'onlineAvailable은 온라인 판매 가능 여부이며 매장 재고가 아닙니다.'],
  'jp-stores': ['사용법: daiso jp-stores <일본어 지역·매장명> [--page N] [--json]', '예시: daiso jp-stores 渋谷', '일본 공식 매장 검색 결과이며 매장 재고는 지원하지 않습니다.'],
  products: [
    '명령: products',
    '설명: 다이소 제품 검색 API를 호출합니다.',
    '사용법: daiso products <query> [--page N] [--pageSize N] [--json]',
    '필수: <query>',
    '옵션: --page, --pageSize, --json',
    '예시: daiso products 수납박스 --page 1 --pageSize 30',
  ],
  product: [
    '명령: product',
    '설명: 다이소 제품 상세 API를 호출합니다.',
    '사용법: daiso product <productId> [--json]',
    '필수: <productId>',
    '옵션: --json',
    '예시: daiso product 1034604',
  ],
  stores: [
    '명령: stores',
    '설명: 다이소 매장 검색 API를 호출합니다.',
    '사용법: daiso stores [keyword] [--sido 값] [--gugun 값] [--dong 값] [--limit N] [--json]',
    '필수: keyword 또는 --sido',
    '옵션: --keyword, --sido, --gugun, --dong, --limit, --json',
    '예시: daiso stores 강남역',
    '예시: daiso stores --sido 서울 --gugun 강남구',
  ],
  inventory: [
    '명령: inventory',
    '설명: 다이소 재고를 확인합니다. --name은 후보 중 한 상품만 선택합니다. Zyte 설정 시 상품 검색 비용이 발생할 수 있습니다.',
    '사용법: daiso inventory <productId> [--keyword 값] [--lat 값] [--lng 값] [--page N] [--pageSize N] [--json]',
    '사용법: daiso inventory --name 수납박스 --keyword 강남역 [--productLimit N] [--json]',
    '옵션: --keyword, --lat, --lng, --page, --pageSize, --json',
    '예시: daiso inventory 1034604 --keyword 강남역',
  ],
  'display-location': [
    '명령: display-location',
    '설명: 다이소 매장 내 상품 진열 위치 API를 호출합니다.',
    '사용법: daiso display-location <productId> <storeCode> [--json]',
    '필수: <productId>, <storeCode>',
    '옵션: --json',
    '예시: daiso display-location 1034604 04515',
  ],
  compare: [
    '명령: compare',
    '설명: 새 외부 키 없이 다이소, GS25, 세븐일레븐, 이마트24 상품 검색을 묶어 가격 후보를 비교합니다.',
    '사용법: daiso compare <keyword> [--services daiso,gs25,seveneleven,emart24] [--limit N] [--json]',
    '필수: <keyword>',
    '옵션: --services, --limit, --json',
    '예시: daiso compare 콜라 --limit 3',
    '예시: daiso compare 컵라면 --services seveneleven,emart24 --json',
  ],
  places: [
    '명령: places',
    '설명: 네이버 지역 검색으로 음식점, 카페, 디저트 가게 등 주변 장소를 검색합니다.',
    '사용법: daiso places <location> [--category cafe|restaurant|food|dessert|all] [--keyword 검색어] [--limit N] [--json]',
    '필수: <location> 또는 --keyword',
    '옵션: --category, --keyword, --limit, --start, --sort, --json',
    '예시: daiso places 강남역 --category cafe --limit 5',
    '예시: daiso places 성수동 --keyword 브런치 --limit 5',
  ],
  'cu-stores': [
    '명령: cu-stores',
    '설명: CU 매장 검색 API를 호출합니다.',
    '사용법: daiso cu-stores [keyword] [--lat 값] [--lng 값] [--limit N] [--json]',
    '옵션: --keyword, --lat, --lng, --limit, --json',
    '예시: daiso cu-stores 강남',
    '예시: daiso cu-stores --lat 37.498 --lng 127.027 --limit 10',
  ],
  'cu-inventory': [
    '명령: cu-inventory',
    '설명: 매장명을 지정하지 않으면 서울 기본 위치를 사용합니다. --storeLimit 0은 매장 조회를 생략합니다.',
    '사용법: daiso cu-inventory <keyword> [--storeKeyword 값] [--lat 값] [--lng 값] [--size N] [--offset N] [--json]',
    '필수: <keyword>',
    '옵션: --storeKeyword, --lat, --lng, --size, --offset, --searchSort, --storeLimit, --json',
    '예시: daiso cu-inventory 과자',
    '예시: daiso cu-inventory 컵라면 --storeKeyword 강남 --size 10',
  ],
  'cgv-theaters': [
    '명령: cgv-theaters',
    '설명: CGV 극장 검색 API를 호출합니다.',
    '사용법: daiso cgv-theaters [keyword] [--regionCode 값] [--playDate YYYYMMDD] [--lat 값] [--lng 값] [--limit N] [--json]',
    '옵션: --keyword, --regionCode, --playDate, --lat, --lng, --limit, --json',
    '예시: daiso cgv-theaters 강남 --limit 5',
    '예시: daiso cgv-theaters --regionCode 01 --playDate 20260304',
  ],
  'cgv-movies': [
    '명령: cgv-movies',
    '설명: CGV 영화 검색 API를 호출합니다.',
    '사용법: daiso cgv-movies [keyword] [--playDate YYYYMMDD] [--theaterCode 값] [--movieCode 값] [--lat 값] [--lng 값] [--json]',
    '옵션: --keyword, --playDate, --theaterCode, --movieCode, --lat, --lng, --json',
    '예시: daiso cgv-movies 강남 --playDate 20260304',
    '예시: daiso cgv-movies --playDate 20260304 --theaterCode 0056',
  ],
  'cgv-timetable': [
    '명령: cgv-timetable',
    '설명: CGV 시간표 API를 호출합니다.',
    '사용법: daiso cgv-timetable [keyword] [--playDate YYYYMMDD] [--theaterCode 값] [--movieCode 값] [--lat 값] [--lng 값] [--json]',
    '옵션: --keyword, --playDate, --theaterCode, --movieCode, --lat, --lng, --json',
    '예시: daiso cgv-timetable 강남 --playDate 20260304',
    '예시: daiso cgv-timetable --playDate 20260304 --theaterCode 0056',
  ],
  'lottecinema-theaters': [
    '명령: lottecinema-theaters',
    '설명: 롯데시네마 주변 지점 API를 호출합니다.',
    '사용법: daiso lottecinema-theaters [keyword] [--lat 값] [--lng 값] [--playDate YYYYMMDD] [--limit N] [--json]',
    '옵션: --keyword, --lat, --lng, --playDate, --limit, --json',
    '예시: daiso lottecinema-theaters 잠실 --limit 5',
    '예시: daiso lottecinema-theaters --keyword "안산 중앙역" --limit 5',
  ],
  'lottecinema-movies': [
    '명령: lottecinema-movies',
    '설명: 롯데시네마 영화/회차 API를 호출합니다.',
    '사용법: daiso lottecinema-movies [keyword] [--playDate YYYYMMDD] [--theaterId 값] [--movieId 값] [--lat 값] [--lng 값] [--json]',
    '옵션: --playDate, --theaterId, --movieId, --keyword, --lat, --lng, --json',
    '예시: daiso lottecinema-movies 잠실 --playDate 20260310',
    '예시: daiso lottecinema-movies --playDate 20260310 --keyword "안산 중앙역"',
  ],
  'lottecinema-seats': [
    '명령: lottecinema-seats',
    '설명: 롯데시네마 잔여 좌석 API를 호출합니다.',
    '사용법: daiso lottecinema-seats [keyword] [--playDate YYYYMMDD] [--theaterId 값] [--movieId 값] [--lat 값] [--lng 값] [--limit N] [--json]',
    '옵션: --playDate, --theaterId, --movieId, --keyword, --lat, --lng, --limit, --json',
    '예시: daiso lottecinema-seats 잠실 --playDate 20260310 --movieId 23816',
    '예시: daiso lottecinema-seats --playDate 20260310 --keyword "안산 중앙역" --movieId 23816',
  ],
  'megabox-theaters': [
    '명령: megabox-theaters',
    '설명: 메가박스 주변 지점 API를 호출합니다.',
    '사용법: daiso megabox-theaters [keyword] [--lat 값] [--lng 값] [--playDate YYYYMMDD] [--areaCode 값] [--limit N] [--json]',
    '옵션: --keyword, --lat, --lng, --playDate, --areaCode, --limit, --json',
    '예시: daiso megabox-theaters 강남 --limit 5',
    '예시: daiso megabox-theaters --keyword "코엑스" --limit 5',
  ],
  'megabox-movies': [
    '명령: megabox-movies',
    '설명: 메가박스 영화/회차 API를 호출합니다.',
    '사용법: daiso megabox-movies [keyword] [--playDate YYYYMMDD] [--theaterId 값] [--movieId 값] [--areaCode 값] [--lat 값] [--lng 값] [--json]',
    '옵션: --playDate, --theaterId, --movieId, --keyword, --areaCode, --lat, --lng, --json',
    '예시: daiso megabox-movies 강남 --playDate 20260310',
    '예시: daiso megabox-movies --playDate 20260310 --keyword "코엑스"',
  ],
  'megabox-seats': [
    '명령: megabox-seats',
    '설명: 메가박스 잔여 좌석 API를 호출합니다.',
    '사용법: daiso megabox-seats [keyword] [--playDate YYYYMMDD] [--theaterId 값] [--movieId 값] [--areaCode 값] [--lat 값] [--lng 값] [--limit N] [--json]',
    '옵션: --playDate, --theaterId, --movieId, --keyword, --areaCode, --lat, --lng, --limit, --json',
    '예시: daiso megabox-seats 강남 --playDate 20260310 --movieId 23816',
    '예시: daiso megabox-seats --playDate 20260310 --keyword "코엑스" --movieId 23816',
  ],
  'lottemart-stores': ['롯데마트 서비스 지원이 종료되었습니다.'],
  'lottemart-products': ['롯데마트 서비스 지원이 종료되었습니다.'],
  'emart24-stores': [
    '명령: emart24-stores',
    '설명: 이마트24 매장 검색 API를 호출합니다.',
    '사용법: daiso emart24-stores [keyword] [--area1 값] [--area2 값] [--lat 값] [--lng 값] [--service24h true|false] [--limit N] [--json]',
    '옵션: --keyword, --area1, --area2, --lat, --lng, --service24h, --limit, --json',
    '예시: daiso emart24-stores 강남',
    '예시: daiso emart24-stores --area1 서울특별시 --area2 강남구 --service24h true',
  ],
  'emart24-products': [
    '명령: emart24-products',
    '설명: 이마트24 상품 검색 API를 호출합니다.',
    '사용법: daiso emart24-products <keyword> [--page N] [--pageSize N] [--sortType 값] [--saleProductYn Y|N] [--json]',
    '필수: <keyword>',
    '옵션: --page, --pageSize, --sortType, --saleProductYn, --json',
    '예시: daiso emart24-products 두바이',
    '예시: daiso emart24-products 도시락 --page 2 --pageSize 20',
  ],
  'emart24-inventory': [
    '명령: emart24-inventory',
    '설명: 상품과 매장을 지정해 확인된 수량과 미확인 매장을 구분합니다.',
    '사용법: daiso emart24-inventory <상품명 또는 PLU 코드> --storeKeyword 매장명 [--storeLimit N] [--json]',
    '상품: 숫자로만 입력하면 PLU 코드로 조회합니다. 숫자 상품명은 --keyword로 지정하세요.',
    '매장: --bizNoArr 코드1,코드2 또는 --storeKeyword, --area1, --area2, --lat과 --lng. --service24h true로 24시간 매장만 검색합니다.',
    '예시: daiso emart24-inventory 커피 --storeKeyword 강남',
    '예시: daiso emart24-inventory 8800244010504 --bizNoArr 28339,05015',
  ],
  'gs25-stores': [
    '명령: gs25-stores',
    '설명: GS25 매장 검색 API를 호출합니다.',
    '사용법: daiso gs25-stores [keyword] [--lat 값] [--lng 값] [--limit N] [--json]',
    '옵션: --keyword, --lat, --lng, --serviceCode, --limit, --json',
    '예시: daiso gs25-stores 강남',
    '예시: daiso gs25-stores --lat 37.4982 --lng 127.0276 --limit 10',
  ],
  'gs25-products': [
    '명령: gs25-products',
    '설명: GS25 상품 키워드 검색 API를 호출합니다.',
    '사용법: daiso gs25-products <keyword> [--limit N] [--json]',
    '필수: <keyword>',
    '옵션: --serviceCode, --limit, --json',
    '예시: daiso gs25-products 오감자',
  ],
  'gs25-inventory': [
    '명령: gs25-inventory',
    '설명: GS25 재고 검색 API를 호출합니다.',
    '사용법: daiso gs25-inventory [keyword] [--itemCode 값] [--storeKeyword 값] [--lat 값] [--lng 값] [--storeLimit N] [--json]',
    '필수: <keyword> 또는 --itemCode',
    '옵션: --itemCode, --storeKeyword, --lat, --lng, --serviceCode, --storeLimit, --json',
    '예시: daiso gs25-inventory 오감자 --storeKeyword 강남',
  ],
  'seveneleven-products': [
    '명령: seveneleven-products',
    '설명: 세븐일레븐 상품 검색 API를 호출합니다.',
    '사용법: daiso seveneleven-products <query> [--page N] [--size N] [--sort 값] [--json]',
    '필수: <query>',
    '옵션: --page, --size, --sort, --json',
    '예시: daiso seveneleven-products 삼각김밥 --size 20',
  ],
  'seveneleven-stores': [
    '명령: seveneleven-stores',
    '설명: 세븐일레븐 매장 검색 API를 호출합니다.',
    '사용법: daiso seveneleven-stores <keyword> [--limit N] [--json]',
    '필수: <keyword>',
    '옵션: --limit, --json',
    '예시: daiso seveneleven-stores 안산 중앙역 --limit 10',
  ],
  'seveneleven-inventory': [
    '명령: seveneleven-inventory',
    '설명: 세븐일레븐 재고 API를 호출합니다.',
    '사용법: daiso seveneleven-inventory <keyword> [--storeKeyword 값] [--storeLimit N] [--page N] [--size N] [--json]',
    '필수: <keyword>',
    '옵션: --keyword, --storeKeyword, --storeLimit, --page, --size, --json',
    '예시: daiso seveneleven-inventory 핫식스 --storeKeyword "안산 중앙역" --storeLimit 10',
  ],
  'seveneleven-popwords': [
    '명령: seveneleven-popwords',
    '설명: 세븐일레븐 인기 검색어 API를 호출합니다.',
    '사용법: daiso seveneleven-popwords [--label 값] [--json]',
    '옵션: --label, --json',
    '예시: daiso seveneleven-popwords --label home',
  ],
  'seveneleven-catalog': [
    '명령: seveneleven-catalog',
    '설명: 세븐일레븐 카탈로그 스냅샷 API를 호출합니다.',
    '사용법: daiso seveneleven-catalog [--includeIssues true|false] [--includeExhibition true|false] [--limit N] [--json]',
    '옵션: --includeIssues, --includeExhibition, --limit, --json',
    '예시: daiso seveneleven-catalog --includeIssues true --includeExhibition true --limit 10',
  ],
};
