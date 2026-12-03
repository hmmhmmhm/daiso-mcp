import { emart24DirectRouteSpecs, isEmart24Operation } from '../services/emart24/relaySpecs.js';
import { parseSevenStockFailure, EXTERNAL_SERVICE_RETRY_HINT } from './sevenStockFailure.js';
/** 편의점 공통 릴레이 설정과 인증 전송입니다. */
import { requestDirectRoute } from './directRoutes.js';
import { isRouteKey, routeOperation } from './routeHealth.js';
import { ServiceError } from '../core/errors.js';
import { diagnosticHeaders } from './diagnostics.js';
import { isValidDtryxRelayUrl } from '../services/dtryx/transport.js';
import { createTimeoutController, parseRetryAfterDelayMs } from './http.js';
import { parseRelayQuota } from './relayQuota.js';

const CU_RELAY_ERROR_BODY_LIMIT = 4096;
const CU_RELAY_ERROR_CHUNK_LIMIT = 128;

/** CU 원본 상태 헤더를 신뢰하기 전에 고정된 중계 오류 응답인지 확인합니다. */
async function isCuRelayErrorEnvelope(response: Response, signal: AbortSignal): Promise<boolean> {
  const rejectBody = () => {
    void response.body?.cancel().catch(() => undefined);
    return false;
  };
  if (
    response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return rejectBody();
  const contentLength = response.headers.get('content-length');
  if (
    contentLength !== null &&
    (!/^\d+$/.test(contentLength) || Number(contentLength) > CU_RELAY_ERROR_BODY_LIMIT)
  )
    return rejectBody();
  if (!response.body || signal.aborted) return rejectBody();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let chunkCount = 0;
  let abortListener: (() => void) | undefined;
  const aborted = new Promise<'aborted'>((resolve) => {
    abortListener = () => resolve('aborted');
    signal.addEventListener('abort', abortListener, { once: true });
  });
  try {
    while (true) {
      const result = await Promise.race([reader.read(), aborted]);
      if (result === 'aborted') return false;
      if (result.done) break;
      if (!result.value) return false;
      chunkCount += 1;
      if (chunkCount > CU_RELAY_ERROR_CHUNK_LIMIT) return false;
      bytes += result.value.byteLength;
      if (bytes > CU_RELAY_ERROR_BODY_LIMIT) return false;
      chunks.push(result.value);
    }
  } catch {
    return false;
  } finally {
    if (abortListener) signal.removeEventListener('abort', abortListener);
    void reader.cancel().catch(() => undefined);
  }

  try {
    const bodyBytes = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      bodyBytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const body = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bodyBytes);
    const parsed: unknown = JSON.parse(body);
    return (
      !!parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      Object.keys(parsed).length === 1 &&
      'error' in parsed &&
      parsed.error === 'Relay request failed'
    );
  } catch {
    return false;
  }
}

export interface ConvenienceTransportOptions {
  bypassCache?: boolean;
  convenienceRelayUrl?: string;
  convenienceRelayToken?: string;
  convenienceAccessClientId?: string;
  convenienceAccessClientSecret?: string;
}
export function convenienceTransportFromBindings(bindings?: {
  CONVENIENCE_RELAY_URL?: string;
  CONVENIENCE_RELAY_TOKEN?: string;
  CONVENIENCE_ACCESS_CLIENT_ID?: string;
  CONVENIENCE_ACCESS_CLIENT_SECRET?: string;
}): ConvenienceTransportOptions {
  return {
    convenienceRelayUrl: bindings?.CONVENIENCE_RELAY_URL,
    convenienceRelayToken: bindings?.CONVENIENCE_RELAY_TOKEN,
    convenienceAccessClientId: bindings?.CONVENIENCE_ACCESS_CLIENT_ID,
    convenienceAccessClientSecret: bindings?.CONVENIENCE_ACCESS_CLIENT_SECRET,
  };
}
export function hasConvenienceRelay(options: ConvenienceTransportOptions): boolean {
  return [
    options.convenienceRelayUrl,
    options.convenienceRelayToken,
    options.convenienceAccessClientId,
    options.convenienceAccessClientSecret,
  ].some((v) => v !== undefined);
}
export async function requestConvenienceRelay<T>(
  operation: string,
  body: unknown,
  options: ConvenienceTransportOptions,
  timeout = 15000,
): Promise<T> {
  validateRelay(options);
  if (isEmart24Operation(operation)) emart24DirectRouteSpecs[operation].input.parse(body);
  if (!isRouteKey(operation)) return requestConvenienceRelayRaw(operation, body, options, timeout);
  return routeOperation(
    operation,
    timeout,
    (ms) => requestDirectRoute<T>(operation, body, ms),
    (ms) => requestConvenienceRelayRaw<T>(operation, body, options, ms),
  );
}
function validateRelay(options: ConvenienceTransportOptions): void {
  const {
    convenienceRelayUrl: url,
    convenienceRelayToken: token,
    convenienceAccessClientId: id,
    convenienceAccessClientSecret: secret,
  } = options;
  const access = id !== undefined || secret !== undefined;
  if (
    !isValidDtryxRelayUrl(url) ||
    !token?.trim() ||
    (access && (!id?.trim() || !secret?.trim()))
  ) {
    throw new ServiceError(
      'CONVENIENCE_RELAY_CONFIG_ERROR',
      '편의점 릴레이 URL, 토큰 및 Access 설정을 확인하세요.',
      503,
      false,
    );
  }
}

async function requestConvenienceRelayRaw<T>(
  operation: string,
  body: unknown,
  options: ConvenienceTransportOptions,
  timeout = 15000,
): Promise<T> {
  const {
    convenienceRelayUrl: url,
    convenienceRelayToken: token,
    convenienceAccessClientId: id,
    convenienceAccessClientSecret: secret,
  } = options;
  const access = id !== undefined || secret !== undefined;
  const headers: Record<string, string> = {
    ...diagnosticHeaders(),
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (options.bypassCache) headers['x-relay-cache-bypass'] = 'true';
  if (access) {
    headers['CF-Access-Client-Id'] = id!;
    headers['CF-Access-Client-Secret'] = secret!;
  }
  let requestBody: string | undefined;
  try {
    requestBody = JSON.stringify(body);
  } catch {
    throw new ServiceError(
      'CONVENIENCE_RELAY_FAILED',
      '편의점 릴레이 요청에 실패했습니다.',
      502,
      false,
    );
  }
  const retryRead = operation === 'gs25-stock' || operation === 'gs25-products';
  const budget = retryRead ? Math.min(timeout, 15000) : timeout;
  const deadline = Date.now() + budget;
  const maxAttempts = retryRead ? 2 : 1;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const remaining = deadline - Date.now();
    if (retryRead && remaining <= 0) {
      throw new ServiceError(
        'CONVENIENCE_RELAY_TIMEOUT',
        '편의점 릴레이 요청 시간이 초과되었습니다.',
        504,
        true,
      );
    }
    const attemptTimeout =
      retryRead && attempt === 1 ? Math.max(1, Math.floor((budget - 250) / 2)) : remaining;
    const { controller, timeoutId } = createTimeoutController(Math.min(attemptTimeout, remaining));
    let readingResponse = false;
    try {
      const response = await fetch(`${url!.replace(/\/$/, '')}/v1/convenience/${operation}`, {
        method: 'POST',
        headers,
        body: requestBody,
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status !== 200) {
        let cuRelayErrorEnvelope = false;
        if (operation === 'seven-stock' && response.status === 502) {
          const data: unknown = await response.json().catch(() => undefined);
          const failure = parseSevenStockFailure(
            data && typeof data === 'object'
              ? (data as Record<string, unknown>).upstreamError
              : undefined,
          );
          if (failure)
            throw new ServiceError(
              'CONVENIENCE_RELAY_FAILED',
              `${failure.message} ${EXTERNAL_SERVICE_RETRY_HINT}`,
              502,
              false,
              failure.status,
              undefined,
              failure,
            );
        } else if (
          operation.startsWith('cu-') &&
          response.status === 502 &&
          /^[1-5]\d{2}$/.test(response.headers.get('x-relay-upstream-status') ?? '')
        ) {
          cuRelayErrorEnvelope = await isCuRelayErrorEnvelope(response, controller.signal);
          if (controller.signal.aborted)
            throw new ServiceError(
              'CONVENIENCE_RELAY_TIMEOUT',
              '편의점 릴레이 요청 시간이 초과되었습니다.',
              504,
              true,
            );
        } else void response.body?.cancel().catch(() => undefined);
        const status = response.status;
        const delay = parseRetryAfterDelayMs(response) ?? 250;
        if (
          retryRead &&
          attempt < maxAttempts &&
          [502, 503, 504].includes(status) &&
          delay < deadline - Date.now()
        ) {
          clearTimeout(timeoutId);
          await new Promise((resolve) => setTimeout(resolve, delay));
          continue;
        }
        throw new ServiceError(
          'CONVENIENCE_RELAY_FAILED',
          '편의점 릴레이 요청에 실패했습니다.',
          status === 429 || status === 503 || status === 504 ? status : 502,
          status === 429 || status >= 500,
          (!operation.startsWith('cu-') || (status === 502 && cuRelayErrorEnvelope)) &&
            /^[1-5]\d{2}$/.test(response.headers.get('x-relay-upstream-status') ?? '')
            ? Number(response.headers.get('x-relay-upstream-status'))
            : operation.startsWith('cu-') || (operation.startsWith('seven-') && status === 502)
              ? undefined
              : status,
          parseRelayQuota(status, response.headers),
        );
      }
      readingResponse = true;
      const data: unknown = await response.json();
      if (operation === 'seven-stock') {
        const failure = parseSevenStockFailure(
          data && typeof data === 'object'
            ? (data as Record<string, unknown>).upstreamError
            : undefined,
        );
        if (failure)
          throw new ServiceError(
            'CONVENIENCE_RELAY_FAILED',
            `${failure.message} ${EXTERNAL_SERVICE_RETRY_HINT}`,
            502,
            false,
            failure.status,
            undefined,
            failure,
          );
      }
      if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        ('success' in data && data.success === false) ||
        (isEmart24Operation(operation)
          ? !emart24DirectRouteSpecs[operation].response.safeParse(data).success
          : 'error' in data) ||
        ('resp_cd' in data && data.resp_cd !== '0000')
      )
        throw Error('Invalid response');
      return data as T;
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      if (!readingResponse && retryRead && attempt < maxAttempts && 250 < deadline - Date.now()) {
        clearTimeout(timeoutId);
        await new Promise((resolve) => setTimeout(resolve, 250));
        continue;
      }
      if (controller.signal.aborted)
        throw new ServiceError(
          'CONVENIENCE_RELAY_TIMEOUT',
          '편의점 릴레이 요청 시간이 초과되었습니다.',
          504,
          true,
        );
      throw new ServiceError(
        'CONVENIENCE_RELAY_FAILED',
        '편의점 릴레이 요청에 실패했습니다.',
        502,
        true,
      );
    } finally {
      clearTimeout(timeoutId);
      controller.abort();
    }
  }
  /* v8 ignore next */
  throw new Error('편의점 릴레이 요청을 완료하지 못했습니다.');
}
