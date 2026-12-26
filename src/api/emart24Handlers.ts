import { validKoreanCoordinates } from '../utils/geocode.js';
import { ServiceError } from '../core/errors.js';
import { convenienceTransportFromBindings } from '../utils/convenienceTransport.js';
import { isFreshOperationalRequest } from './operationalFreshness.js';
/**
 * 이마트24 GET API 핸들러
 */

import { type ApiContext, errorResponse, serviceErrorResponse, successResponse } from './response.js';
import {
  calculateDistanceM,
  fetchEmart24Stores,
  searchEmart24Products,
} from '../services/emart24/client.js';
import { lookupEmart24Inventory } from '../services/emart24/inventoryLookup.js';

/**
 * 이마트24 매장 검색 API 핸들러
 * GET /api/emart24/stores?keyword={키워드}&lat={위도}&lng={경도}
 */
export async function handleEmart24FindStores(c: ApiContext) {
  const keyword = c.req.query('keyword') || '';
  const area1 = c.req.query('area1') || '';
  const area2 = c.req.query('area2') || '';
  const service24h = c.req.query('service24h') === 'true';
  const page = parseInt(c.req.query('page') || '1', 10);
  const limit = parseInt(c.req.query('limit') || '20', 10);
  const parsedTimeoutMs = parseInt(c.req.query('timeoutMs') || '15000', 10);
  const timeoutMs =
    Number.isFinite(parsedTimeoutMs) && parsedTimeoutMs > 0 ? parsedTimeoutMs : 15000;
  const rawLat = c.req.query('lat');
  const rawLng = c.req.query('lng');
  const parsedLat = rawLat ? parseFloat(rawLat) : undefined;
  const parsedLng = rawLng ? parseFloat(rawLng) : undefined;
  const lat = typeof parsedLat === 'number' && Number.isFinite(parsedLat) ? parsedLat : undefined;
  const lng = typeof parsedLng === 'number' && Number.isFinite(parsedLng) ? parsedLng : undefined;

  try {
    const result = await fetchEmart24Stores(
      {
        keyword,
        area1,
        area2,
        page,
        service24h,
      },
      {
        ...convenienceTransportFromBindings(c.env),
        bypassCache: await isFreshOperationalRequest(c),
        timeout: timeoutMs,
      },
    );

    const stores = result.stores
      .map((store) => {
        if (
          typeof lat !== 'number' ||
          typeof lng !== 'number' ||
          store.latitude === 0 ||
          store.longitude === 0
        ) {
          return store;
        }

        return {
          ...store,
          distanceM: calculateDistanceM(lat, lng, store.latitude, store.longitude),
        };
      })
      .sort(
        (a, b) =>
          (a.distanceM ?? Number.MAX_SAFE_INTEGER) - (b.distanceM ?? Number.MAX_SAFE_INTEGER),
      )
      .slice(0, limit);

    return successResponse(
      c,
      {
        location:
          typeof lat === 'number' && typeof lng === 'number'
            ? { latitude: lat, longitude: lng }
            : null,
        keyword,
        appliedKeyword: result.appliedKeyword,
        area1,
        area2,
        service24h,
        stores,
      },
      {
        total: result.totalCount,
        page,
        pageSize: limit,
      },
    );
  } catch (error) {
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'emart24_stores');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'EMART24_STORE_SEARCH_FAILED', message, 500);
  }
}

/**
 * 이마트24 상품 검색 API 핸들러
 * GET /api/emart24/products?keyword={검색어}
 */
export async function handleEmart24SearchProducts(c: ApiContext) {
  const keyword = c.req.query('keyword') || '';
  const page = parseInt(c.req.query('page') || '1', 10);
  const pageSize = parseInt(c.req.query('pageSize') || '10', 10);
  const sortType =
    (c.req.query('sortType') as 'SALE' | 'LATEST' | 'PRICE_ASC' | 'PRICE_DESC' | null) || 'SALE';
  const saleProductYn = (c.req.query('saleProductYn') as 'Y' | 'N' | null) || 'N';
  const parsedTimeoutMs = parseInt(c.req.query('timeoutMs') || '15000', 10);
  const timeoutMs =
    Number.isFinite(parsedTimeoutMs) && parsedTimeoutMs > 0 ? parsedTimeoutMs : 15000;

  if (keyword.trim().length === 0) {
    return errorResponse(c, 'MISSING_QUERY', '검색어(keyword)를 입력해주세요.');
  }

  try {
    const result = await searchEmart24Products(
      {
        keyword,
        page,
        pageSize,
        sortType,
        saleProductYn,
      },
      {
        ...convenienceTransportFromBindings(c.env),
        bypassCache: await isFreshOperationalRequest(c),
        timeout: timeoutMs,
      },
    );

    return successResponse(
      c,
      {
        keyword,
        sortType,
        saleProductYn,
        products: result.products,
      },
      {
        total: result.totalCount,
        page,
        pageSize,
      },
    );
  } catch (error) {
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'emart24_products');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'EMART24_PRODUCT_SEARCH_FAILED', message, 500);
  }
}

/**
 * 이마트24 재고 조회 API 핸들러
 * GET /api/emart24/inventory?pluCd={PLU코드}&bizNoArr={매장코드들}
 */
export async function handleEmart24CheckInventory(c: ApiContext) {
  const pluCd = c.req.query('pluCd') || '';
  const keyword = c.req.query('keyword') || '';
  const bizNoArr = c.req.query('bizNoArr') || c.req.query('storeCodeArr') || '';
  const storeCode = c.req.query('storeCode') || '';
  const storeKeyword = c.req.query('storeKeyword') || '';
  const area1 = c.req.query('area1') || '';
  const area2 = c.req.query('area2') || '';
  const service24h = c.req.query('service24h') === 'true';
  const productPage = parseInt(c.req.query('page') || '1', 10);
  const productPageSize = parseInt(c.req.query('pageSize') || '10', 10);
  const storeLimit = Number(c.req.query('storeLimit') ?? '10');
  const timeoutMs = parseInt(c.req.query('timeoutMs') || '15000', 10);
  const rawLat = c.req.query('lat');
  const rawLng = c.req.query('lng');
  const parsedLat = rawLat !== undefined ? Number(rawLat) : undefined;
  const parsedLng = rawLng !== undefined ? Number(rawLng) : undefined;
  const lat = typeof parsedLat === 'number' && Number.isFinite(parsedLat) ? parsedLat : undefined;
  const lng = typeof parsedLng === 'number' && Number.isFinite(parsedLng) ? parsedLng : undefined;

  if (pluCd.trim().length === 0 && keyword.trim().length === 0) {
    return errorResponse(
      c,
      'MISSING_PLU_CD',
      '상품 PLU 코드(pluCd) 또는 검색어(keyword)를 입력해주세요.',
    );
  }

  const bizNos = bizNoArr
    .split(',')
    .map((value) => value.trim())
    .concat(storeCode.trim().length > 0 ? [storeCode.trim()] : [])
    .filter((value, index, array) => value.length > 0 && array.indexOf(value) === index);
  if (bizNos.some((code) => !/^\d+$/.test(code))) {
    return errorResponse(c, 'INVALID_BIZ_NO', '숫자로 된 매장 코드를 쉼표로 구분해주세요.');
  }
  if (
    (rawLat !== undefined || rawLng !== undefined) &&
    (lat === undefined || lng === undefined || !validKoreanCoordinates(lat, lng))
  ) {
    return errorResponse(c, 'INVALID_COORDINATES', '국내 위도(lat)와 경도(lng)를 함께 입력해주세요.');
  }
  if (!Number.isInteger(storeLimit) || storeLimit < 1 || storeLimit > 50) {
    return errorResponse(c, 'INVALID_STORE_LIMIT', '조회할 매장 수는 1~50개로 지정해주세요.');
  }
  if (bizNos.length > 200) {
    return errorResponse(c, 'INVALID_BIZ_NO', '매장 코드는 한 번에 200개까지 지정해주세요.');
  }
  const hasStoreFilters =
    storeKeyword.trim().length > 0 ||
    area1.trim().length > 0 ||
    area2.trim().length > 0 ||
    typeof lat === 'number' ||
    typeof lng === 'number';

  if (bizNos.length === 0 && !hasStoreFilters) {
    return errorResponse(
      c,
      'MISSING_BIZ_NO_ARR',
      '매장 코드 목록(bizNoArr) 또는 매장 검색 조건(storeKeyword/area1/area2/lat/lng)을 입력해주세요.',
    );
  }

  try {
    const result = await lookupEmart24Inventory({
      pluCd,
      keyword,
      latitude: lat,
      longitude: lng,
      storeKeyword,
      area1,
      area2,
      service24h,
      productPage,
      productPageSize,
      storeLimit,
      timeoutMs,
      ...convenienceTransportFromBindings(c.env),
      bypassCache: await isFreshOperationalRequest(c),
      bizNos,
      includeRequestedStoresWithoutQty: bizNos.length > 0,
    });

    return successResponse(c, {
      keyword: result.keyword,
      pluCd: result.pluCd,
      productCandidates: result.productCandidates,
      selectionReason: result.selectionReason,
      summary: result.inventory.summary,
      location: result.location,
      storeFilters: result.storeFilters,
      nearbyStores: result.nearbyStores,
      goodsInfo: result.inventory.goodsInfo,
      count: result.inventory.count,
      stores: result.inventory.stores,
      missingStores: result.inventory.missingStores,
    });
  } catch (error) {
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'emart24_inventory');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'EMART24_INVENTORY_CHECK_FAILED', message, 500);
  }
}
