/** 정상 HTTP 응답이어도 서비스가 확인하지 못한 데이터는 첫 줄부터 구별합니다. */
import { isRecord } from '../utils/cliInteractiveHelpers.js';

const unknown = '재고 일부 또는 전체 미확인';

export function responseTitle(command: string, path: string, data: unknown): string {
  if (!isRecord(data)) return '요청 성공';
  const inventory = isRecord(data.inventory) ? data.inventory : {};
  if (command === 'compare' && Array.isArray(data.errors) && data.errors.length)
    return '일부 서비스 조회 실패';
  if (path === '/api/seveneleven/popwords' && data.available === false) return '인기 검색어 미제공';
  if ((path === '/api/cu/stores' || path === '/api/oliveyoung/stores') && data.partial === true) return '매장 일부 조회';
  if (path === '/api/seveneleven/inventory') {
    const stores = inventory.stores;
    if (
      data.stockAvailable === false ||
      isRecord(data.stockError) ||
      (Array.isArray(stores) &&
        stores.some(
          (s) =>
            isRecord(s) &&
            (s.stockQuantity === null ||
              (typeof s.stockQuantity === 'number' && s.stockQuantity < 0)),
        ))
    )
      return unknown;
  }
  if (path === '/api/cu/inventory') {
    const nearby = isRecord(data.nearbyStores) ? data.nearbyStores : {};
    if (
      inventory.available === false ||
      nearby.available === false ||
      (isRecord(nearby.summary) && Number(nearby.summary.unknownStockCount) > 0)
    )
      return unknown;
  }
  if (path === '/api/gs25/inventory' && Number(inventory.unknownStockStoreCount) > 0)
    return unknown;
  if (
    path === '/api/emart24/inventory' &&
    isRecord(data.summary) &&
    Number(data.summary.unknownStockCount) > 0
  )
    return unknown;
  if (path.startsWith('/api/oliveyoung/')) {
    if (Number(inventory.unknownStockCount) > 0 || Number(inventory.stockUncheckedCount) > 0)
      return unknown;
    if (data.sourceType === 'oliveyoung_today_deals') return '오특 상품 검색';
    if (data.truncated) return '특가 일부 조회';
  }
  return '요청 성공';
}
