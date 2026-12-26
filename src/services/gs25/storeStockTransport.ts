import { hasConvenienceRelay, requestConvenienceRelay, type ConvenienceTransportOptions } from '../../utils/convenienceTransport.js';
/**
 * GS25 재고 원본 요청과 Zyte 대체 경로
 */

import { ServiceError } from '../../core/errors.js';
import { fetchJson, HttpError, TRANSIENT_READ_STATUS_CODES } from '../../utils/http.js';
import { Gs25LocalSessionExpiredError, Gs25UpstreamUnavailableError } from './errors.js';
import type { Gs25StoreStockResponse } from './types.js';

interface StoreStockTransportOptions extends ConvenienceTransportOptions {
  timeout?: number;
  zyteApiKey?: string;
  apiKey?: string;
  gs25StockFetch?: typeof fetch;
}

function withApiKey(headers: Record<string, string>, apiKey?: string): Record<string, string> {
  const normalizedApiKey = apiKey?.trim();
  return normalizedApiKey ? { ...headers, 'Api-Key': normalizedApiKey } : headers;
}

function isAuthenticationStatus(status?: number): boolean {
  return status === 401 || status === 403;
}

export async function fetchGs25StoreStockResponse(
  url: string,
  options: StoreStockTransportOptions,
  headers: Record<string, string>,
): Promise<Gs25StoreStockResponse> {
  if (hasConvenienceRelay(options)) {
    const params = Object.fromEntries(new URL(url).searchParams);
    return requestConvenienceRelay<Gs25StoreStockResponse>('gs25-stock', { ...params, ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}) }, options, options.timeout).catch((error: unknown) => {
      if (error instanceof ServiceError && isAuthenticationStatus(error.upstreamStatus)) throw new Gs25UpstreamUnavailableError();
      throw error;
    });
  }
  const requestHeaders = withApiKey(headers, options.apiKey);

  try {
    return await fetchJson<Gs25StoreStockResponse>(url, {
      method: 'GET',
      redirect: 'manual',
      timeout: options.timeout,
      retries: 1,
      retryDelayMs: 250,
      retryStatusCodes: TRANSIENT_READ_STATUS_CODES,
      headers: requestHeaders,
      fetchImpl: options.gs25StockFetch,
    });
  } catch (error) {
    if (!(error instanceof HttpError)) {
      if (error instanceof Gs25LocalSessionExpiredError) throw error;
      if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
        throw new DOMException('GS25 원본 요청 시간이 초과되었거나 취소되었습니다.', error.name);
      }
      if (error instanceof Error && [
        '로컬 GS25 세션 설정을 하나만 지정하세요.',
        '로컬 GS25 세션 설정이 올바르지 않습니다.',
        '로컬 GS25 세션 파일을 사용할 수 없습니다.',
        '로컬 GS25 세션은 지정된 재고 조회에만 사용할 수 있습니다.',
      ].includes(error.message)) throw error;
      throw new Error('GS25 원본 요청 또는 응답 처리에 실패했습니다.');
    }
    if (isAuthenticationStatus(error.status)) throw new Gs25UpstreamUnavailableError();
    // The upstream body and status text may contain user credentials or account data.
    const headers = error.quota ? new Headers({
      'x-relay-quota-reason': error.quota.quotaReason,
      'retry-after': String(error.quota.retryAfter),
    }) : undefined;
    throw new HttpError(error.status, '', '', headers);
  }
}
