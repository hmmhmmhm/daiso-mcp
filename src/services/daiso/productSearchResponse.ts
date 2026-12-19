import { ServiceError } from '../../core/errors.js';
import type { ProductSearchResponse } from './types.js';

/** 명시적인 빈 배열만 검색 결과 없음으로 처리하고, 식별할 수 없는 상품은 선택하지 않습니다. */
export function requireProductSearchResult(data: ProductSearchResponse | null): ProductSearchResponse['resultSet']['result'][number] {
  const results = data?.resultSet?.result;
  const result = Array.isArray(results) ? results[0] : undefined;
  if (
    !result ||
    !Array.isArray(result.resultDocuments) ||
    result.resultDocuments.some((doc) => typeof doc?.PD_NO !== 'string' || !doc.PD_NO.trim())
  ) {
    throw new ServiceError('DAISO_PRODUCT_SEARCH_UNCONFIRMED', '다이소 원본의 상품 검색 결과를 확인하지 못했습니다.', 502, true);
  }
  return result;
}
