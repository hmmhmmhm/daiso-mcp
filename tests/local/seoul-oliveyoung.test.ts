import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { renderApiEnvelope } from '../../src/cliRenderer.js';
import * as native from '../../src/local/safariWindow.js';

const base = {
  BPLCNM: '씨제이올리브영(주) 올리브영 강남역점',
  TRDSTATEGBN: '01',
  DTLSTATEGBN: '01',
  SITEWHLADDR: '서울특별시 강남구 역삼동',
  RDNWHLADDR: '서울특별시 강남구 강남대로 396',
  X: '202422.25',
  Y: '443872.48',
  UPDATEDT: '2026-10-01 10:30:00',
  DCBYMD: '',
  SITETEL: 'private',
  MGTNO: 'sensitive',
};
const prefix = DEFAULT_BASE_URL + '/api/oliveyoung/stores?source=seoul';
const cli = createLocalCliFetch(() => ({ DAISO_OLIVEYOUNG_SAFARI: '1' }));

function serve(items: Partial<typeof base>[], total = items.length) {
  const page = { pageNo: 1, listCount: items.length, totalCount: total };
  const list = items.map((item) => ({ ...base, ...item }));
  const fetch = vi.fn(async (_url: URL, _init: RequestInit) =>
    Response.json({ result: 'ok', page, list }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('공식 화면 설정과 무관하게 서울시 인허가 자료의 좌표를 기기에서 거리순으로 대조한다', async () => {
  const open = vi.spyOn(native, 'openOliveyoungWindow').mockRejectedValue(new Error('unexpected'));
  const fetch = serve([
    { BPLCNM: '올리브영 가나점', X: '202990' },
    { BPLCNM: 'CJ올리브영 먼점', Y: '449999' },
    { BPLCNM: '올리브영 이전점', X: '' },
    {},
    { UPDATEDT: '2026-10-02 09:00:00' },
    { UPDATEDT: '2026-09-01 08:00:00' },
  ]);
  const url = prefix + '&lat=37.49717&lng=127.02806&limit=1';
  const response = await cli(url);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { success: true; data: Record<string, unknown> };
  expect(body.data).toMatchObject({
    storeSource: 'seoul_oa_16070',
    partial: true,
    radiusM: 3000,
    totalCount: 2,
    count: 1,
    stores: [
      {
        storeName: '강남역점',
        storeCode: null,
        latitude: 37.49717,
        longitude: 127.02806,
        distanceM: 0,
        pickupYn: null,
        o2oRemainQuantity: null,
        licenseUpdatedAt: '2026-10-02 09:00:00',
      },
    ],
  });
  const text = renderApiEnvelope('oliveyoung-stores', new URL(url), body);
  expect(text).toContain('매장 일부 조회');
  expect(text).toContain('강남역점');
  expect(text).toContain('0m');
  expect(text).toContain('재고는 미확인');
  expect(JSON.stringify(body)).not.toMatch(/private|sensitive/);
  vi.stubEnv('DAISO_OLIVEYOUNG_SAFARI', '0');
  const client = new Client({ name: 'local', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    const result = await client.callTool({
      name: 'find_stores',
      arguments: {
        service: 'oliveyoung',
        source: 'seoul',
        latitude: 37.49717,
        longitude: 127.02806,
        limit: 1,
      },
    });
    expect(result.structuredContent).toMatchObject({ ...body.data, fetchedAt: expect.any(String) });
  } finally {
    await client.close();
    await server.close();
  }
  expect(open).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [url, init] of fetch.mock.calls) {
    expect(url.origin).toBe('https://data.seoul.go.kr');
    expect(url.searchParams.get('infId')).toBe('OA-16070');
    expect(url.searchParams.get('txtFilter')).toBe('올리브영');
    expect(url.href).not.toMatch(/37\.49717|127\.02806/);
    expect(init).toMatchObject({ redirect: 'manual', credentials: 'omit' });
    expect(init.headers).toBeUndefined();
  }
});

it('매장명과 지역을 동시에 대조하고 타 브랜드, 폐업, 영업 중지, 주소 미확인 지점을 제외한다', async () => {
  const fetch = serve(
    [
      { TRDSTATEGBN: '02' },
      { DTLSTATEGBN: '03' },
      { DCBYMD: '20260101' },
      { BPLCNM: '씨제이올리브영(주) 올리브베러 강남역점' },
      { BPLCNM: '올리브영' },
      { BPLCNM: '비올리브영 강남역점' },
      { RDNWHLADDR: '경기도 용인시 강남구' },
      { BPLCNM: '올리브영 명동점' },
      {},
      { BPLCNM: 'CJ올리브영 강남역타운', X: '', RDNWHLADDR: '' },
    ],
    1500,
  );
  const body = (await (await cli(prefix + '&keyword=강남역 강남구')).json()) as {
    data: Record<string, unknown>;
  };
  expect(body.data).toMatchObject({
    totalCount: 2,
    radiusM: null,
    stores: [
      { storeName: '강남역점', distanceM: null },
      { storeName: '강남역타운', latitude: null, address: base.SITEWHLADDR },
    ],
  });
  expect(body.data.storeNotice).toContain('첫 1,000건');
  expect(fetch.mock.calls[0][0].searchParams.toString()).not.toContain(
    encodeURIComponent('강남역'),
  );
});

it.each([
  '',
  '&lat=37.5',
  '&keyword=강남&lng=127',
  '&lat=35&lng=129',
  '&lat=37.4&lng=bad',
  '&keyword=강남&pageIdx=2',
  '&keyword=강남&limit=21',
  '&keyword=강남&timeoutMs=0',
])('위치와 검색 조건 오류를 전송 전에 알린다 %s', async (suffix) => {
  const fetch = serve([]);
  const response = await cli(prefix + suffix);
  expect(response.status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

it('자료가 바뀌었을 때 영업 지점이 없는 것으로 처리하지 않는다', async () => {
  serve([{ UPDATEDT: 'private' }]);
  const response = await cli(prefix + '&keyword=강남');
  expect(response.status).toBe(502);
  expect(await response.text()).toContain('OLIVEYOUNG_SEOUL_FAILED');
  serve([]);
  const empty = await (await cli(prefix + '&keyword=강남')).json();
  expect(empty).toMatchObject({ success: true, data: { count: 0, stores: [], partial: true } });
});
