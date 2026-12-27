import { createContext, runInContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { oliveyoungProducts } from '../../src/cli/oliveyoungRenderer.js';
import * as native from '../../src/local/safariWindow.js';
import { listOliveyoungCli } from '../../src/local/oliveyoungListings.js';

const cli = createLocalCliFetch(() => ({ DAISO_OLIVEYOUNG_SAFARI: '1' }));
const prefix = DEFAULT_BASE_URL + '/api/oliveyoung/';
const url = prefix + 'products?source=website&keyword=상품';
const store = prefix + 'stores?source=website&keyword=강남';
const card = {
  code: 'A000000000010',
  text: '모의 선크림\n기존 정가\n20,000원\n할인율5%현재 판매가19,000원',
};
const sold = { code: 'A000000000011', text: '수분크림\n현재 판매가200원\n일시품절' };
const shop = {
  code: 'D123',
  text: '강남점\n서울특별시 강남구 강남대로 100\n주차가능',
  enabled: true,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function install() {
  const evaluate = vi.fn<native.SafariWindow['evaluate']>();
  const close = vi.fn(async () => {});
  const open = vi
    .spyOn(native, 'openOliveyoungWindow')
    .mockResolvedValue({ url: '', close, evaluate });
  return { open, close, evaluate };
}

async function mcp(name: string, args: Record<string, unknown>, enabled = '1') {
  vi.stubEnv('DAISO_OLIVEYOUNG_SAFARI', enabled);
  const client = new Client({ name: 'local', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    return await client.callTool({
      name,
      arguments: { service: 'oliveyoung', source: 'website', ...args },
    });
  } finally {
    await client.close();
    await server.close();
  }
}

it('CLI와 MCP는 설정 없는 브라우저를 요청 인수로 켜지 않는다', async () => {
  const { open } = install();
  const res = await createLocalCliFetch(() => ({}))(url);
  expect(res.status).toBe(503);
  expect(await res.text()).toContain('daiso setup oliveyoung safari');
  const result = await mcp('search_products', { keyword: '테스트' }, '0');
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result)).toContain('daiso setup oliveyoung safari');
  expect(open).not.toHaveBeenCalled();
});

it.each([
  url.replace('website', 'other'),
  url + '&size=21',
  url + '&page=2',
  url + '&sort=03',
  url + '&includeSoldOut=yes',
  store + '&lat=37',
  store + '&pageIdx=2',
  store + '%00',
  prefix + 'inventory?source=website',
  prefix + 'stores?source=website',
])('공개 화면이 지원하지 않는 요청은 창을 열기 전에 거절한다 %s', async (path) => {
  const { open } = install();
  expect((await cli(path)).status).toBe(400);
  expect(open).not.toHaveBeenCalled();
});

it('브라우저 조회기로 직접 넘긴 다른 경로도 매장 검색으로 해석하지 않는다', async () => {
  const { open } = install();
  const controller = new AbortController();
  const target = new URL(prefix + 'inventory?source=website&keyword=선크림');
  const response = await listOliveyoungCli(target, true, controller.signal);
  expect(response.status).toBe(400);
  expect(await response.text()).toContain('OLIVEYOUNG_WEBSITE_FAILED');
  expect(open).not.toHaveBeenCalled();
});

it('조회 외의 메서드는 실행하지 않는다', async () => {
  const { open } = install();
  expect((await cli(url, { method: 'POST' })).ok).toBe(false);
  expect(open).not.toHaveBeenCalled();
});

it('광고, 중복, 품절 상품을 제외하고 판매가와 매장 확인 주소를 분리한다', async () => {
  const { evaluate, open, close } = install();
  const cards = [sold, card, card].map((item) => ({
    offsetWidth: 50,
    offsetHeight: 100,
    closest: (selector: string) => selector.includes('list-prd'),
    getAttribute: () => item.code,
    querySelector: () => ({ innerText: item.text }),
  }));
  const context = createContext({
    document: {
      readyState: 'complete',
      title: '',
      body: { innerText: '검색 결과\n총 1,234개' },
      querySelectorAll: () => [{ ...cards[0], closest: () => true }, ...cards],
    },
  });
  evaluate
    .mockResolvedValueOnce('waiting')
    .mockImplementation(async (expr) => runInContext(expr, context));
  const { data } = await (await cli(url + '&includeSoldOut=false')).json();
  expect(open).toHaveBeenCalledWith({ search: '상품' });
  expect(data).toMatchObject({
    totalCount: 1234,
    truncated: true,
    count: 1,
    products: [
      {
        goodsName: '모의 선크림',
        goodsNumber: card.code,
        priceToPay: 19000,
        originalPrice: 20000,
        discountRate: 5,
        inStock: null,
        o2oRemainQuantity: null,
        stockStatus: 'unknown',
      },
    ],
  });
  const text = oliveyoungProducts(data).join('\n');
  expect(text).toContain('재고 미확인');
  expect(text).toContain('https://m.oliveyoung.co.kr/m/mtn/store/find-store?goodsNo=' + card.code);
  expect(close).toHaveBeenCalledTimes(1);
});

it('MCP의 품절 포함과 개수 상한을 적용하고 공개되지 않은 원가를 만들지 않는다', async () => {
  const { evaluate, close } = install();
  evaluate.mockResolvedValue(JSON.stringify({ total: 2, rows: [sold, card] }));
  const res = await mcp('search_products', { keyword: '크림', size: 1, includeSoldOut: true });
  expect(res.structuredContent).toMatchObject({
    count: 1,
    keyword: '크림',
    standard: { products: [{ code: sold.code, price: 200 }] },
    products: [
      { goodsNumber: sold.code, priceToPay: 200, originalPrice: null, discountRate: null },
    ],
  });
  expect(close).toHaveBeenCalledTimes(1);
});

it('공식 픽업매장 검색창에만 입력하고 매장은 선택하지 않는다', async () => {
  const { evaluate, open, close } = install();
  class Field {
    offsetWidth = 20;
    offsetHeight = 10;
    placeholder = '매장, 지역 이름 검색';
    text = '';
    get value() {
      return this.text;
    }
    set value(next: string) {
      this.text = next;
    }
    focus = vi.fn();
    dispatchEvent = vi.fn();
  }
  const field = new Field();
  const button = { disabled: false, click: vi.fn(), offsetWidth: 20, offsetHeight: 10 };
  const context = createContext({
    Event,
    HTMLInputElement: Field,
    document: {
      readyState: 'complete',
      title: '',
      body: { innerText: '픽업매장 찾기\n매장 목록' },
      querySelector: () => button,
      querySelectorAll: (selector: string) =>
        selector.includes('input')
          ? [field]
          : [
              { ...button, innerText: shop.text, querySelector: () => ({ value: 'D123' }) },
              {
                ...button,
                innerText: shop.text.replace('강남점', '역삼점') + '\n픽업불가',
                querySelector: () => ({ value: 'on' }),
              },
              {
                ...button,
                innerText: shop.text.replace('강남점', '서초점'),
                querySelector: () => null,
              },
            ],
    },
  });
  evaluate.mockImplementation(async (expr) => runInContext(expr, context));
  const keyword = '강남"); throw 1; ("';
  const result = await mcp('find_stores', { keyword, limit: 3 });
  expect(open).toHaveBeenCalledWith({ pickup: true });
  expect(field.text).toBe(keyword);
  expect(field.dispatchEvent).toHaveBeenCalledTimes(1);
  expect(button.click).toHaveBeenCalledTimes(1);
  expect(result.structuredContent).toMatchObject({
    keyword,
    location: null,
    count: 3,
    totalCount: null,
    stores: [
      {
        storeName: '강남점',
        storeCode: 'D123',
        latitude: null,
        pickupYn: true,
        o2oRemainQuantity: null,
      },
      { storeName: '역삼점', storeCode: '', pickupYn: false },
      { storeName: '서초점', pickupYn: null },
    ],
  });
  expect(close).toHaveBeenCalledTimes(1);
});

it.each([
  'invalid',
  'blocked',
  'invalid json',
  JSON.stringify({ total: 0, rows: [card] }),
  JSON.stringify({ total: 1, rows: [{ ...card, text: '가격 정보 없음' }] }),
  JSON.stringify({ total: 1, rows: [{ ...card, text: '기존 정가100원 현재 판매가200원' }] }),
  JSON.stringify({ total: 1, rows: [sold] }),
])('차단 또는 모순된 상품 정보는 품절이나 0건으로 반환하지 않는다 %s', async (raw) => {
  const { evaluate, close } = install();
  evaluate.mockResolvedValue(raw);
  const res = await cli(url);
  expect(res.status).toBe(502);
  expect(await res.text()).toContain(raw === 'blocked' ? '중단' : '확인하지 못했습니다');
  expect(close).toHaveBeenCalledTimes(1);
  expect(evaluate).toHaveBeenCalledTimes(1);
});

it.each(
  [
    [],
    [{ ...shop, text: '픽업불가\n서울특별시 강남구 10' }],
    [{ ...shop, text: '서울 강남구 10' }],
    [{ ...shop, code: 'on' }],
  ].map((rows) => ({ rows })),
)('확인되지 않은 지점 응답을 거절한다 %j', async ({ rows }) => {
  const { evaluate } = install();
  evaluate.mockResolvedValueOnce('sent').mockResolvedValue(JSON.stringify(rows));
  expect((await cli(store)).status).toBe(502);
});

it('검색 대기, 취소와 예외를 구분해 실패를 반환한다', async () => {
  const { evaluate, open } = install();
  evaluate
    .mockResolvedValueOnce('unexpected')
    .mockRejectedValueOnce('unhandled')
    .mockResolvedValue('waiting');
  expect((await cli(store)).status).toBe(502);
  expect(await (await cli(url)).text()).not.toContain('unhandled');
  expect((await cli(url + '&timeoutMs=10')).status).toBe(504);
  expect((await cli(url, { signal: AbortSignal.abort() })).status).toBe(408);
  expect(open).toHaveBeenCalledTimes(3);
});
