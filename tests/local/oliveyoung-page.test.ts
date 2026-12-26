import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { readOliveyoungPage, remaining } from '../../src/local/oliveyoungPage.js';
import type { SafariWindow } from '../../src/local/safariWindow.js';
import { OLIVEYOUNG_API as API } from '../../src/services/oliveyoung/api.js';
import { fetchOliveyoungTodayDeals } from '../../src/services/oliveyoung/todayDeals.js';
import { requestOliveyoung } from '../../src/services/oliveyoung/transport.js';

function mockPage(document: object = {}, fetch = vi.fn()) {
  const scrollTo = vi.fn();
  const context = createContext({
    document: { readyState: 'complete', body: { innerText: '매장 찾기' }, ...document },
    window: { scrollTo, innerHeight: 500, scrollY: 1500 },
    fetch,
    AbortSignal,
    atob,
    TextDecoder,
  });
  const page = {
    url: API.BASE_URL,
    evaluate: vi.fn(async (expression: string) => runInContext(expression, context)),
    close: vi.fn(),
  };
  return { page, fetch, scrollTo };
}
const until = () => Date.now() + 5000;
function read(page: SafariWindow, path = String(API.PRODUCT_SEARCH_PATH), body = {}) {
  return readOliveyoungPage(page, path, body, until());
}

afterEach(() => vi.restoreAllMocks());

it('고정 API 외의 주소와 과도한 입력은 실행하지 않는다', async () => {
  const { page, fetch } = mockPage();
  await expect(read(page, 'https://example.com')).rejects.toThrow('확인');
  await expect(read(page, API.PRODUCT_SEARCH_PATH, { keyword: 'a'.repeat(50000) })).rejects.toThrow(
    '너무 깁니다',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('상품 검색어를 실행 코드와 분리하고 쿠키와 경로 변경을 허용하지 않는다', async () => {
  const { page, fetch } = mockPage();
  const keyword = '선크림"); window.bad = true; //\\n한글';
  const response = {
    status: 'SUCCESS',
    data: {
      searchList: [
        {
          goodsNumber: 'A',
          goodsName: keyword,
          priceToPay: 20,
          originalPrice: 20,
          discountRate: 0,
          o2oStockFlag: true,
          o2oRemainQuantity: 1,
        },
      ],
    },
  };
  fetch.mockResolvedValue(Response.json(response));
  await expect(read(page, API.PRODUCT_SEARCH_PATH, { keyword })).resolves.toEqual(response);
  const [path, options] = fetch.mock.calls[0];
  expect(path).toBe(API.PRODUCT_SEARCH_PATH);
  expect(options).toMatchObject({ credentials: 'omit', redirect: 'error', method: 'POST' });
  expect(JSON.parse(Buffer.from(options.body).toString())).toEqual({ keyword });
  expect(page.evaluate.mock.calls.flat().join('')).not.toContain(keyword);
});

it.each([
  [API.PRODUCT_SEARCH_PATH, { serachList: [] }],
  [
    API.STOCK_STORES_PATH,
    { storeList: [{ storeCode: 'A', storeName: 'B', salesStoreYn: true, remainQuantity: 0 }] },
  ],
  [API.STORE_FINDER_PATH, { storeList: [] }],
  [API.STOCK_GOODS_INFO_PATH, { goodsInfo: { masterGoodsNumber: 'X' } }],
] as const)('정상 %s 응답은 원문대로 돌려준다', async (path, data) => {
  const { page, fetch } = mockPage();
  fetch.mockResolvedValue(Response.json({ status: 'SUCCESS', data }));
  expect((await read(page, path)).data).toEqual(data);
});

it.each([
  [API.STORE_FINDER_PATH, new Response('private', { status: 403 }), 'HTTP 403'],
  [API.STOCK_GOODS_INFO_PATH, Response.json({ status: 'SUCCESS', data: {} }), '확인'],
  [API.STORE_FINDER_PATH, Response.json({ status: 'SUCCESS', data: {} }), '확인'],
  [API.PRODUCT_SEARCH_PATH, Response.json({ status: 'SUCCESS', data: {} }), '확인'],
  [API.STORE_FINDER_PATH, Response.json({ status: 'SUCCESS' }), '확인'],
  [API.PRODUCT_SEARCH_PATH, Response.json({ status: 'ERROR' }), '확인'],
  [API.STORE_FINDER_PATH, Response.json({ status: 'SUCCESS', data: { storeList: [{}] } }), '확인'],
  [
    API.STOCK_STORES_PATH,
    Response.json({ status: 'SUCCESS', data: { storeList: [{ storeName: 'X' }] } }),
    '확인',
  ],
  [API.STORE_FINDER_PATH, new Response('<html>private</html>'), '확인'],
] as const)('거절과 형식 변경을 빈 결과로 바꾸지 않는다 (%s)', async (path, response, hint) => {
  const { page, fetch } = mockPage();
  fetch.mockResolvedValue(response);
  await expect(read(page, path)).rejects.toThrow(hint);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('브라우저의 오류와 확인 화면은 공개 오류 문구만 남긴다', async () => {
  const { page, fetch } = mockPage();
  fetch.mockRejectedValue(new Error('private'));
  await expect(read(page)).rejects.toThrow('확인');
  const denied = mockPage({ title: 'Access Denied' });
  await expect(read(denied.page)).rejects.toThrow('확인');
  expect(denied.fetch).not.toHaveBeenCalled();
});

it('시간과 취소를 호출 전과 대기 후에도 확인한다', async () => {
  expect(() => remaining(until(), AbortSignal.abort())).toThrow('취소');
  expect(() => remaining(Date.now())).toThrow('초과');
  expect(() => remaining(NaN)).toThrow('초과');
  const { page } = mockPage({ readyState: 'loading' });
  await expect(
    readOliveyoungPage(page, API.STOCK_STORES_PATH, {}, Date.now() + 40),
  ).rejects.toThrow('초과');
});

const html = (name: string) =>
  readFileSync(
    new URL('../../tests/fixtures/oliveyoung/today-deals-' + name + '.html', import.meta.url),
    'utf8',
  ).replaceAll('data-ref-goodsNo', 'data-ref-goodsno');
const cards = (name: string) =>
  [...html(name).matchAll(/<li data-impression="[\s\S]*?<\/li>/g)].map(([outerHTML]) => ({
    outerHTML,
  }));

it('오특 DOM을 스크롤하고 이미 본 10개를 제외한 다음 카드를 읽는다', async () => {
  const list = { children: cards('list-1') };
  const brand = { outerHTML: html('page'), querySelector: () => true };
  const { page, scrollTo } = mockPage({
    body: { scrollHeight: 10 },
    querySelector: (selector: string) =>
      selector === '#todaySpecial-container'
        ? list
        : selector === '.today_specials_inner'
          ? { querySelector: () => brand }
          : undefined,
  });
  scrollTo.mockImplementation(() => list.children.push(...cards('list-3')));
  const data = await fetchOliveyoungTodayDeals({
    localRead: (path, body) => read(page, path, body),
  });
  expect(data.brandDeals).toHaveLength(4);
  expect(data.todayDeals.length).toBeGreaterThan(10);
  expect(data.truncated).toBe(false);
  expect(scrollTo).toHaveBeenCalledTimes(1);
});

it('오특 목록이 바닥에서 멈추면 한 번 위로 이동한 뒤 새 카드만 읽는다', async () => {
  const list = { children: cards('list-1') };
  expect(list.children).toHaveLength(10);
  const { page, scrollTo } = mockPage({
    body: { scrollHeight: 2000 },
    querySelector: () => list,
  });
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  scrollTo.mockImplementation((_, y) => {
    clock.mockReturnValue(now + 1500);
    if (y === 1000) list.children.push(...cards('list-3'));
  });
  const result = await read(page, API.TODAY_DEALS_LIST_PATH, { date: '20261226', pageIdx: 2 });
  expect(result.data?.html).toBe(cards('list-3').map((item) => item.outerHTML).join(''));
  expect(scrollTo.mock.calls).toEqual([[0, 2000], [0, 1000]]);
});

it('오특 다음 카드가 끝내 나오지 않으면 위치를 한 번만 조정한 뒤 중단한다', async () => {
  const list = { children: cards('list-1') };
  const { page, scrollTo } = mockPage({
    body: { scrollHeight: 2000 },
    querySelector: () => list,
  });
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  scrollTo.mockImplementation(() => clock.mockReturnValue(now + scrollTo.mock.calls.length * 1300));
  const result = await read(page, API.TODAY_DEALS_LIST_PATH, { date: '20261226', pageIdx: 2 });
  expect(result.data).toEqual({ html: '', truncated: true });
  expect(scrollTo.mock.calls).toEqual([[0, 2000], [0, 1000], [0, 2000]]);
});

it('추가 로드가 멈추면 목록을 다 읽었다고 표시하지 않는다', async () => {
  const { page } = mockPage();
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now);
  page.evaluate.mockImplementation(async (text) => {
    if (text.includes('readyState')) return 'ready';
    if (text.includes('today_specials_inner')) return html('page');
    if (text.includes('slice(0,')) return html('list-1');
    vi.mocked(Date.now).mockReturnValue(now + 3600);
    return 'waiting';
  });
  const data = await fetchOliveyoungTodayDeals({
    localRead: (path, body) => read(page, path, body),
  });
  expect(data.todayDeals).toHaveLength(10);
  expect(data.truncated).toBe(true);
});

it('릴레이가 있으면 브라우저를 자동으로 사용하지 않는다', async () => {
  const localRead = vi.fn();
  await expect(
    requestOliveyoung(API.STORE_FINDER_PATH, {}, { localRead, relayUrl: 'invalid' }),
  ).rejects.toThrow('URL');
  expect(localRead).not.toHaveBeenCalled();
  await requestOliveyoung(API.STORE_FINDER_PATH, {}, { localRead });
  expect(localRead).toHaveBeenCalledWith(API.STORE_FINDER_PATH, {}, 60000, undefined);
});
