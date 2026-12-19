/** 요청한 점포만 집계합니다. 미응답이나 충돌은 확인된 0개와 구분합니다. */
import { recordInventoryQuantity } from '../inventoryQuantity.js';
import type { Emart24StockByStoreResponse } from './types.js';

export function matchEmart24Quantities(
  requested: string[],
  pluCd: string,
  response: Emart24StockByStoreResponse,
) {
  const product = response.storeGoodsInfo?.pluCd;
  if (product && String(product).trim() !== pluCd) {
    throw new Error('이마트24 재고 응답의 상품 코드가 요청과 달라 수량을 확인할 수 없습니다.');
  }

  const expected = new Set(requested);
  const quantities = new Map<string, number | null>();
  for (const item of response.storeGoodsQty ?? []) {
    const code = String(item.BIZNO ?? '').trim();
    if (!expected.has(code)) continue;
    recordInventoryQuantity(quantities, code, item.BIZQTY);
  }

  const unknownStoreCodes: string[] = [];
  let inStockCount = 0;
  let outOfStockCount = 0;
  for (const code of expected) {
    const qty = quantities.get(code);
    if (qty === undefined || qty === null) unknownStoreCodes.push(code);
    else if (qty === 0) outOfStockCount++;
    else inStockCount++;
  }

  return {
    quantities,
    summary: {
      requestedStoreCount: expected.size,
      confirmedStoreCount: inStockCount + outOfStockCount,
      inStockCount,
      outOfStockCount,
      unknownStockCount: unknownStoreCodes.length,
      unknownStoreCodes,
    },
  };
}
