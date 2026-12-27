import { afterEach, expect, it, vi } from 'vitest';
import { searchSeoulPlaces } from '../../src/local/seoulPlaces.js';
import { searchPlaces } from '../../src/services/places/client.js';
import { createPlacesService } from '../../src/services/places/index.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { renderApiEnvelope } from '../../src/cliRenderer.js';

const base = {
  BPLCNM: '다정커피 강남역점',
  TRDSTATEGBN: '01',
  DTLSTATEGBN: '01',
  SITEWHLADDR: '서울특별시 강남구 역삼동',
  RDNWHLADDR: '서울특별시 강남구 강남대로 396',
  X: '202422.25',
  Y: '443872.48',
  UPTAENM: '커피숍',
  DCBYMD: '',
  SITETEL: 'private',
  MGTNO: 'sensitive',
  HOMEPAGE: 'unrelated',
};
type RecordRow = Partial<typeof base>;
function response(records: RecordRow[], total = records.length, size = records.length) {
  const rows = records.map((r) => JSON.stringify({ ...base, ...r }).replace(/"(\w+)":/g, '$1:'));
  return new Response(
    `{result:"ok",page:{pageNo:1,totalCount:${total},listCount:${size}},list:[${rows.length ? rows.join(',') + ',' : ''}]}`,
  );
}
function serve(...responses: Response[]) {
  const fetch = vi.fn(async (_url: URL, _init: RequestInit) => responses.shift()!);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

it('공식 시트의 영업 신고, 업종, 검색어와 주소를 대조하고 명칭이 같은 중복을 제외한다', async () => {
  const fetch = serve(
    response([
      { TRDSTATEGBN: '03' },
      { DTLSTATEGBN: '02' },
      { DCBYMD: '20260101' },
      { BPLCNM: '다른지점' },
      { UPTAENM: '분식' },
      { RDNWHLADDR: '다른 지역' },
      { BPLCNM: '강남역<script>' },
      { UPTAENM: 'null' },
      { BPLCNM: '강남역\u001b' },
      { BPLCNM: '강남역' + 'x'.repeat(256) },
      {},
      {},
      { BPLCNM: '강남역 &amp; 다정 커피', RDNWHLADDR: '', X: 'null' },
      { BPLCNM: '강남역 다정다방', X: '600000' },
    ]),
  );
  const result = await searchSeoulPlaces({ location: '강남역', category: 'cafe', limit: 4 });
  expect(result).toMatchObject({
    count: 3,
    provider: 'seoulOpenData',
    partial: false,
    totalCount: 3,
  });
  expect(result.places[0]).toMatchObject({
    name: base.BPLCNM,
    latitude: 37.49717,
    longitude: 127.02806,
    raw: {},
    phone: '',
  });
  expect(result.places[1]).toMatchObject({
    name: '강남역 & 다정 커피',
    latitude: null,
    longitude: null,
  });
  expect(result.places[2].latitude).toBeNull();
  expect(JSON.stringify(result)).not.toMatch(/private|sensitive|unrelated/);
  expect(fetch.mock.calls[0][0].searchParams.get('filterCol')).toBe('BPLCNM');
});

it('키워드만 주면 상호를 찾고, 동과 도로명은 주소에서 검색한다', async () => {
  const fetch = serve(response([{}, { UPTAENM: '아이스크림' }]), response([{}]), response([{}]));
  const dessert = await searchSeoulPlaces({ keyword: '강남역', category: 'dessert' });
  expect(dessert.places.map((p) => p.category)).toEqual(['아이스크림']);
  await searchSeoulPlaces({ location: '역삼동', category: 'restaurant' });
  const food = await searchSeoulPlaces({ location: '강남대로', keyword: '다정', category: 'food' });
  expect(food.count).toBe(1);
  expect(fetch.mock.calls.map(([u]) => u.searchParams.get('filterCol'))).toEqual([
    'BPLCNM',
    'SITEWHLADDR',
    'RDNWHLADDR',
  ]);
  expect(fetch.mock.calls[2][0].searchParams.get('txtFilter')).toBe('강남대로');
  expect(fetch.mock.calls[2][0].searchParams.has('keyword')).toBe(false);
});

it('기본 조회는 두 시트를 확인하고 잘린 목록을 전체 결과로 표시하지 않는다', async () => {
  const fetch = serve(response([{}], 1802), response([{ BPLCNM: '강남역 식당' }]));
  const all = await searchSeoulPlaces({ location: '강남역', limit: 1 });
  expect(all).toMatchObject({ count: 1, totalCount: 2, partial: true });
  expect(all.sourceUrls).toHaveLength(2);
  expect(all.notice).toContain('첫 1,000건');
  expect(fetch.mock.calls.map(([u]) => u.searchParams.get('infId'))).toEqual([
    'OA-16095',
    'OA-16094',
  ]);
});

it('잘못된 입력, 알 수 없는 제공처와 지원하지 않는 리뷰 정렬을 전송 전에 차단한다', async () => {
  const fetch = serve();
  await expect(searchSeoulPlaces({})).rejects.toThrow('상호');
  await expect(searchSeoulPlaces({ keyword: 'A #@' })).rejects.toThrow('상호');
  await expect(searchSeoulPlaces({ location: '서울', sort: 'comment' })).rejects.toThrow('리뷰');
  expect(() => searchPlaces({}, 'unknown', searchSeoulPlaces)).toThrow('출처');
  expect(() => searchPlaces({}, 'seoul')).toThrow('출처');
  expect(fetch).not.toHaveBeenCalled();
});

it('공시 형식 오류와 거절을 빈 목록으로 바꾸지 않고 다른 제공처로 넘기지 않는다', async () => {
  const fetch = serve(
    new Response('private', { status: 403 }),
    new Response('{result:"error"}'),
    new Response('{result:"ok",list:alert(1)}'),
    response([{}], 1, 2),
    response([{}], 0),
    response([], 1),
    response([]),
  );
  await expect(searchSeoulPlaces({ keyword: '강남역' })).rejects.toThrow('HTTP 403');
  for (let i = 0; i < 5; i++)
    await expect(searchSeoulPlaces({ keyword: '강남역', category: 'cafe' })).rejects.toThrow(
      '인허가',
    );
  expect((await searchSeoulPlaces({ keyword: '강남역', category: 'cafe' })).count).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(7);
});

it('서울시 명시 시 CLI와 MCP가 네이버 키를 노출하지 않고 같은 공개 결과를 사용한다', async () => {
  const fetch = serve(response([{}]), response([{}]));
  const client = createLocalCliFetch(() => ({
    NAVER_CLIENT_ID: 'private',
    NAVER_CLIENT_SECRET: 'sensitive',
  }));
  const endpoint = new URL(
    DEFAULT_BASE_URL + '/api/places/search?location=강남역&category=cafe&source=seoul',
  );
  const result = await client(endpoint);
  const body = (await result.json()) as { success: true; data: Record<string, unknown> };
  expect(body.data).toMatchObject({ provider: 'seoulOpenData', totalCount: 1 });
  const tool = createPlacesService({
    localPlaces: searchSeoulPlaces,
    naverClientId: 'private',
  }).getTools()[0];
  const reply = await tool.handler({ location: '강남역', category: 'cafe', source: 'seoul' });
  expect(JSON.parse(reply.content[0].text)).toMatchObject({
    ...body.data,
    fetchedAt: expect.any(String),
  });
  for (const [u, init] of fetch.mock.calls) {
    expect(u.origin).toBe('https://data.seoul.go.kr');
    expect(init).toMatchObject({ redirect: 'manual', credentials: 'omit' });
    expect(init.headers).toBeUndefined();
    expect(u.href).not.toMatch(/private|sensitive/);
  }
  const text = renderApiEnvelope('places', endpoint, body);
  expect(text).toContain('서울시');
  expect(text).toContain('영업 여부');
});

it('명시적인 네이버 조회는 기존 인증과 요청 경로를 보존한다', async () => {
  const fetchImpl = vi.fn(async () => Response.json({ total: 0, items: [] }));
  const result = await searchPlaces(
    {
      naverClientId: 'test',
      naverClientSecret: 'test',
      keyword: '강남역',
      fetchImpl,
    },
    'naver',
  );
  expect(result.provider).toBe('naverLocal');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it('결과가 없을 때 페이지 정보가 없거나 listCount가 전체인 1,000건 목록을 구분한다', async () => {
  const fetch = serve(
    new Response('{result:"ok",list:[]}'),
    response(
      Array.from({ length: 1000 }, () => ({})),
      1893,
      1893,
    ),
    response([{}], 1893, 1893),
    new Response('{result:"ok",list:[],error:"unavailable"}'),
  );
  const input = { location: '강남역', category: 'cafe' as const, limit: NaN };
  expect(await searchSeoulPlaces(input)).toMatchObject({ count: 0, partial: false });
  expect(await searchSeoulPlaces(input)).toMatchObject({ count: 1, partial: true });
  await expect(searchSeoulPlaces(input)).rejects.toThrow('인허가');
  await expect(searchSeoulPlaces(input)).rejects.toThrow('인허가');
  await expect(searchSeoulPlaces({ ...input, keyword: 'a'.repeat(41) })).rejects.toThrow('검색어');
  await expect(searchSeoulPlaces({ ...input, keyword: 'bad\u001b[0m' })).rejects.toThrow('검색어');
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('네이버 인증이 없을 때 서울시 자료 사용법을 알리고 동의 없이 요청하지 않는다', async () => {
  vi.stubEnv('NAVER_CLIENT_ID', '');
  vi.stubEnv('NAVER_CLIENT_SECRET', '');
  try {
    const fetch = serve();
    const cli = createLocalCliFetch(() => ({}));
    const response = await cli(DEFAULT_BASE_URL + '/api/places/search?location=강남역');
    expect(await response.text()).toContain('--source seoul');
    await expect(searchPlaces({ location: '강남역' }, 'naver', searchSeoulPlaces)).rejects.toThrow(
      'source=seoul',
    );
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
