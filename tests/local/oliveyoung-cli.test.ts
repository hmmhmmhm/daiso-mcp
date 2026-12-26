import { expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';

async function invoke(args: string[], data: object = {}) {
  const fetchImpl = vi.fn(async (_input: RequestInfo | URL) =>
    Response.json({ success: true, data }),
  );
  const writeOut = vi.fn(),
    writeErr = vi.fn();
  const exit = await runCli(args, { fetchImpl, writeOut, writeErr });
  return {
    exit,
    fetchImpl,
    output: writeOut.mock.calls.flat().join('\n'),
    error: writeErr.mock.calls.flat().join('\n'),
  };
}

it.each(['products', 'inventory', 'stores', 'today-deals'])(
  '%s 안내에 사용법을 표시한다',
  async (name) => {
    const result = await invoke(['oliveyoung-' + name, '--help']);
    expect(result.exit).toBe(0);
    expect(result.output).toContain('daiso oliveyoung-' + name);
    expect(result.fetchImpl).not.toHaveBeenCalled();
  },
);

it.each([
  'products',
  'products --keyword',
  'products 립밤 --keyword 선크림',
  'products 크림 --storeKeyword 명동',
  'products 토너 --size 0',
  'products 토너 --page 0.5',
  'products 토너 --size 111111111111111111',
  'products 토너 --sort',
  'inventory 마스크 --stockCheckLimit 6',
  'inventory 선크림 --lat 37.4',
  'inventory 선크림 --lat 36 --lng 12',
  'inventory 선크림 --lat 3e1 --lng 127',
  'inventory 샴푸 --includeSoldOut no',
  'stores --limit -1',
  'today-deals 테스트',
  'today-deals --timeoutMs 0',
  'today-deals --keyword 강남',
])('잘못된 옵션을 조회 전에 거부한다 (%s)', async (args) => {
  const result = await invoke(('oliveyoung-' + args).split(' '));
  expect(result.exit).toBe(1);
  expect(result.error).not.toBe('');
  expect(result.fetchImpl).not.toHaveBeenCalled();
});

it('한글과 특수문자를 그대로 전송하고 --json 응답을 유지한다', async () => {
  const args = [
    'oliveyoung-products',
    '민감성',
    '크림&팩',
    '--page',
    '2',
    '--includeSoldOut',
    '--json',
  ];
  const { fetchImpl, output } = await invoke(args, { products: [] });
  const url = new URL(String(fetchImpl.mock.calls[0][0]));
  expect(url.origin + url.pathname).toBe(DEFAULT_BASE_URL + '/api/oliveyoung/products');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    keyword: '민감성 크림&팩',
    page: '2',
    includeSoldOut: 'true',
  });
  expect(JSON.parse(output)).toEqual({ success: true, data: { products: [] } });
});

it('검색 기준과 매장 재고를 구분하고 수량을 확인한 매장을 먼저 표시한다', async () => {
  const fields = { goodsName: '선크림', goodsNumber: 'A', priceToPay: 12000 };
  const products = [
    {
      ...fields,
      stockSource: 'nearby_store',
      stockStatus: 'in_stock',
      storeInventory: {
        stores: [
          { storeName: '강남점' },
          { storeName: '역삼점', stockLabel: '재고 3개', stockStatus: 'in_stock' },
          ...Array.from({ length: 4 }, () => ({ storeName: '다른점' })),
        ],
      },
    },
    {
      ...fields,
      stockSource: 'nearby_store',
      stockStatus: 'unknown',
      storeInventory: { stores: [] },
    },
    ...Array.from({ length: 4 }, () => ({ ...fields, stockStatus: 'out_of_stock' })),
  ];
  const { output } = await invoke(
    [
      'oliveyoung-inventory',
      '--keyword',
      '선크림',
      '--lat',
      '37.5',
      '--lng',
      '127',
      '--stockCheckLimit',
      '2',
      '--storeLimit',
      '0',
      '--includeSoldOut',
      'false',
    ],
    { inventory: { products, stockCheckedCount: 2, stockUncheckedCount: 4, unknownStockCount: 1 } },
  );
  for (const phrase of [
    '선크림 [A] / 12000원',
    '재고 일부',
    '매장 조회 생략 4개',
    '전체 검색 기준 품절',
    '조회 매장 기준 재고 미확인',
    '역삼점 / 재고 3개',
    '6곳 중 5곳',
    '재고를 확인한 매장이 없습니다',
    '5개까지 표시',
  ])
    expect(output).toContain(phrase);
  expect(output.indexOf('역삼점')).toBeLessThan(output.indexOf('강남점'));
});

it('전역 검색과 개별 매장 검색 결과를 표시한다', async () => {
  expect((await invoke(['oliveyoung-products', '크림'], { products: [] })).output).toContain(
    '상품 0개',
  );
  expect((await invoke(['oliveyoung-products', 'true'])).output).toContain('상품 0개');
  const result = await invoke(['oliveyoung-stores', '강남', '--limit', '1'], {
    stores: [{ storeName: '강남점' }],
  });
  expect(result.output).toContain('강남점');
});

it('오특의 가격 조건, 품절, 목록 잘림과 예고 미확인을 표시한다', async () => {
  const data = {
    date: '2026-12-26',
    truncated: true,
    brandDeals: [],
    upcomingDeals: null,
    todayDeals: [{ goodsNo: 'B1', name: '립밤', price: 1000, priceFrom: true, soldOut: true }],
  };
  const { output } = await invoke(['oliveyoung-today-deals'], data);
  for (const phrase of [
    '특가 일부 조회',
    '끝까지 확인하지 못했습니다',
    '2026-12-26',
    '립밤 [B1]',
    '옵션별 최저가',
    '일시품절',
    '다음 특가 예고를 확인하지 못했습니다',
  ])
    expect(output).toContain(phrase);
  const all = await invoke(['get', '/api/oliveyoung/today-deals'], {
    ...data,
    truncated: false,
    upcomingDeals: [{ name: '신상품' }],
  });
  expect(all.output).toContain('신상품');
});
