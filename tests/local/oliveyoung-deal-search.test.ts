import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { renderApiEnvelope } from '../../src/cliRenderer.js';
import { matchOliveyoungDeals } from '../../src/local/oliveyoungDealSearch.js';
import * as native from '../../src/local/safariWindow.js';
import type { OliveyoungTodayDeals } from '../../src/services/oliveyoung/todayDeals.js';

const prefix = DEFAULT_BASE_URL + '/api/oliveyoung/';
const url = new URL(prefix + 'products?source=deals&keyword=A000000268858&size=1');
const item = {
  rank: 1,
  goodsNo: 'A000000268858',
  name: '선 크림',
  brand: 'ABC',
  category: '선케어',
  price: 13500,
  priceFrom: false,
  originalPrice: 15000,
  discountRate: 10,
  flags: [],
  todayDelivery: true,
  soldOut: false,
  imageUrl: '',
  productUrl: 'https://www.oliveyoung.co.kr/',
};
const sold = {
  ...item,
  name: '선크림 기획',
  soldOut: true,
  priceFrom: true,
  goodsNo: 'A000000000002',
};
const list: OliveyoungTodayDeals = {
  date: '2026-12-28',
  todayDeals: [item, sold],
  brandDeals: [item, { ...item, name: '다른 상품', goodsNo: 'A000000000003' }],
  truncated: false,
  upcomingDeals: null,
};
const query = { kind: 'products', keyword: 'abc 선크림', limit: 5, includeSoldOut: false } as const;
const html = (name: string) =>
  readFileSync(
    new URL('../fixtures/oliveyoung/today-deals-' + name + '.html', import.meta.url),
    'utf8',
  );
const cli = createLocalCliFetch(() => ({ DAISO_OLIVEYOUNG_SAFARI: '1' }));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('오늘 화면에 표시된 상품만 대조하고 품절, 옵션 최저가, 재고 미확인을 구분한다', () => {
  const result = matchOliveyoungDeals(list, query);
  expect(result).toMatchObject({
    totalCount: 1,
    count: 1,
    partial: true,
    truncated: false,
    sourceType: 'oliveyoung_today_deals',
    products: [
      {
        goodsNumber: item.goodsNo,
        priceToPay: item.price,
        stockStatus: 'unknown',
        o2oRemainQuantity: null,
      },
    ],
  });
  const all = matchOliveyoungDeals(
    { ...list, truncated: true },
    { ...query, includeSoldOut: true },
  );
  expect(all.notice).toContain('일부 특가');
  const text = renderApiEnvelope('oliveyoung-products', url, { success: true, data: all });
  expect(text).toContain('오특 상품 검색');
  expect(text).toContain('13500원부터 / 온라인 일시품절');
  expect(text).toContain('매장 재고는 미확인');
  expect(text).toContain('구매 가능 매장 확인');
  expect(text).not.toContain('전체 검색 기준');
  expect(matchOliveyoungDeals(list, { ...query, includeSoldOut: true, limit: 1 })).toMatchObject({
    truncated: true,
    totalCount: 2,
    count: 1,
  });
  expect(matchOliveyoungDeals(list, { ...query, keyword: '선케어' })).toMatchObject({
    totalCount: 2,
  });
  expect(matchOliveyoungDeals(list, { ...query, keyword: '없는상품' })).toMatchObject({
    totalCount: 0,
    products: [],
  });
});

it.each([{ brand: 'abc\u001b' }, { price: Number.NaN }, { price: 0 }])(
  '이상한 가격이나 제어 문자를 노출하지 않는다 %j',
  (override) => {
    expect(() =>
      matchOliveyoungDeals({ ...list, todayDeals: [{ ...item, ...override }] }, query),
    ).toThrow('가격을 확인');
  },
);

it('CLI와 MCP에서 키워드·다른 페이지로 이동하지 않고 같은 상품번호를 검색한다', async () => {
  const close = vi.fn(async () => {});
  const evaluate = vi.fn(async (text: string) =>
    text.includes('readyState')
      ? 'ready'
      : text.includes('today_specials_inner')
        ? html('page')
        : html('list-3'),
  );
  const open = vi
    .spyOn(native, 'openOliveyoungWindow')
    .mockResolvedValue({ evaluate, close, url: '' });
  const fetch = vi.fn().mockRejectedValue(new Error('unexpected'));
  vi.stubGlobal('fetch', fetch);
  const response = await cli(url);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { data: Record<string, unknown> };
  expect(body.data).toMatchObject({
    count: 1,
    products: [{ goodsNumber: item.goodsNo, stockStatus: 'unknown' }],
  });
  vi.stubEnv('DAISO_OLIVEYOUNG_SAFARI', '1');
  const client = new Client({ name: 'deals', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    const result = await client.callTool({
      name: 'search_products',
      arguments: { service: 'oliveyoung', source: 'deals', keyword: item.goodsNo, size: 1 },
    });
    expect(result.structuredContent).toEqual({
      ...body.data,
      standard: {
        products: [
          {
            code: item.goodsNo,
            name: expect.any(String),
            price: 11900,
            imageUrl: null,
            raw: (body.data.products as unknown[])[0],
          },
        ],
      },
    });
  } finally {
    await client.close();
    await server.close();
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(open.mock.calls).toEqual([[true], [true]]);
  expect(close).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(evaluate.mock.calls)).not.toContain(item.goodsNo);
});

it('Safari 동의, 검색 조건, 접근 제한을 확인한다', async () => {
  const close = vi.fn(async () => {});
  const open = vi
    .spyOn(native, 'openOliveyoungWindow')
    .mockResolvedValue({ evaluate: vi.fn(async () => 'blocked'), close, url: '' });
  expect((await createLocalCliFetch(() => ({}))(url)).status).toBe(503);
  expect((await cli(url.href + '&page=2')).status).toBe(400);
  expect((await cli(prefix + 'stores?source=deals&keyword=강남')).status).toBe(400);
  expect(open).not.toHaveBeenCalled();
  expect((await cli(url)).status).toBe(502);
  expect(close).toHaveBeenCalledTimes(1);
});
