/** 실제 수량과 공식 웹의 매장 일치 여부를 구분합니다. */
import type { SevenElevenStockResult } from './types.js';

export function sevenStockSummary(result: SevenElevenStockResult) {
  const confirmed = result.stores.filter(
    (store) => Number.isSafeInteger(store.stockQuantity) && store.stockQuantity >= 0,
  );
  const unknown = result.stores.length - confirmed.length;
  return {
    confirmedStoreCount: confirmed.length,
    unknownStoreCount: unknown,
    ...(result.storeSource === 'official_website' && result.stores.length > 0 && !confirmed.length
      ? { unavailableReason: 'store_code_unavailable' }
      : {}),
  };
}
