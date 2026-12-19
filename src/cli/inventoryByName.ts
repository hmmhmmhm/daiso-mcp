/** 로컬 CLI에만 상품명 재고 경로를 연결합니다. 공개 API와 MCP 도구 목록은 유지합니다. */
import {
  type ApiContext,
  errorResponse,
  serviceErrorResponse,
  successResponse,
} from '../api/response.js';
import { ServiceError } from '../core/errors.js';
import { lookupDaisoInventoryByName } from '../services/daiso/tools/findInventoryByName.js';
import { DaisoValidationError, parseNumericQuery } from '../services/daiso/validation.js';

export async function handleLocalDaisoInventoryByName(c: ApiContext) {
  const query = c.req.query('name')?.trim();
  if (!query) return errorResponse(c, 'MISSING_QUERY', '조회할 상품명을 입력해주세요.');
  if (c.req.query('productId') !== undefined)
    return errorResponse(c, 'INVALID_PARAMS', '제품 ID와 상품명 중 하나만 지정하세요.');
  try {
    const data = await lookupDaisoInventoryByName({
      query,
      storeQuery: c.req.query('keyword')?.trim(),
      latitude: parseNumericQuery(c.req.query('lat')),
      longitude: parseNumericQuery(c.req.query('lng')),
      page: parseNumericQuery(c.req.query('page')),
      pageSize: parseNumericQuery(c.req.query('pageSize')),
      productLimit: parseNumericQuery(c.req.query('productLimit')),
    });
    return successResponse(c, data);
  } catch (error) {
    if (error instanceof DaisoValidationError)
      return errorResponse(c, 'INVALID_PARAMS', error.message);
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'inventory');
    return errorResponse(
      c,
      'INVENTORY_CHECK_FAILED',
      error instanceof Error ? error.message : '다이소 재고 조회에 실패했습니다.',
      500,
    );
  }
}
