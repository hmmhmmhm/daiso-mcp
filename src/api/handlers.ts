import { isFreshOperationalRequest } from './operationalFreshness.js';
import { convenienceTransportFromBindings } from '../utils/convenienceTransport.js';
import { geocodeBindings } from '../utils/geocode.js';
/**
 * GET API 핸들러
 *
 * MCP 미지원 서비스를 위한 GET 기반 API 핸들러입니다.
 * 기존 도구의 핵심 함수들을 재사용합니다.
 */

import {
  enrichOliveyoungProductsWithNearbyStoreInventory,
  fetchOliveyoungProducts,
  fetchOliveyoungStores,
} from '../services/oliveyoung/client.js';
import { CuStoreInputError, lookupCuStores, validCuLocation } from '../services/cu/storeLookup.js';
import { lookupCuInventory } from '../services/cu/inventoryLookup.js';
import { ServiceError } from '../core/errors.js';
import { type ApiContext, errorResponse, serviceErrorResponse, successResponse } from './response.js';
export {
  handleCheckInventory,
  handleFindStores,
  handleGetDisplayLocation,
  handleGetProduct,
  handleSearchProducts,
} from './daisoHandlers.js';

function parseBooleanQuery(value: string | undefined, defaultValue = false): boolean {
  if (!value) {
    return defaultValue;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'y') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'n') {
    return false;
  }
  return defaultValue;
}

/**
 * 올리브영 상품 검색 API 핸들러
 * GET /api/oliveyoung/products?keyword={검색어}
 */
export async function handleOliveyoungSearchProducts(c: ApiContext) {
  const keyword = c.req.query('keyword') || '';
  const page = parseInt(c.req.query('page') || '1');
  const size = parseInt(c.req.query('size') || '20');
  const sort = c.req.query('sort') || '01';
  const includeSoldOut = c.req.query('includeSoldOut') === 'true';
  const defaultTimeoutMs = c.env?.OY_RELAY_URL ? 60000 : 15000;
  const parsedTimeoutMs = parseInt(c.req.query('timeoutMs') || '', 10);
  const timeoutMs = Number.isFinite(parsedTimeoutMs) && parsedTimeoutMs > 0 ? parsedTimeoutMs : defaultTimeoutMs;

  if (keyword.trim().length === 0) {
    return errorResponse(c, 'MISSING_QUERY', '검색어(keyword)를 입력해주세요.');
  }

  try {
    const result = await fetchOliveyoungProducts(
      {
        keyword,
        page,
        size,
        sort,
        includeSoldOut,
      },
      {
        bypassCache: await isFreshOperationalRequest(c),
        signal: c.req.raw.signal,
        relayUrl: c.env?.OY_RELAY_URL,
        relayToken: c.env?.OY_RELAY_TOKEN,
        accessClientId: c.env?.OY_ACCESS_CLIENT_ID,
        accessClientSecret: c.env?.OY_ACCESS_CLIENT_SECRET,
        timeout: timeoutMs,
      },
    );

    return successResponse(
      c,
      {
        keyword,
        totalCount: result.totalCount,
        nextPage: result.nextPage,
        count: result.products.length,
        products: result.products,
      },
      { total: result.totalCount, page, pageSize: size },
    );
  } catch (error) {
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'product_search');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'OLIVEYOUNG_PRODUCT_SEARCH_FAILED', message, 500);
  }
}

/**
 * 올리브영 매장 검색 API 핸들러
 * GET /api/oliveyoung/stores?keyword={키워드}&lat={위도}&lng={경도}
 */
export async function handleOliveyoungFindStores(c: ApiContext) {
  const keyword = c.req.query('keyword') || '';
  const lat = parseFloat(c.req.query('lat') || '37.5665');
  const lng = parseFloat(c.req.query('lng') || '126.978');
  const pageIdx = parseInt(c.req.query('pageIdx') || '1');
  const limit = parseInt(c.req.query('limit') || '20');
  const defaultTimeoutMs = c.env?.OY_RELAY_URL ? 60000 : 15000;
  const parsedTimeoutMs = parseInt(c.req.query('timeoutMs') || '', 10);
  const timeoutMs = Number.isFinite(parsedTimeoutMs) && parsedTimeoutMs > 0 ? parsedTimeoutMs : defaultTimeoutMs;

  try {
    const result = await fetchOliveyoungStores(
      {
        latitude: lat,
        longitude: lng,
        pageIdx,
        searchWords: keyword,
      },
      {
        bypassCache: await isFreshOperationalRequest(c),
        signal: c.req.raw.signal,
        relayUrl: c.env?.OY_RELAY_URL,
        relayToken: c.env?.OY_RELAY_TOKEN,
        accessClientId: c.env?.OY_ACCESS_CLIENT_ID,
        accessClientSecret: c.env?.OY_ACCESS_CLIENT_SECRET,
        timeout: timeoutMs,
      }
    );

    return successResponse(
      c,
      {
        stores: result.stores.slice(0, limit),
      },
      { total: result.totalCount, page: pageIdx, pageSize: limit }
    );
  } catch (error) {
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'store_search');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'OLIVEYOUNG_STORE_SEARCH_FAILED', message, 500);
  }
}

/**
 * 올리브영 재고 확인 API 핸들러
 * GET /api/oliveyoung/inventory?keyword={검색어}&lat={위도}&lng={경도}
 */
export async function handleOliveyoungCheckInventory(c: ApiContext) {
  const keyword = c.req.query('keyword');
  const lat = parseFloat(c.req.query('lat') || '37.5665');
  const lng = parseFloat(c.req.query('lng') || '126.978');
  const storeKeyword = c.req.query('storeKeyword') || '';
  const page = parseInt(c.req.query('page') || '1');
  const size = parseInt(c.req.query('size') || '20');
  const sort = c.req.query('sort') || '01';
  const includeSoldOut = c.req.query('includeSoldOut') === 'true';
  const storeLimit = Number(c.req.query('storeLimit') ?? '10');
  const defaultTimeoutMs = c.env?.OY_RELAY_URL ? 60000 : 15000;
  const parsedTimeoutMs = parseInt(c.req.query('timeoutMs') || '', 10);
  const timeoutMs = Number.isFinite(parsedTimeoutMs) && parsedTimeoutMs > 0 ? parsedTimeoutMs : defaultTimeoutMs;
  const parsedStockCheckLimit = parseInt(c.req.query('stockCheckLimit') || '5', 10);
  const stockCheckLimit =
    Number.isFinite(parsedStockCheckLimit) && parsedStockCheckLimit >= 0 ? parsedStockCheckLimit : 5;

  if (!keyword || keyword.trim().length === 0) {
    return errorResponse(c, 'MISSING_QUERY', '검색어(keyword)를 입력해주세요.');
  }

  try {
    const [storeResult, productResult] = await Promise.all([
      fetchOliveyoungStores(
        {
          latitude: lat,
          longitude: lng,
          pageIdx: 1,
          searchWords: storeKeyword,
        },
        {
          bypassCache: await isFreshOperationalRequest(c),
          signal: c.req.raw.signal,
          relayUrl: c.env?.OY_RELAY_URL,
          relayToken: c.env?.OY_RELAY_TOKEN,
          accessClientId: c.env?.OY_ACCESS_CLIENT_ID,
          accessClientSecret: c.env?.OY_ACCESS_CLIENT_SECRET,
          timeout: timeoutMs,
        }
      ),
      fetchOliveyoungProducts(
        {
          keyword,
          page,
          size,
          sort,
          includeSoldOut,
        },
        {
          bypassCache: await isFreshOperationalRequest(c),
          signal: c.req.raw.signal,
          relayUrl: c.env?.OY_RELAY_URL,
          relayToken: c.env?.OY_RELAY_TOKEN,
          accessClientId: c.env?.OY_ACCESS_CLIENT_ID,
          accessClientSecret: c.env?.OY_ACCESS_CLIENT_SECRET,
          timeout: timeoutMs,
        }
      ),
    ]);
    const enrichedInventory = await enrichOliveyoungProductsWithNearbyStoreInventory(
      productResult.products,
      {
        latitude: lat,
        longitude: lng,
        storeKeyword,
        maxProducts: Math.min(productResult.products.length, stockCheckLimit),
      },
      {
        bypassCache: await isFreshOperationalRequest(c),
        signal: c.req.raw.signal,
        relayUrl: c.env?.OY_RELAY_URL,
        relayToken: c.env?.OY_RELAY_TOKEN,
        accessClientId: c.env?.OY_ACCESS_CLIENT_ID,
        accessClientSecret: c.env?.OY_ACCESS_CLIENT_SECRET,
        timeout: timeoutMs,
      }
    );
    const inStockCount = enrichedInventory.products.filter((product) => product.stockSource === 'nearby_store' && product.stockStatus === 'in_stock').length;

    return successResponse(
      c,
      {
        keyword,
        location: { latitude: lat, longitude: lng },
        nearbyStores: {
          totalCount: storeResult.totalCount,
          stores: storeResult.stores.slice(0, storeLimit),
        },
        inventory: {
          totalCount: productResult.totalCount,
          nextPage: productResult.nextPage,
          stockCheckedCount: enrichedInventory.checkedCount,
          stockUncheckedCount: Math.max(0, productResult.products.length - enrichedInventory.checkedCount),
          inStockCount,
          outOfStockCount: enrichedInventory.products.filter((product) => product.stockSource === 'nearby_store' && product.stockStatus === 'out_of_stock').length,
          notSoldCount: enrichedInventory.products.filter((product) => product.stockSource === 'nearby_store' && product.stockStatus === 'not_sold').length,
          products: enrichedInventory.products,
        },
      },
      { total: productResult.totalCount, page, pageSize: size }
    );
  } catch (error) {
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'inventory_check');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'OLIVEYOUNG_INVENTORY_CHECK_FAILED', message, 500);
  }
}

/**
 * CU 매장 검색 API 핸들러
 * GET /api/cu/stores?keyword={키워드}&lat={위도}&lng={경도}
 */
export async function handleCuFindStores(c: ApiContext) {
  const keyword = c.req.query('keyword') || '';
  const rawLat = c.req.query('lat');
  const rawLng = c.req.query('lng');
  const limit = Number(c.req.query('limit') ?? 20);
  const latitude = rawLat === undefined ? undefined : Number(rawLat);
  const longitude = rawLng === undefined ? undefined : Number(rawLng);
  // 구형 키워드 요청이 숫자가 아닌 좌표 문자열 두 개를 보낸 경우에만 매장명 검색을 유지합니다.
  const ignoreCoordinates =
    keyword.trim().length > 0 && Number.isNaN(latitude) && Number.isNaN(longitude);

  try {
    const { totalCount, ...data } = await lookupCuStores(
      { keyword, limit, ...(ignoreCoordinates ? {} : { latitude, longitude }) },
      {
        timeout: 15000,
        ...convenienceTransportFromBindings(c.env),
        bypassCache: await isFreshOperationalRequest(c),
        apiKey: c.env.ZYTE_API_KEY,
      },
    );

    return successResponse(c, data, { total: totalCount, pageSize: limit });
  } catch (error) {
    if (error instanceof CuStoreInputError) return errorResponse(c, error.code, error.message);
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'store_search');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'CU_STORE_SEARCH_FAILED', message, 500);
  }
}

/**
 * CU 재고 검색 API 핸들러
 * GET /api/cu/inventory?keyword={검색어}&lat={위도}&lng={경도}
 */
export async function handleCuCheckInventory(c: ApiContext) {
  const keyword = c.req.query('keyword');
  const storeKeyword = c.req.query('storeKeyword') || '';
  const rawLat = c.req.query('lat');
  const rawLng = c.req.query('lng');
  const latitude = rawLat === undefined ? undefined : Number(rawLat);
  const longitude = rawLng === undefined ? undefined : Number(rawLng);
  const size = Number(c.req.query('size') ?? '20');
  const offset = Number(c.req.query('offset') ?? '0');
  const searchSort = c.req.query('searchSort') || 'recom';
  const storeLimit = Number(c.req.query('storeLimit') ?? '10');
  const storeCheck = parseBooleanQuery(c.req.query('storeCheck'), true);

  if (!keyword || keyword.trim().length === 0) {
    return errorResponse(c, 'MISSING_QUERY', '검색어(keyword)를 입력해주세요.');
  }

  if (!validCuLocation(latitude, longitude)) {
    return errorResponse(c, 'INVALID_COORDINATES', '국내 위도(lat)와 경도(lng)를 함께 입력해주세요.');
  }
  if (!Number.isInteger(storeLimit) || storeLimit < 0 ||
      !Number.isInteger(size) || size < 1 || !Number.isInteger(offset) || offset < 0) {
    return errorResponse(c, 'INVALID_PAGINATION', 'size는 양의 정수, offset과 storeLimit은 0 이상의 정수로 입력해주세요.');
  }
  try {
    const result = await lookupCuInventory(
      { keyword, latitude, longitude, size, offset, searchSort, storeKeyword, storeLimit: storeCheck ? storeLimit : 0 },
      {
        ...convenienceTransportFromBindings(c.env),
        ...geocodeBindings(c.env),
        timeout: 15000,
        bypassCache: await isFreshOperationalRequest(c),
        apiKey: c.env?.ZYTE_API_KEY,
      },
    );
    // storeCheck=false를 쓰는 기존 호출자는 매장 요약 없이 상품 선택 결과만 받습니다.
    const { totalCount, stockItemCode, stockItemName, selectionReason, stores } = result.nearbyStores;
    return successResponse(
      c,
      storeCheck ? result : {
        ...result,
        nearbyStores: { totalCount, stockItemCode, stockItemName, selectionReason, stores },
      },
      { total: result.inventory.totalCount, page: Math.floor(offset / size) + 1, pageSize: size },
    );
  } catch (error) {
    if (error instanceof ServiceError) return serviceErrorResponse(c, error, 'inventory_check');
    const message = error instanceof Error ? error.message : '알 수 없는 오류가 발생했습니다.';
    return errorResponse(c, 'CU_INVENTORY_CHECK_FAILED', message, 500);
  }
}
