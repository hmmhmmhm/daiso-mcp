import { beforeEach, expect, it, vi } from 'vitest';
const request = vi.hoisted(() => vi.fn());
vi.mock('../../../src/services/oliveyoung/transport.js', () => ({ requestOliveyoung: request }));
import {
  __testOnlyClearOliveyoungCaches,
  fetchOliveyoungProducts,
  fetchOliveyoungStores,
  enrichOliveyoungProductsWithNearbyStoreInventory,
} from '../../../src/services/oliveyoung/client.js';
const productsParams = { keyword: '선크림', page: 1, size: 1, sort: '01', includeSoldOut: false };
const storesParams = { latitude: 37.5, longitude: 127, pageIdx: 1, searchWords: '' };
const enrichParams = { latitude: 37.5, longitude: 127, storeKeyword: '', maxProducts: 1 };
beforeEach(() => {
  request.mockReset();
  __testOnlyClearOliveyoungCaches();
});
it.each(['products', 'stores'])(
  'fresh %s rejects upstream failure after warming stale fallback',
  async (operation) => {
    request.mockResolvedValueOnce({ status: 'SUCCESS', data: {} });
    const call = () =>
      operation === 'products'
        ? fetchOliveyoungProducts(productsParams)
        : fetchOliveyoungStores(storesParams);
    await call();
    request.mockRejectedValue(new Error('upstream blocked'));
    await expect(
      operation === 'products'
        ? fetchOliveyoungProducts(productsParams, { bypassCache: true })
        : fetchOliveyoungStores(storesParams, { bypassCache: true }),
    ).rejects.toThrow('upstream blocked');
  },
);
it('fresh inventory re-reads product identifiers and propagates stock failures', async () => {
  request.mockResolvedValueOnce({
    status: 'SUCCESS',
    data: { serachList: [{ goodsNumber: 'A1' }] },
  });
  const products = (await fetchOliveyoungProducts(productsParams)).products;
  request
    .mockResolvedValueOnce({ status: 'SUCCESS', data: { goodsInfo: { masterGoodsNumber: 'M1' } } })
    .mockResolvedValueOnce({ status: 'SUCCESS', data: { storeList: [] } });
  await enrichOliveyoungProductsWithNearbyStoreInventory(products, enrichParams);
  request
    .mockResolvedValueOnce({ status: 'SUCCESS', data: { goodsInfo: { masterGoodsNumber: 'M1' } } })
    .mockRejectedValueOnce(new Error('stock blocked'));
  await expect(
    enrichOliveyoungProductsWithNearbyStoreInventory(products, enrichParams, { bypassCache: true }),
  ).rejects.toThrow('stock blocked');
  expect(request.mock.calls.filter(([path]) => path.endsWith('stock-goods-info-v3'))).toHaveLength(
    2,
  );
});
it('fresh inventory propagates identifier lookup failures', async () => {
  request.mockResolvedValueOnce({
    status: 'SUCCESS',
    data: { serachList: [{ goodsNumber: 'A1' }] },
  });
  const products = (await fetchOliveyoungProducts(productsParams)).products;
  request.mockRejectedValueOnce(new Error('goods blocked'));
  await expect(
    enrichOliveyoungProductsWithNearbyStoreInventory(products, enrichParams, { bypassCache: true }),
  ).rejects.toThrow('goods blocked');
});
it('fresh inventory rejects a missing identifier rather than returning unchecked inventory', async () => {
  request.mockResolvedValueOnce({
    status: 'SUCCESS',
    data: { serachList: [{ goodsNumber: 'A1' }] },
  });
  const products = (await fetchOliveyoungProducts(productsParams)).products;
  request.mockResolvedValueOnce({ status: 'SUCCESS', data: { goodsInfo: {} } });
  await expect(
    enrichOliveyoungProductsWithNearbyStoreInventory(products, enrichParams, { bypassCache: true }),
  ).rejects.toThrow('상품 식별자');
});

it('빈 매장 목록과 수량이 없는 상품을 품절로 해석하지 않는다', async () => {
  request
    .mockResolvedValueOnce({ data: { searchList: [
      { goodsNumber: 'A' },
      { goodsNumber: 'B', o2oStockFlag: false, o2oRemainQuantity: -1 },
      { goodsNumber: 'C', o2oStockFlag: false, o2oRemainQuantity: 0 },
      { goodsNumber: 'D', o2oRemainQuantity: 0 },
    ] } })
    .mockResolvedValueOnce({ data: { goodsInfo: { masterGoodsNumber: 'M' } } })
    .mockResolvedValueOnce({ data: { storeList: [] } });
  const { products } = await fetchOliveyoungProducts(productsParams);
  expect(products.map((item) => item.stockStatus)).toEqual(['unknown', 'unknown', 'out_of_stock', 'unknown']);
  expect(products[0]).toMatchObject({ o2oStockFlag: null, o2oRemainQuantity: null });
  const result = await enrichOliveyoungProductsWithNearbyStoreInventory([products[2]], enrichParams);
  expect(result.products[0]).toMatchObject({ stockStatus: 'unknown', stockSource: 'nearby_store' });
});

it('이전 매장 목록이나 상품 정보를 보여줄 때 잔여 수량을 재사용하지 않는다', async () => {
  request
    .mockResolvedValueOnce({ data: { storeList: [{ o2oRemainQuantity: 3 }] } })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ data: { searchList: [{ o2oRemainQuantity: 1 }] } })
    .mockRejectedValueOnce(new Error('offline'));
  expect((await fetchOliveyoungStores(storesParams)).stores[0].o2oRemainQuantity).toBe(3);
  expect((await fetchOliveyoungStores(storesParams)).stores[0].o2oRemainQuantity).toBeNull();
  expect((await fetchOliveyoungProducts(productsParams)).products[0].inStock).toBe(true);
  expect((await fetchOliveyoungProducts(productsParams)).products[0]).toMatchObject({
    o2oRemainQuantity: null, o2oStockFlag: null, stockStatus: 'unknown',
  });
});
