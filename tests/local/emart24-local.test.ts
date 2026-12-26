import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { runCli } from '../../src/cli.js';
import { lookupEmart24Inventory } from '../../src/services/emart24/inventoryLookup.js';
import { ServiceError } from '../../src/core/errors.js';
import { HttpError } from '../../src/utils/http.js';
import * as api from '../../src/services/emart24/client.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const stores = ['01', '02', '03'].map((CODE) => ({
  CODE,
  TITLE: '매장' + CODE,
  ADDRESS: '강남',
  PHONE: '000',
}));
async function fixture(input: string | URL | Request) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.pathname === '/stock/stock/search')
    return Response.json({ productList: [{ pluCd: '123', goodsNm: '커피우유' }] });
  if (url.pathname === '/api1/store') return Response.json({ error: 0, count: 3, data: stores });
  if (url.pathname.endsWith('/stock-search/store')) {
    return Response.json({
      storeGoodsInfo: { pluCd: '123', goodsNm: '커피우유' },
      storeGoodsQty: [
        { BIZNO: '02', BIZQTY: 0 },
        { BIZNO: '01', BIZQTY: 7 },
        { BIZNO: '05', BIZQTY: 1 },
      ],
    });
  }
  return Response.json({ storeInfo: { storeNm: '코드매장' } });
}

async function cli(args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const status = await runCli(['emart24-inventory', ...args], {
    writeOut: (value) => out.push(value),
    writeErr: (value) => err.push(value),
  });
  return { status, text: out.join('\n'), err: err.join('\n') };
}

const summary = {
  requestedStoreCount: 3,
  confirmedStoreCount: 2,
  inStockCount: 1,
  outOfStockCount: 1,
  unknownStockCount: 1,
  unknownStoreCodes: ['03'],
};

it('상품명으로 조회할 때 미응답 매장을 요약하고 충분한 매장 정보를 다시 요청하지 않는다', async () => {
  const fetch = vi.fn(fixture);
  vi.stubGlobal('fetch', fetch);
  const result = await cli(['커피', '--storeKeyword', '강남']);
  expect(result.status).toBe(0);
  expect(result.text).toContain('커피우유 [123]');
  expect(result.text).toContain('첫 번째 후보');
  expect(result.text).toContain('수량 0');
  expect(result.text).toContain('수량 7');
  expect(result.text).toContain('미확인 매장 코드: 03');
  expect(result.text).toContain('수량 응답이 없는 매장');
  expect(result.text).toContain('매장03');
  expect(result.text).not.toContain('[05]');
  expect(fetch).toHaveBeenCalledTimes(3);
  const raw = await cli(['--keyword', '커피', '--storeKeyword', '강남', '--json']);
  expect(JSON.parse(raw.text).data).toMatchObject({
    summary,
    selectionReason: 'first_candidate',
    missingStores: [{ bizNo: '03', bizQty: null, storeName: '매장03', address: '강남' }],
    count: 2,
  });
  const byPlu = await cli(['123', '--storeKeyword', '강남', '--json']);
  expect(JSON.parse(byPlu.text).data).toMatchObject({ summary, selectionReason: 'explicit_code' });
});

it('코드 목록과 이름 검색은 CLI와 로컬 MCP에서 같은 수량과 누락 매장을 보고한다', async () => {
  vi.stubGlobal('fetch', vi.fn(fixture));
  const client = new Client({ name: 'stock', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(b);
    await client.connect(a);
    for (const filters of [
      { keyword: '커피', storeKeyword: '강남' },
      { pluCd: '123', bizNoArr: '01,02,03' },
    ]) {
      const result = await client.callTool({
        name: 'check_inventory',
        arguments: { service: 'emart24', ...filters },
      });
      expect(result.isError).not.toBe(true);
      const payload = JSON.parse((result.content as { text: string }[])[0].text);
      expect(payload.inventory.summary).toEqual(summary);
      if (filters.bizNoArr) {
        const raw = await cli(['123', '--bizNoArr', filters.bizNoArr, '--json']);
        const data = JSON.parse(raw.text).data;
        expect(data.stores).toEqual(payload.inventory.stores);
        expect(data.missingStores).toEqual([]);
        expect(payload.inventory.missingStores).toEqual([]);
        expect(data.stores.map((row: { bizQty: number | null }) => row.bizQty)).toEqual([
          7,
          0,
          null,
        ]);
      } else {
        expect(payload.inventory.missingStores).toMatchObject([
          { bizNo: '03', bizQty: null, storeName: '매장03', address: '강남' },
        ]);
      }
    }
  } finally {
    await client.close();
    await server.close();
  }
});

it.each([
  ['123', '--storeKeyword', '강남', '--storeLimit', '4oops'],
  ['123', '--storeKeyword', '강남', '--storeLimit', '-1'],
  ['123', '--storeKeyword', '강남', '--storeLimit', '51'],
  ['123', '--bizNoArr', 'abc,123'],
  ['123', '--lat', '37.5'],
  ['123', '--lat', '35junk', '--lng', '125'],
  ['123', '--lat', '1', '--lng', '8'],
  ['123', '--keyword', '커피', '--bizNoArr', '01'],
  ['커피', '상품', '--storeKeyword', '강남'],
])('잘못된 조건은 원본 호출 전에 거절한다 %j', async (...args) => {
  const fetch = vi.fn(fixture);
  vi.stubGlobal('fetch', fetch);
  expect((await cli(args)).status).toBe(1);
  expect(fetch).not.toHaveBeenCalled();
});

it('상세 요청은 4개 이하로 제한하고 주어진 시간 이후 남은 매장은 수량만 표시한다', async () => {
  vi.useFakeTimers();
  vi.spyOn(api, 'searchEmart24StockByStores').mockResolvedValue({ storeGoodsQty: [] });
  const detail = vi.spyOn(api, 'fetchEmart24StoreDetail').mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return {};
  });
  const request = lookupEmart24Inventory({
    pluCd: 'P',
    bizNos: ['1', '2', '3', '4', '5'],
    includeRequestedStoresWithoutQty: true,
    timeoutMs: 100,
  });
  await vi.advanceTimersByTimeAsync(100);
  expect((await request).inventory.summary.unknownStockCount).toBe(5);
  expect(detail).toHaveBeenCalledTimes(4);
});

it.each([
  [new HttpError(401, 'Unauthorized', ''), 4],
  [new HttpError(403, 'Forbidden', ''), 4],
  [new ServiceError('LIMIT', '한도 도달', 429, true), 4],
  [new ServiceError('DENIED', '접근 거부', 502, false, 403), 4],
  [new Error('일시적인 장애'), 5],
] as const)('상세 조회 중 %s이면 후속 요청 수를 제한하고 수량을 유지한다', async (error, count) => {
  vi.spyOn(api, 'searchEmart24StockByStores').mockResolvedValue({
    storeGoodsInfo: { pluCd: '123' },
    storeGoodsQty: [{ BIZNO: '5', BIZQTY: '7' }],
  });
  const detail = vi.spyOn(api, 'fetchEmart24StoreDetail').mockRejectedValue(error);
  const result = await lookupEmart24Inventory({
    pluCd: '123',
    bizNos: ['1', '2', '3', '4', '5'],
    includeRequestedStoresWithoutQty: true,
  });
  expect(detail).toHaveBeenCalledTimes(count);
  expect(result.inventory.stores[4]).toMatchObject({ bizNo: '5', bizQty: 7 });
});

it('재고 도구에서 좌표 한쪽만 받으면 임의의 점포를 조회하지 않는다', async () => {
  const fetch = vi.fn(fixture);
  vi.stubGlobal('fetch', fetch);
  await expect(lookupEmart24Inventory({ keyword: '콜라', latitude: 37.5 })).rejects.toThrow('함께');
  await expect(lookupEmart24Inventory({ keyword: '콜라', longitude: 127 })).rejects.toThrow('함께');
  await expect(
    lookupEmart24Inventory({ keyword: '콜라', longitude: 0, latitude: 3 }),
  ).rejects.toThrow('함께');
  expect(fetch).not.toHaveBeenCalled();
});
