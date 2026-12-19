/**
 * 디트릭스 극장 목록 원본 조회와 캐시, 내장 목록 대체 테스트
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleDtryxGetRemainingSeats,
  handleDtryxListCinemas,
} from '../../../src/api/dtryxHandlers.js';
import {
  clearDtryxCatalogCache,
  loadDtryxCatalog,
  toDtryxCinemas,
} from '../../../src/services/dtryx/catalog.js';
import { DTRYX_CINEMAS } from '../../../src/services/dtryx/location.js';
import { createGetRemainingSeatsTool } from '../../../src/services/dtryx/tools/getRemainingSeats.js';
import { createListCinemasTool } from '../../../src/services/dtryx/tools/listCinemas.js';
import type { DtryxCinemaListItem } from '../../../src/services/dtryx/types.js';

const LIST_URL =
  'https://api.dtryx.com/dtryx/cms/online/contents/theater-cinema-list?BrandCd=dtryx&RegionCd=all&ChannelCd=homepage&EngVerYn=N&ImgSize=small&WorkGuID=324A2914-AB19-42A3-BDFE-58A08B2DC35D';

const mockFetch = vi.fn();

beforeEach(() => {
  clearDtryxCatalogCache();
  mockFetch.mockReset();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** 테스트용 극장 행입니다. 코드 100001 부터 차례로 만듭니다. */
function rows(count: number, region = 'KR-42'): DtryxCinemaListItem[] {
  return Array.from({ length: count }, (_, index) => ({
    CinemaCd: String(100001 + index),
    BrandCd: 'scinema',
    CinemaNm: `테스트극장${index + 1}`,
    Region: region,
  }));
}

function listResponse(recordset: unknown[]) {
  return Response.json({ RetCode: 'success', Recordset: recordset });
}

describe('원본 목록 행 변환', () => {
  it('플랫폼 항목과 형식이 맞지 않는 행을 제외한다', () => {
    const valid = { CinemaCd: '100001', BrandCd: 'etc', CinemaNm: '극장', Region: 'KR-11' };
    const cinemas = toDtryxCinemas([
      valid,
      { ...valid, CinemaCd: '000001' },
      { ...valid, CinemaCd: '100002', BrandCd: 'dtryx' },
      { ...valid, CinemaCd: '12345' },
      { ...valid, CinemaCd: undefined },
      { ...valid, CinemaCd: '100003', BrandCd: 'Etc' },
      { ...valid, CinemaCd: '100004', BrandCd: undefined },
      { ...valid, CinemaCd: '100005', CinemaNm: '  ' },
      { ...valid, CinemaCd: '100006', CinemaNm: undefined },
    ]);

    expect(cinemas.map((cinema) => cinema.cinemaCode)).toEqual(['100001']);
  });

  it('지역 코드를 광역명으로 바꾸고 이름 앞뒤 공백을 정리한다', () => {
    const cinemas = toDtryxCinemas([
      { CinemaCd: '100002', BrandCd: 'scinema', CinemaNm: '강원극장 ', Region: 'KR-51' },
      { CinemaCd: '100001', BrandCd: 'etc', CinemaNm: '서울극장', Region: 'KR-11' },
      { CinemaCd: '100003', BrandCd: 'etc', CinemaNm: '지역없음', Region: 'KR-99' },
    ]);

    expect(cinemas).toEqual([
      {
        brandCode: 'etc',
        cinemaCode: '100001',
        cinemaName: '서울극장',
        region: '서울',
        address: '',
      },
      {
        brandCode: 'scinema',
        cinemaCode: '100002',
        cinemaName: '강원극장',
        region: '강원',
        address: '',
      },
      { brandCode: 'etc', cinemaCode: '100003', cinemaName: '지역없음', region: '', address: '' },
    ]);
  });

  it('내장 목록에 있는 극장은 주소와 지역을 이어받고, 같은 코드는 한 번만 담는다', () => {
    const known = DTRYX_CINEMAS.find((cinema) => cinema.cinemaCode === '000067')!;
    const row = { CinemaCd: '000067', BrandCd: 'indieart', CinemaNm: '아트하우스모모' };
    const cinemas = toDtryxCinemas([row, { ...row, Region: 'KR-11' }]);

    expect(cinemas).toEqual([{ ...known, cinemaName: '아트하우스모모' }]);
    expect(toDtryxCinemas([row])[0]?.region).toBe(known.region);
  });
});

describe('카탈로그 조회와 캐시', () => {
  it('원본 목록을 조회해 한 시간 재사용한다', async () => {
    vi.useFakeTimers();
    mockFetch.mockImplementation(async () => listResponse(rows(12)));

    const first = await loadDtryxCatalog({}, 1000);
    expect(first.source).toBe('live');
    expect(first.cinemas).toHaveLength(12);
    expect(String(mockFetch.mock.calls[0]?.[0])).toBe(LIST_URL);

    await vi.advanceTimersByTimeAsync(59 * 60_000);
    expect(await loadDtryxCatalog({})).toBe(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await loadDtryxCatalog({});
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['목록이 너무 짧을 때', () => listResponse(rows(9))],
    ['원본이 실패를 반환할 때', () => Response.json({ RetCode: 'failed', Recordset: [] })],
    ['응답이 오지 않을 때', () => Promise.reject(new Error('network down'))],
  ])('%s 내장 목록으로 대신하고 5분 뒤 다시 조회한다', async (_, respond) => {
    vi.useFakeTimers();
    mockFetch.mockImplementation(respond);

    const catalog = await loadDtryxCatalog({});
    expect(catalog).toEqual({ source: 'builtin', cinemas: DTRYX_CINEMAS });

    await loadDtryxCatalog({});
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1);
    await loadDtryxCatalog({});
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('중계 설정이 있으면 고정 경로에 빈 본문으로 요청한다', async () => {
    mockFetch.mockImplementation(async () => listResponse(rows(10)));

    const catalog = await loadDtryxCatalog({
      relayUrl: 'https://relay.example',
      relayToken: 'test-token',
    });

    expect(catalog.source).toBe('live');
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://relay.example/v1/dtryx/cinemas');
    expect(init.body).toBe('{}');
  });
});

describe('원본 목록을 쓰는 조회', () => {
  const live = [
    ...rows(10),
    { CinemaCd: '200001', BrandCd: 'etc', CinemaNm: '새극장', Region: 'KR-11' },
  ];

  it('극장 목록 응답에 출처와 전체 개수를 담는다', async () => {
    mockFetch.mockImplementation(async () => listResponse(live));

    const api = (await handleDtryxListCinemas({
      env: {},
      req: { query: (key: string) => ({ region: '강원', limit: '3' })[key], url: 'https://x' },
      json: (data: unknown, status = 200) => ({ data, status }),
    } as never)) as unknown as {
      data: { data: { source: string; totalCount: number; count: number }; meta: object };
    };
    const mcp = JSON.parse(
      (await createListCinemasTool().handler({ region: '강원', limit: 3 })).content[0]!.text,
    ) as { source: string; totalCount: number; count: number };

    expect(api.data.data).toMatchObject({ source: 'live', totalCount: 10, count: 3 });
    expect(api.data.meta).toMatchObject({ total: 10, pageSize: 3 });
    expect(mcp).toMatchObject({ source: 'live', totalCount: 10, count: 3 });
  });

  it('회차 조건이 없으면 API와 MCP 모두 극장 목록 요청 전에 거절한다', async () => {
    const api = await handleDtryxGetRemainingSeats({
      env: {},
      req: { query: () => undefined, url: 'https://x' },
      json: (data: unknown, status: number) => ({ data, status }),
    } as never);
    expect(api).toMatchObject({ status: 400 });
    const mcp = await createGetRemainingSeatsTool().handler({ keyword: '  ' });
    expect(mcp.isError).toBe(true);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('원본 목록에만 있는 극장도 극장 코드만으로 조회한다', async () => {
    mockFetch.mockImplementation(async (url: string) =>
      String(url).includes('theater-cinema-list')
        ? listResponse(live)
        : Response.json({ RetCode: 'success', Recordset: [] }),
    );

    const result = (await handleDtryxGetRemainingSeats({
      env: {},
      req: { query: (key: string) => ({ cinemaCode: '200001' })[key], url: 'https://x' },
      json: (data: unknown, status = 200) => ({ data, status }),
    } as never)) as unknown as { status: number; data: { data: { searchedCinemaCount: number } } };

    expect(result.status).toBe(200);
    expect(result.data.data.searchedCinemaCount).toBe(1);
    const timetable = String(mockFetch.mock.calls[1]?.[0]);
    expect(timetable).toContain('BrandCd=etc');
    expect(timetable).toContain('CinemaCd=200001');
  });
});
