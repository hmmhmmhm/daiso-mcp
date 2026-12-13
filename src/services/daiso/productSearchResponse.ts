import { ServiceError } from '../../core/errors.js';
import type { ProductSearchResponse } from './types.js';

/** A confirmed empty search has an explicit empty documents array. */
export function requireProductSearchResult(data: ProductSearchResponse | null): ProductSearchResponse['resultSet']['result'][number] {
  const results = data?.resultSet?.result;
  const result = Array.isArray(results) ? results[0] : undefined;
  if (!result || !Array.isArray(result.resultDocuments)) {
    throw new ServiceError('DAISO_PRODUCT_SEARCH_UNCONFIRMED', '다이소 원본의 상품 검색 결과를 확인하지 못했습니다.', 502, true);
  }
  return result;
}
