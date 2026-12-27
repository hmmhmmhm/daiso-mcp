/**
 * HTTP 요청 및 응답 처리 유틸리티
 */

import { apiFailure, humanFailure, safeMessage } from './apiFailure.js';
import { renderApiEnvelope } from '../cliRenderer.js';
import { buildDaisoStoreKeywordVariants } from '../utils/daisoKeyword.js';
import type { FetchLike, WriteFn } from './types.js';
import { applyOptionsToQuery, toUrl } from './args.js';

function buildCliHint(command: string, url: URL, code: string): string[] {
  if (url.searchParams.has('inquiry')) return [];
  const inventory = /^\/api\/(gs25|cu|emart24|seveneleven|oliveyoung)\/inventory$/.exec(url.pathname);
  if (inventory && command !== 'get')
    return [
      `수량 조회 없이 상품과 문의할 지점을 찾으려면 daiso help ${inventory[1]}-inventory에서 --inquiry 사용법을 확인하세요.`,
    ];
  if (command !== 'get') return [];
  if (url.pathname === '/api/daiso/inventory' || code === 'MISSING_PRODUCT_ID') {
    return [
      '힌트: 제품명만 알면 먼저 daiso products <상품명> 명령으로 productId를 확인하세요.',
      '다음 명령 예시: daiso inventory <productId> --keyword 강남역',
    ];
  }

  if (url.pathname === '/api/daiso/products') {
    return ['힌트: 제품 검색은 daiso products <상품명> 명령을 사용할 수 있습니다.'];
  }

  if (url.pathname === '/api/daiso/display-location' || code === 'MISSING_STORE_CODE') {
    return [
      '힌트: storeCode는 daiso inventory <productId> --keyword <매장명> 결과에서 확인하세요.',
      '다음 명령 예시: daiso display-location <productId> <storeCode>',
    ];
  }

  if (url.pathname === '/api/lottemart/products' && code !== 'SERVICE_RETIRED') {
    return [
      '힌트: 롯데마트 상품 조회는 매장 정보가 필요합니다.',
      '다음 명령 예시: daiso lottemart-products <상품명> --storeName <매장명>',
    ];
  }

  if (url.pathname === '/api/gs25/inventory') {
    return [
      '힌트: GS25 상품명만 알면 daiso gs25-inventory <상품명> --storeKeyword <매장명> 명령을 사용하세요.',
      'itemCode만 알면 daiso gs25-inventory <itemCode> 형식 대신 daiso get /api/gs25/inventory --itemCode <itemCode> --storeKeyword <매장명> 을 사용하세요.',
    ];
  }

  if (url.pathname === '/api/emart24/inventory') {
    return [
      '힌트: 이마트24 상품명으로 daiso emart24-inventory 커피 --storeKeyword 강남을 실행할 수 있습니다.',
      '다음 명령 예시: daiso emart24-inventory <pluCd> --storeKeyword 강남',
    ];
  }

  if (url.pathname === '/api/seveneleven/inventory') {
    return [
      '힌트: 세븐일레븐 재고는 매장 키워드가 필요합니다.',
      '다음 명령 예시: daiso seveneleven-inventory <상품명> --storeKeyword 강남',
    ];
  }

  return [];
}

async function writeApiFailure(
  response: Response, writeErr: WriteFn, url: URL, command: string, asJson: boolean,
): Promise<number> {
  let details: unknown;
  try {
    details = JSON.parse(await response.text());
  } catch {
    // HTML, 응답 본문 읽기 실패와 잘못된 JSON은 원문을 출력하지 않습니다.
  }
  return writeFailure(response.status, details, writeErr, url, command, asJson);
}

function failedEnvelope(payload: unknown): boolean {
  return typeof payload === 'object' && payload !== null && 'success' in payload && payload.success === false;
}

function writeFailure(
  status: number, details: unknown, writeErr: WriteFn, url: URL, command: string, asJson: boolean,
): number {
  const failure = apiFailure(status, details);
  const hints = buildCliHint(command, url, failure.error.code);
  if (asJson) {
    writeErr(JSON.stringify(hints.length ? { ...failure, hints } : failure));
  } else {
    for (const line of [...humanFailure(failure), ...hints]) writeErr(line);
  }
  return 1;
}

function writeRequestError(error: unknown, writeErr: WriteFn, asJson: boolean) {
  const message = error instanceof SyntaxError ? '응답 형식을 확인할 수 없습니다.'
    : safeMessage(error instanceof Error ? error.message : String(error));
  writeErr(asJson
    ? JSON.stringify({ success: false, error: { code: 'LOCAL_REQUEST_FAILED', message } })
    : `요청 중 오류 발생: ${message}`);
  return 1;
}

export async function requestAndPrintResponse(
  fetchImpl: FetchLike,
  writeOut: WriteFn,
  writeErr: WriteFn,
  url: URL,
  command: string,
  asJson: boolean,
): Promise<number> {
  try {
    const response = await fetchImpl(url.toString());

    if (!response.ok) return await writeApiFailure(response, writeErr, url, command, asJson);

    const payload = (await response.json()) as unknown;
    if (failedEnvelope(payload)) return writeFailure(response.status, payload, writeErr, url, command, asJson);
    if (asJson) {
      writeOut(JSON.stringify(payload, null, 2));
    } else {
      writeOut(renderApiEnvelope(command, url, payload));
    }
    return 0;
  } catch (error) {
    return writeRequestError(error, writeErr, asJson);
  }
}

function toStoreCount(payload: unknown): number {
  if (typeof payload !== 'object' || payload === null) {
    return 0;
  }
  const record = payload as { success?: unknown; data?: unknown };
  if (record.success !== true || typeof record.data !== 'object' || record.data === null) {
    return 0;
  }
  const stores = (record.data as { stores?: unknown }).stores;
  return Array.isArray(stores) ? stores.length : 0;
}

export async function requestAndPrintStoresWithKeywordFallback(
  fetchImpl: FetchLike,
  writeOut: WriteFn,
  writeErr: WriteFn,
  options: Record<string, string>,
  asJson: boolean,
): Promise<number> {
  const originalKeyword = options.keyword;
  if (!originalKeyword) {
    const url = toUrl('/api/daiso/stores');
    applyOptionsToQuery(url, options);
    return await requestAndPrintResponse(fetchImpl, writeOut, writeErr, url, 'stores', asJson);
  }

  const keywords = buildDaisoStoreKeywordVariants(originalKeyword);
  const candidates = keywords.length > 0 ? keywords : [originalKeyword];

  try {
    let lastUrl = toUrl('/api/daiso/stores');
    let lastPayload: unknown = null;

    for (const keyword of candidates) {
      const targetUrl = toUrl('/api/daiso/stores');
      applyOptionsToQuery(targetUrl, { ...options, keyword });
      lastUrl = targetUrl;

      const response = await fetchImpl(targetUrl.toString());
      if (!response.ok) return await writeApiFailure(response, writeErr, targetUrl, 'stores', asJson);

      const payload = (await response.json()) as unknown;
      if (failedEnvelope(payload)) return writeFailure(response.status, payload, writeErr, targetUrl, 'stores', asJson);
      lastPayload = payload;

      if (toStoreCount(payload) > 0) {
        if (!asJson && keyword !== originalKeyword) {
          writeOut(`입력 키워드 "${originalKeyword}" 대신 "${keyword}"로 매장을 찾았습니다.`);
        }
        if (asJson) {
          writeOut(JSON.stringify(payload, null, 2));
        } else {
          writeOut(renderApiEnvelope('stores', targetUrl, payload));
        }
        return 0;
      }
    }

    if (asJson) {
      writeOut(JSON.stringify(lastPayload, null, 2));
    } else {
      writeOut(renderApiEnvelope('stores', lastUrl, lastPayload));
      writeOut('힌트: "안산 중앙역" 대신 "안산중앙" 또는 "고잔"으로 검색해보세요.');
    }
    return 0;
  } catch (error) {
    return writeRequestError(error, writeErr, asJson);
  }
}
