import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';
import { lookupCuInventory } from '../../src/services/cu/inventoryLookup.js';
import { fetchCuStores, fetchCuStock } from '../../src/services/cu/client.js';
import { ServiceError } from '../../src/core/errors.js';
import * as cu from '../../src/services/cu/client.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fields = { item_cd: '123', item_nm: '커피우유' };
const stock = (rows: unknown[]) =>
  Response.json({ data: { stockResult: { result: { total_count: rows.length, rows } } } });
const stores = [
  { storeNm: '재고점', stock: '7', distance: 0 },
  { storeNm: '품절점', stock: '0', distance: '2.5' },
  { storeNm: '미확인점', distance: null },
  { storeNm: '미확인점2', stock: '0.0', distance: '-10' },
  { storeNm: '미확인점3', stock: '', distance: -1 },
];

function mockResponses(rows: unknown[] = [{ fields }]) {
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/api/search/display/stock')) return Response.json({});
    if (url.endsWith('/api/search/rest/stock/main')) return stock(rows);
    if (url.endsWith('/api/store')) return Response.json({ storeList: stores });
    throw new Error('예상하지 않은 원본 요청');
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function cli(...options: string[]) {
  const messages: string[] = [];
  const code = await runCli(['cu-inventory', '커피', ...options], {
    writeOut: (line) => messages.push(line),
    writeErr: (line) => messages.push(line),
  });
  return { code, text: messages.join('\n') };
}

it('로컬 CLI와 MCP는 후보와 실제 수량 0, 미확인 수량, 거리 미제공을 동일하게 구분한다', async () => {
  mockResponses();
  const result = await cli('--lat', '37.5', '--lng', '127', '--json');
  expect(result.code).toBe(0);
  const data = JSON.parse(result.text).data;
  expect(data.nearbyStores.summary).toEqual({
    confirmedStoreCount: 2,
    inStockCount: 1,
    outOfStockCount: 1,
    unknownStockCount: 3,
  });
  expect(data.nearbyStores.stores.map((s: { distanceM: number | null }) => s.distanceM)).toEqual([
    0,
    2.5,
    null,
    null,
    null,
  ]);
  const client = new Client({ name: 'cu-local', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([server.connect(b), client.connect(a)]);
    const response = await client.callTool({
      name: 'check_inventory',
      arguments: {
        service: 'cu',
        keyword: '커피',
        latitude: 37.5,
        longitude: 127,
      },
    });
    expect(response.isError).not.toBe(true);
    expect(JSON.parse((response.content as { text: string }[])[0].text)).toEqual(data);
  } finally {
    await client.close();
    await server.close();
  }
  const printed = await cli();
  expect(printed.text).toContain('서울 기본 위치');
  expect(printed.text).toContain('첫 번째 후보');
  expect(printed.text).toContain('미확인 3곳');
  expect(printed.text).toContain('수량 0');
  expect(printed.text).toContain('수량 7');
  expect(printed.text).not.toContain('-m');
  expect(printed.text).not.toContain('요청 성공');
});

it('상품 코드가 없는 추천 목록의 수량은 모두 미확인이다', async () => {
  mockResponses([]);
  const result = await lookupCuInventory({ keyword: '커피' }, {});
  expect(result.nearbyStores.stores.every((store) => store.stock === null)).toBe(true);
  expect(result.nearbyStores.summary.unknownStockCount).toBe(stores.length);
});

it('매장 조회 생략 시 초기 화면과 상품 조회 외에 요청하지 않는다', async () => {
  const fetch = mockResponses();
  expect((await cli('--storeLimit', '0', '--storeKeyword', '강남')).text).toContain(
    '매장 조회를 생략',
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([
  { latitude: 37.5 },
  { longitude: 127 },
  { latitude: 37.5, longitude: 0 },
  { size: 0 },
  { size: 1.5 },
  { offset: -1 },
  { offset: 0.5 },
  { storeLimit: -1 },
  { storeLimit: 0.5 },
])('잘못된 위치와 검색 범위는 원본 요청 전에 거절한다 %j', async (options) => {
  const fetch = mockResponses();
  await expect(lookupCuInventory({ keyword: '커피', ...options }, {})).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ['--lat', '37.5'],
  ['--lng', 'false'],
  ['--size', '1abc'],
  ['--storeLimit', '-1'],
  ['--offset', '1.5'],
])('잘못된 CLI 옵션 %s는 기본 위치를 조회하지 않는다', async (key, value) => {
  const fetch = mockResponses();
  expect((await cli(key, value)).code).toBe(1);
  expect(fetch).not.toHaveBeenCalled();
});

it('연결 시간 초과가 확실한 경우에만 같은 호스트로 다시 요청하지 않는다', async () => {
  const timeout = new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(timeout)
    .mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValueOnce(stock([{ fields }]));
  vi.stubGlobal('fetch', fetch);
  const args = { keyword: '커피', limit: 1, offset: 0, searchSort: 'recom' };
  await expect(fetchCuStock(args)).rejects.toThrow('연결 시간 초과');
  expect(fetch).toHaveBeenCalledOnce();
  expect((await fetchCuStock(args)).items).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('정상 조회한 상품과 매장 조회 실패를 구별하고 오류 본문을 남기지 않는다', async () => {
  const fetch = mockResponses();
  fetch
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(stock([{ fields }]))
    .mockResolvedValueOnce(new Response('private-upstream-body', { status: 403 }));
  const printed = await cli();
  expect(printed.text).toContain('커피우유');
  expect(printed.text).toContain('매장 조회 불가');
  expect(printed.text).not.toContain('private-upstream-body');
  expect(printed.text).not.toContain('요청 성공');
});

it('차단된 상품 요청을 품절 또는 성공으로 표시하지 않는다', async () => {
  const fetch = mockResponses();
  fetch
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response('private', { status: 403 }));
  const result = await cli('--storeLimit', '0');
  expect(result.text).toContain('재고 조회 불가');
  expect(result.text).not.toContain('요청 성공');
  expect(result.text).not.toContain('private');
});

it('매장 서비스 자체의 구조화된 오류는 상위 호출자로 전달한다', async () => {
  mockResponses();
  const error = new ServiceError('CU_INVENTORY_CHECK_FAILED', '서비스 오류', 502, true);
  vi.spyOn(cu, 'fetchCuStores').mockRejectedValueOnce(error);
  await expect(lookupCuInventory({ keyword: '커피' }, {})).rejects.toBe(error);
});

it('공식 웹 목록에서 거리를 제공하지 않으면 0m로 표시하지 않는다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('<tr><span class="name">강남점</span></tr>')),
  );
  const result = await fetchCuStores({ searchWord: '강남' });
  expect(result.stores[0].distanceM).toBeNull();
});

async function storesCli(...options: string[]) {
  const lines: string[] = [];
  const code = await runCli(['cu-stores', ...options], {
    writeOut: (line) => lines.push(line),
    writeErr: (line) => lines.push(line),
  });
  return { code, text: lines.join('\n') };
}

it.each([
  ['--lat', '37.5'],
  ['--lng', '127'],
  ['강남', '--lat', '37.5junk', '--lng', '127'],
  ['--lat', '37.5', '--lng', '175'],
  ['--lat', 'a', '--lng', 'b'],
  ['--limit', '101'],
  ['--limit', '0'],
  ['--limit', '1.5'],
  ['--limit', '2개'],
])('CU 매장 CLI의 불완전한 좌표와 잘못된 수량을 요청 전에 거부한다 %#', async (...argv) => {
  const fetch = mockResponses();
  const response = await storesCli(...argv, '--json');
  expect(response.code).toBe(1);
  expect(JSON.parse(response.text).error.code).toBe(
    argv.includes('--limit') ? 'INVALID_LIMIT' : 'INVALID_COORDINATES',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('CU 매장 CLI는 요청 좌표와 기본 위치를 구분하고 기본 위치를 화면에 안내한다', async () => {
  mockResponses();
  const result = await storesCli('--limit', '1', '--json');
  expect(JSON.parse(result.text).data).toMatchObject({
    count: 1,
    locationSource: 'default_seoul',
    location: null,
  });
  const near = await storesCli('--lat', '37.5', '--lng', '127', '--json');
  expect(JSON.parse(near.text).data).toMatchObject({
    location: { latitude: 37.5, longitude: 127 },
    locationSource: 'coordinates',
  });
  expect((await storesCli()).text).toContain('서울 기본 위치');
});

it('CU 공식 웹의 매장명 검색에서 좌표와 서비스 여부는 미확인으로 남긴다', async () => {
  const html = `<tr><td><span class="name">강남점</span></td>
    <td><address><a onclick="searchLatLng('주소','02345')">서울 강남구 강남대로 1</a></address></td></tr>`;
  const web = vi.fn(async () => new Response(html));
  vi.stubGlobal('fetch', web);
  const result = await storesCli('강남', '--json');
  expect(result.code).toBe(0);
  const { data, meta } = JSON.parse(result.text);
  expect(meta.total).toBe(1);
  expect(data).toMatchObject({
    storeSource: 'official_website',
    locationSource: 'store_keyword',
    stores: [{
      storeCode: '02345', storeName: '강남점', latitude: null, longitude: null,
      distanceM: null, stock: null, pickupYn: null, deliveryYn: null, reserveYn: null,
    }],
  });
  expect((await storesCli('강남')).text).toContain(data.storeNotice);
  const client = new Client({ name: 'cu-web', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([server.connect(b), client.connect(a)]);
    const res = await client.callTool({
      name: 'find_stores',
      arguments: { service: 'cu', keyword: '강남' },
    });
    expect(res.isError).not.toBe(true);
    expect(JSON.parse((res.content as { text: string }[])[0].text)).toEqual({
      ...data,
      totalCount: meta.total,
    });
  } finally {
    await client.close();
    await server.close();
  }
  expect(web).toHaveBeenCalledTimes(3);
});

it('CU 좌표는 유효한 쌍만 사용하고 원본이 명시한 불가 및 실제 0은 보존한다', async () => {
  const storeList = [
    { latVal: '37.50', longVal: 127, stock: '0', distance: '0', deliveryYn: ' N ', jumpoPickYn: 'false' },
    { latVal: '37.5', longVal: '127m', reserveYn: 'UNKNOWN', deliveryYn: false, deliveryPickYn: 'Y' },
    { latVal: 37, longVal: 30, reserveYn: ' true ', jumpoPickYn: false },
    { latVal: 37.5, deliveryYn: '0', jumpoPickYn: '' },
  ];
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ storeList })));
  const result = JSON.parse((await storesCli('--lat', '37.5', '--lng', '127', '--json')).text);
  expect(result.data.stores).toMatchObject([
    { latitude: 37.5, longitude: 127, stock: 0, distanceM: 0, deliveryYn: false, pickupYn: false, reserveYn: null },
    { latitude: null, longitude: null, reserveYn: null, deliveryYn: true },
    { latitude: null, longitude: null, reserveYn: true, pickupYn: false },
    { latitude: null, longitude: null, deliveryYn: null, pickupYn: null },
  ]);
});

it('가격이 없으면 무료로 표시하지 않고, 원본의 0원과 천 단위 가격은 유지한다', async () => {
  const values = [undefined, 0, '0', '1,700', '2100', null, -10, '', '1,00', '가격', '1700원'];
  mockResponses(values.map((hyun_maega, index) => ({
    fields: { ...fields, item_cd: String(index + 1), hyun_maega },
  })));
  const data = JSON.parse((await cli('--storeLimit', '0', '--json')).text).data;
  expect(data.inventory.items.map((item: {price: number | null}) => item.price)).toEqual([
    null, 0, 0, 1700, 2100, null, null, null, null, null, null,
  ]);
  expect(data.inventory.items[0]).toMatchObject({ deliveryYn: null, pickupYn: null, reserveYn: null });
  const printed = await cli('--storeLimit', '0');
  expect(printed.text).toContain('[1] / 가격 확인 불가');
  expect(printed.text).toContain('[2] / 0원');
  expect(printed.text).toContain('[3] / 0원');
  expect(printed.text).toContain('[4] / 1700원');
});
