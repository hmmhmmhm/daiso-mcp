import { afterEach, expect, it, vi } from 'vitest';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { localOpinetStations } from '../../src/local/opinetRegion.js';
import { parseOpinetPage } from '../../src/local/opinetPage.js';
import { createOpinetService } from '../../src/services/opinet/index.js';
import {
  fetchOpinetLowestStations,
  fetchOpinetStationDetail,
  fetchOpinetStationsAround,
} from '../../src/services/opinet/client.js';

const region = '서울특별시';
const local = { localStations: localOpinetStations, region };
const point = { x: 300000, y: 550000 };
const url = 'https://www.opinet.co.kr/searRgSelect.do';
const dates = '2026-12-21 13:05:17';

function marker(i: number, price: string, x: number, lpg: boolean) {
  const id = (lpg ? 'A001000' : 'A000000') + i;
  const row: Record<string, string> = {
    B027_P: lpg ? '' : price,
    D047_P: '99999',
    B034_P: '',
    C004_P: '',
    K015_P: lpg ? price : '',
    B027_DT: dates,
    K015_DT: dates,
    OS_NM: '예시&amp;주유소',
    POLL_DIV_CD: 'GSC',
    POLL_DIV_NM: '테스트',
    GIS_X_COOR: String(x),
    GIS_Y_COOR: '550000.0000',
    RD_ADDR: '서울 예시구 길 12',
    PHN_NO: i === 0 ? '02-0000-0000' : '',
    CWSH_YN: 'Y',
    MAINT_YN: 'N',
    UNI_ID: id,
    LPG_YN: lpg ? 'Y' : '',
    VLT_YN: i === 4 ? 'Y' : i ? 'N' : ' ',
    BIZ_NO: 'private',
    DISC_IF_CONTS: 'unrelated',
  };
  return (
    Object.entries(row)
      .map(([key, value]) => `var ${key} = "${value}";`)
      .join('\n') + `\nvar inx = '${i}';\nlisti+=1;`
  );
}

function page(lpg = false) {
  return [
    '<html>',
    marker(0, '1750', 300500, lpg),
    marker(1, '1800', 300250, lpg),
    marker(2, '1750', 300600, lpg),
    marker(3, '99999', 300099, lpg),
    marker(4, '1000', 300050, lpg),
    marker(5, '1801', 300250, lpg),
    `<input name="BTN_DIV" type="hidden" value="${lpg ? 'lpg_btn' : 'os_btn'}"/>`,
    `<input name="SIDO_NM" value="${region}"/><input name="SIGUNGU_NM" value="ALL"/>`,
    '</html>',
  ].join('\n');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function serve() {
  const fetch = vi.fn(
    async (_: string, init: { body: URLSearchParams }) =>
      new Response(page(init.body.get('LPG_YN') === 'Y')),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('공시의 날짜, 가격, 시설, 미공시와 위반 표시를 구별하고 불필요한 필드를 내보내지 않는다', () => {
  const rows = parseOpinetPage(page(), region, false);
  expect(rows).toHaveLength(5);
  expect(rows[0]).toMatchObject({
    name: '예시&주유소',
    hasMaintenance: false,
    hasCarWash: true,
    phone: '02-0000-0000',
    prices: [{ productCode: 'B027', price: 1750, tradeDate: '20261221', tradeTime: '130517' }],
  });
  expect(rows[1].phone).toBeUndefined();
  expect(rows[1].hasConvenienceStore).toBeUndefined();
  expect(rows[3].prices).toEqual([]);
  expect(JSON.stringify(rows)).not.toMatch(/unrelated|private|BIZ_NO|99999|A0000004/);
});

it.each([
  ['서울특별시', '부산광역시'],
  ['os_btn', 'lpg_btn'],
  ['"ALL"', '"서초구"'],
  ['</html>', ''],
  ['listi+=1;', ''],
  ["var inx = '0'", "var inx = '1'"],
  ['A0000001', 'A0000000'],
  ['A0000001', 'bad'],
  ['300500', '0'],
  ['1750', '0'],
  ['1750', '1750원'],
  ['2026-12-21', '2026-02-30'],
  ['13:05:17', '33:00:00'],
  ['13:05:17', '시각미상'],
  ['예시&amp;주유소', '<a>'],
  ['var OS_NM', 'var OS_NM = "다른명칭";\nvar OS_NM'],
  ['var VLT_YN', 'var OTHER'],
  ['var B027_P', 'var NOT_PRICE'],
  ['var C004_P', 'var OTHER'],
  ['var LPG_YN = ""', 'var LPG_YN = "Y"'],
  ['listi+=1;', ' '.repeat(18000) + 'listi+=1;'],
])('다른 지역, 잘린 응답과 잘못된 필드를 거절한다 (%s)', (from, to) => {
  expect(() => parseOpinetPage(page().replace(from, to), region, false)).toThrow('공시');
});

it('가격과 거리로 정렬하고 경계와 반경 밖 주유소를 구분한다', async () => {
  const fetch = serve();
  const prices = await fetchOpinetLowestStations({ count: 2 }, local);
  expect(prices).toMatchObject({
    region,
    sourceType: 'official_website',
    sourceUrl: url,
    count: 2,
  });
  expect(prices.stations.map((x) => x.stationId)).toEqual(['A0000000', 'A0000002']);
  const sorted = await fetchOpinetStationsAround(
    { ...point, radiusMeters: 500, sort: 'distance' },
    local,
  );
  expect(sorted.stations.map((x) => x.price)).toEqual([1800, 1801, 1750]);
  expect(sorted.stations.map((x) => x.distanceMeters)).toEqual([250, 250, 500]);
  const all = await fetchOpinetStationsAround(point, local);
  expect(all.stations.map((x) => x.distanceMeters)).toEqual([500, 600, 250, 250]);
  const kerosene = await fetchOpinetLowestStations({ fuelCode: 'C004' }, local);
  expect(kerosene.count).toBe(0);
  for (const [target, init] of fetch.mock.calls) {
    expect(target).toBe(url);
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', credentials: 'omit' });
    expect(init.body.get('SIDO_NM')).toBe(region);
    expect(init.body.toString()).not.toMatch(/300000|550000|A000000/);
  }
});

it('상세는 정확히 일치하는 ID만 표시하고 충전소 공시는 필요할 때만 확인한다', async () => {
  const fetch = serve();
  expect((await fetchOpinetStationDetail(' A0000001 ', local)).station?.stationId).toBe('A0000001');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await fetchOpinetStationDetail('A0010002', local)).station?.lpgType).toBe('Y');
  expect(fetch).toHaveBeenCalledTimes(3);
  expect((await fetchOpinetStationDetail('A0070001', local)).station).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(5);
  const lpg = await fetchOpinetLowestStations({ fuelCode: 'K015' }, local);
  expect(lpg.stations[0].stationId).toBe('A0010000');
  expect(lpg.notice).toContain('자동차용 LPG');
  expect(lpg.stations[0]).toMatchObject({ productCode: 'K015', productName: '자동차용 LPG' });
});

it('시도나 유종이 잘못됐거나 위치명을 입력하면 외부에 전송하지 않는다', async () => {
  const fetch = serve();
  await expect(
    fetchOpinetStationDetail('A0000001', { ...local, region: '강남역' }),
  ).rejects.toThrow('시도');
  await expect(fetchOpinetStationDetail('비공개', local)).rejects.toThrow('stationId');
  await expect(fetchOpinetLowestStations({ areaCode: '01' }, local)).rejects.toThrow('areaCode');
  await expect(fetchOpinetStationsAround({ location: '강남역' }, local)).rejects.toThrow('위치명');
  await expect(fetchOpinetStationsAround({ ...point, fuelCode: 'wrong' }, local)).rejects.toThrow(
    'fuelCode',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('지역 조회 거절, 형식 오류, 시간 초과를 다른 요청으로 덮어쓰지 않는다', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('private', { status: 403 }))
    .mockResolvedValueOnce(new Response('private'))
    .mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      throw Error('private');
    });
  vi.stubGlobal('fetch', fetch);
  await expect(fetchOpinetStationDetail('A0000001', local)).rejects.toThrow('HTTP 403');
  await expect(fetchOpinetLowestStations({}, local)).rejects.toThrow('공시');
  await expect(fetchOpinetStationsAround(point, { ...local, timeoutMs: 1 })).rejects.toThrow(
    '시간이 초과',
  );
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('CLI와 MCP에서 동일한 요청은 키, 위치명이나 정밀 좌표 없이 지역 공시만 조회한다', async () => {
  vi.stubEnv('OPINET_API_KEY', 'private');
  const fetch = serve();
  const cli = createLocalCliFetch(() => ({ OPINET_API_KEY: 'private' }));
  const tools = createOpinetService(local).getTools();
  for (const [index, route, args] of [
    [1, 'lowest', { count: 2 }],
    [2, 'stations/around', { ...point, radiusMeters: 500 }],
    [3, 'station', { stationId: 'A0000000' }],
  ] as const) {
    const query = new URLSearchParams({ region: '서울', timeoutMs: '8000' });
    for (const [key, value] of Object.entries(args)) query.set(key, String(value));
    const response = await cli(`${DEFAULT_BASE_URL}/api/opinet/${route}?${query}`);
    const payload = ((await response.json()) as { data: object }).data;
    const mcp = await tools[index].handler({ ...args, region: '서울', timeoutMs: 8000 });
    const parsed = JSON.parse(mcp.content[0].text);
    expect(parsed).toMatchObject({ region, sourceType: 'official_website' });
    expect({ ...parsed, fetchedAt: undefined }).toEqual({ ...payload, fetchedAt: undefined });
  }
  expect(fetch).toHaveBeenCalledTimes(6);
  for (const [target, init] of fetch.mock.calls) {
    expect(target).toBe(url);
    expect(init.body.toString()).not.toMatch(/private|300000|A00000/);
  }
});

it('키 없이 지역을 생략하면 위치나 좌표를 보내기 전에 지역별 공시 선택 방법을 알린다', async () => {
  vi.stubEnv('OPINET_API_KEY', '');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  await expect(
    fetchOpinetStationsAround({ location: '강남역' }, { localStations: localOpinetStations }),
  ).rejects.toThrow('region=서울');
  await expect(
    fetchOpinetLowestStations({}, { localStations: localOpinetStations }),
  ).rejects.toThrow('--region 서울');
  expect(fetch).not.toHaveBeenCalled();
});
