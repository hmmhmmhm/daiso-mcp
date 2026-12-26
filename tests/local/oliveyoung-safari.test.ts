import { afterEach, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLocalMcpServer } from '../../src/local/mcp.js';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { DEFAULT_BASE_URL } from '../../src/cli/constants.js';
import { withOliveyoungWindow } from '../../src/local/oliveyoungSafari.js';
import * as native from '../../src/local/safariWindow.js';
import * as browser from '../../src/local/oliveyoungPage.js';
import { OLIVEYOUNG_API as API } from '../../src/services/oliveyoung/api.js';

const enabled = { DAISO_OLIVEYOUNG_SAFARI: '1' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function install() {
  const close = vi.fn(async () => {});
  const open = vi
    .spyOn(native, 'openOliveyoungWindow')
    .mockImplementation(async () => ({ url: API.BASE_URL, evaluate: vi.fn(), close }));
  const paths: string[] = [];
  const read = vi.spyOn(browser, 'readOliveyoungPage').mockImplementation(async (_page, path) => {
    paths.push(path);
    if (path === API.PRODUCT_SEARCH_PATH)
      return {
        status: 'SUCCESS',
        data: { serachList: [{ goodsNumber: 'fake', goodsName: '모의 상품' }] },
      };
    if (path === API.STOCK_GOODS_INFO_PATH)
      return { status: 'SUCCESS', data: { goodsInfo: { masterGoodsNumber: 'master' } } };
    return {
      status: 'SUCCESS',
      data: { storeList: [{ storeCode: 's', storeName: '모의 매장', remainQuantity: 3 }] },
    };
  });
  return { open, paths, read, close };
}

it('CLI와 MCP는 각각 한 창에서 여러 재고 조회를 마치고 창을 정리한다', async () => {
  vi.stubEnv('DAISO_OLIVEYOUNG_SAFARI', '1');
  const { open, paths, close } = install();
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const cli = createLocalCliFetch(() => enabled);
  const cliResult = await cli(DEFAULT_BASE_URL + '/api/oliveyoung/inventory?keyword=상품');
  const { data } = await cliResult.json();
  const client = new Client({ name: 'local-store', version: '1' });
  const server = createLocalMcpServer();
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(a), server.connect(b)]);
    const mcp = await client.callTool({
      name: 'check_inventory',
      arguments: { service: 'oliveyoung', keyword: '상품' },
    });
    expect(mcp.isError).not.toBe(true);
    for (const result of [data, mcp.structuredContent]) {
      expect(result).toMatchObject({
        inventory: {
          stockCheckedCount: 1,
          products: [
            { storeInventory: { stores: [{ remainQuantity: 3, stockStatus: 'in_stock' }] } },
          ],
        },
      });
    }
    const calls = [
      API.STORE_FINDER_PATH,
      API.PRODUCT_SEARCH_PATH,
      API.STOCK_GOODS_INFO_PATH,
      API.STOCK_STORES_PATH,
    ];
    expect(paths).toEqual([...calls, ...calls]);
    expect(open).toHaveBeenCalledTimes(2);
    expect(close).toHaveBeenCalledTimes(2);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});

it('기본값과 임의의 쿼리 매개변수로 Safari를 켤 수 없다', async () => {
  const { open } = install();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ status: 'SUCCESS', data: { storeList: [] } })),
  );
  const cli = createLocalCliFetch(() => ({}));
  await cli(DEFAULT_BASE_URL + '/api/oliveyoung/stores?DAISO_OLIVEYOUNG_SAFARI=1');
  expect(open).not.toHaveBeenCalled();
  const opted = createLocalCliFetch(() => enabled);
  await opted(DEFAULT_BASE_URL + '/api/oliveyoung/products');
  expect(open).not.toHaveBeenCalled();
});

it('주소별 조회 실패 시 중단하고 예전 결과와 재고 수량을 반환하지 않는다', async () => {
  const { open, close, read } = install();
  const cli = createLocalCliFetch(() => enabled);
  await cli(DEFAULT_BASE_URL + '/api/oliveyoung/stores');
  read.mockRejectedValue(new Error('원본 오류'));
  for (const path of ['stores', 'inventory?keyword=상품', 'today-deals']) {
    const result = await cli(DEFAULT_BASE_URL + '/api/oliveyoung/' + path);
    expect(await result.json()).toMatchObject({ success: false, error: { message: '원본 오류' } });
  }
  expect(open).toHaveBeenLastCalledWith(true);
  expect(close).toHaveBeenCalledTimes(4);
  expect(read).toHaveBeenCalledTimes(4);
});

it('취소, 동시 호출과 조기 오류에서 다음 읽기와 전역 리스너를 남기지 않는다', async () => {
  const { open, read, close } = install();
  const listeners = process.listenerCount('SIGINT');
  await expect(
    withOliveyoungWindow((get) => get(API.STORE_FINDER_PATH, {}, 5000, AbortSignal.abort())),
  ).rejects.toThrow('취소');
  expect(open).not.toHaveBeenCalled();
  read.mockRejectedValueOnce(new Error('조회 중단'));
  await expect(
    withOliveyoungWindow((get) =>
      Promise.all([get(API.STORE_FINDER_PATH, {}, 5000), get(API.PRODUCT_SEARCH_PATH, {}, 5000)]),
    ),
  ).rejects.toThrow('조회 중단');
  expect(close).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledOnce();
  expect(process.listenerCount('SIGINT')).toBe(listeners);
});

it('창 확인 오류가 조회 오류를 지우지 않고 리스너는 항상 제거된다', async () => {
  const { read, close } = install();
  const count = process.listenerCount('SIGTERM');
  close.mockRejectedValue(new Error('정리 실패'));
  const query = () => withOliveyoungWindow((get) => get(API.STORE_FINDER_PATH, {}, 5000));
  await expect(query()).rejects.toThrow('정리 실패');
  read.mockRejectedValueOnce(new Error('HTTP 403'));
  await expect(query()).rejects.toThrow('HTTP 403 정리 실패');
  read.mockRejectedValueOnce('읽기 오류');
  await expect(query()).rejects.toThrow('정리 실패');
  expect(process.listenerCount('SIGTERM')).toBe(count);
});

it('탭은 닫히고 창 ID만 남으면 조회 결과와 별도로 실패 사실을 경고한다', async () => {
  const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { open, read } = install();
  open.mockResolvedValue({ url: API.BASE_URL, evaluate: vi.fn(), close: async () => 'empty' });
  const invoke = () => withOliveyoungWindow((get) => get(API.STORE_FINDER_PATH, {}, 5000));
  await expect(invoke()).resolves.toMatchObject({ status: 'SUCCESS' });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('전용 탭 0개'));
  read.mockRejectedValueOnce(new Error('조회 중단'));
  await expect(invoke()).rejects.toThrow('조회 중단 Safari 창 종료 확인 실패');
});
