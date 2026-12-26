/** 점포별 재고를 순서대로 조회하고 접근 거절이나 한도 초과가 발생하면 멈춥니다. */
import type { SevenElevenStockError, SevenElevenStockStore, SevenElevenStore } from './types.js';

export interface StockApiAttemptResult {
  stores: SevenElevenStockStore[] | null;
  error: SevenElevenStockError | null;
}

export async function requestStockStoresIndividually(
  stores: SevenElevenStore[],
  request: (store: SevenElevenStore) => Promise<StockApiAttemptResult>,
): Promise<StockApiAttemptResult> {
  const stockStores: SevenElevenStockStore[] = [];
  let error: SevenElevenStockError | null = null;
  for (const store of stores) {
    // 오류를 던지는 중계 전송은 즉시 중단하고 일반 API 오류는 결과에 보존합니다.
    const result = await request(store);
    // 다른 점포의 행을 섞거나 중복 수량이 충돌할 때 마지막 값으로 덮어쓰지 않습니다.
    const rows = result.stores?.filter((row) => row.storeCode === store.storeCode);
    if (rows?.length && rows.every((row) => row.stockQuantity === rows[0].stockQuantity)) {
      stockStores.push(rows[0]);
    }
    if (result.error?.httpStatus && [401, 403, 429].includes(result.error.httpStatus)) {
      return { stores: stockStores, error: result.error };
    }
    if (!error && result.error) error = result.error;
  }
  return { stores: stockStores, error };
}
