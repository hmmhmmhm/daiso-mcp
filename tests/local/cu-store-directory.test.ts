import { afterEach, expect, it, vi } from 'vitest';
import { localCuDirectory } from '../../src/local/cuStoreDirectory.js';
import { renderApiEnvelope } from '../../src/cliRenderer.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { createCuService } from '../../src/services/cu/index.js';
import { lookupCuStores } from '../../src/services/cu/storeLookup.js';
import { CuConnectionError } from '../../src/services/cu/upstreamError.js';
import { HttpError } from '../../src/utils/http.js';

const options = { latitude: 37.4979, longitude: 127.0276, keyword: '', limit: 2, timeout: 5000 };
const gangnam = ['강남푸르지오점', '강남구 테헤란로4길 6', '121'];
const yeoksam = ['역삼우인점', '강남구 강남대로84길 8', '122'];
const samsung = ['뉴삼성전자본점', '서초구 서초대로74길 11', '124'];
function row([name, addr, code]: string[]) {
  return `<tr><td><span class="name">${name}</span></td>
    <td><address><a onclick="searchLatLng('주소','${code}')">서울 ${addr}, 1층</a></address></td></tr>`;
}
function search(...pages: string[]) {
  const fn = vi.fn(
    async () => new Response(pages.shift() ?? '<tr><td>등록된 게시물이 없습니다.</td></tr>'),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}
const failed = () => Promise.reject(new CuConnectionError('연결 실패'));
afterEach(() => vi.unstubAllGlobals());

it('좌표 조회 연결 실패 시에만 실제 웹에서 점포와 주소를 대조한다', async () => {
  const fetch = search(row(gangnam), row(samsung));
  const result = await localCuDirectory(false)(options, failed);
  expect(result).toMatchObject({
    partial: true,
    totalCount: 2,
    coordinateSource: 'seoul_oa_16483_16144',
    storeSource: 'official_website',
    stores: [
      {
        storeCode: '121',
        stock: null,
        pickupYn: null,
        deliveryYn: null,
        reserveYn: null,
        coordinateSource: 'seoul_oa_16483',
      },
      {
        storeCode: '124',
        stock: null,
        coordinateSource: 'seoul_oa_16144',
        coordinateDate: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      },
    ],
  });
  expect(result.stores[0].distanceM).toBeLessThan(result.stores[1].distanceM!);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [url] of vi.mocked(globalThis.fetch).mock.calls) {
    const request = new URL(String(url));
    expect(request.host).toBe('cu.bgfretail.com');
    expect(request.searchParams.has('lat')).toBe(false);
    expect(String(url)).not.toContain('37.4979');
  }
});

it('원본 성공, 접근 거절, 사용 한도나 기한 초과에는 추가 요청하지 않는다', async () => {
  const fetch = search();
  const directory = localCuDirectory(false);
  const result = { totalCount: 0, stores: [] };
  expect(await directory(options, async () => result)).toBe(result);
  for (const reason of [
    new HttpError(403, '', ''),
    new HttpError(429, '', ''),
    new Error('other'),
  ]) {
    await expect(directory(options, () => Promise.reject(reason))).rejects.toBe(reason);
  }
  await expect(directory({ ...options, timeout: 0 }, failed)).rejects.toThrow('연결 실패');
  await expect(directory({ ...options, latitude: 35 }, failed)).rejects.toThrow('연결 실패');
  await expect(directory({ ...options, keyword: '없는점' }, failed)).rejects.toThrow('연결 실패');
  expect(fetch).not.toHaveBeenCalled();
});

it('주소의 부번과 매장명, 매장 코드가 다르거나 둘 이상이면 제외한다', async () => {
  const [name, address, code] = gangnam;
  const bad = [
    row([name, address + '-1', code]),
    row([name, address + '0', code]),
    row([name + '2', address, code]),
    row([name, address, '']),
    row(gangnam).repeat(2),
    row([name, '대구 중구 중앙대로 1', code]),
  ];
  const fetch = search(...bad);
  for (let i = 0; i < bad.length; i++) {
    await expect(localCuDirectory(true)({ ...options, keyword: name }, failed)).rejects.toThrow(
      '매장명',
    );
  }
  expect(fetch).toHaveBeenCalledTimes(bad.length);
});

it('후보를 최대 네 곳만 확인하며 동일 코드가 두 번 나오면 한 번만 표시한다', async () => {
  const fetch = search(row(gangnam), row([samsung[0], samsung[1], gangnam[2]]));
  const result = await localCuDirectory(true)({ ...options, limit: 20 }, failed);
  expect(result.totalCount).toBe(1);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('서울 기본 위치와 주소 검색어를 반영하고, 중계 설정 및 키워드 전용 요청에는 개입하지 않는다', async () => {
  const fetch = search(
    '<tr><td>등록된 게시물이 없습니다.</td></tr>',
    row(['시청광장점', '중구 을지로 6', '123']),
    row(gangnam),
  );
  const local = localCuDirectory(true);
  const result = await lookupCuStores({ limit: 1 }, { localCuDirectory: local });
  expect(result).toMatchObject({
    count: 1,
    locationSource: 'default_seoul',
    stores: [{ storeCode: '123' }],
  });
  const rowResult = await lookupCuStores(
    { ...options, keyword: '테헤란로4길 6' },
    { timeout: 5000, localCuDirectory: local },
  );
  expect(rowResult.count).toBe(1);
  const bypass = vi.fn();
  await lookupCuStores({ keyword: '강남' }, { localCuDirectory: bypass });
  await expect(
    lookupCuStores(options, { localCuDirectory: bypass, convenienceRelayUrl: 'bad' }),
  ).rejects.toThrow();
  expect(bypass).not.toHaveBeenCalled();
  expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(3);
});

it('CLI와 MCP의 실제 등록 경로에서 미확인 재고와 부분 결과 안내를 함께 준다', async () => {
  search(row(gangnam), row(gangnam));
  const local = createLocalCliFetch(() => ({ DAISO_CU_STORE_SOURCE: 'website' }));
  const response = await local(
    DEFAULT_BASE_URL + '/api/cu/stores?lat=37.4979&lng=127.0276&limit=1',
  );
  const service = createCuService({ localCuDirectory: localCuDirectory(true) });
  const tool = service.getTools().find((entry) => entry.name === 'cu_find_nearby_stores')!;
  const mcp = await tool.handler({ ...options, limit: 1 });
  const { data: cli, meta } = (await response.json()) as { data: object; meta: { total: number } };
  const value = JSON.parse(mcp.content[0].text);
  expect(value).toMatchObject({ partial: true, storeNotice: expect.stringContaining('일부 매장') });
  expect(value).toMatchObject({ ...cli, totalCount: meta.total });
  const result = renderApiEnvelope('cu-stores', new URL(DEFAULT_BASE_URL + '/api/cu/stores'), {
    success: true,
    data: cli,
  });
  expect(result).toMatch(/^매장 일부 조회/);
  expect(result).toContain(value.storeNotice);
});

it('추가 인허가 자료를 매장명, 건물번호와 대조하고 기존 지점과 섞지 않는다', async () => {
  const fetch = search(
    row(samsung),
    row([samsung[0], samsung[1] + '-1', samsung[2]]),
    row(gangnam),
    row(yeoksam),
  );
  const options = { localCuDirectory: localCuDirectory(true) };
  const found = await lookupCuStores({ keyword: samsung[0] }, options);
  expect(found).toMatchObject({
    coordinateSource: 'seoul_oa_16144',
    stores: [
      {
        storeName: samsung[0],
        latitude: 37.49681,
        longitude: 127.02673,
        stock: null,
        coordinateSource: 'seoul_oa_16144',
      },
    ],
  });
  expect(found.coordinateDate).toEqual(found.stores[0].coordinateDate);
  const other = await lookupCuStores({ keyword: samsung[0] }, options);
  expect(other.stores[0].latitude).toBeNull();
  expect(other.coordinateSource).toBeUndefined();
  for (const [keyword] of [gangnam, yeoksam]) {
    const original = await lookupCuStores({ keyword }, options);
    expect(original.stores[0].coordinateSource).toBe('seoul_oa_16483');
  }
  expect(fetch).toHaveBeenCalledTimes(4);
});
