/** 세븐일레븐 공식 점포찾기 한 건만 명시적으로 Zyte에 전달합니다. */
import type { SevenElevenStoreDirectory } from '../services/seveneleven/types.js';
import { ZyteFailure, zyteApiFailure } from '../core/zyteFailure.js';
import { HttpError } from '../utils/http.js';
import { publicText } from '../utils/publicText.js';
import { loadZyteKey } from './zyteKey.js';
import {
  maxDirectoryBytes,
  parseSevenStoreDirectory,
  sevenDirectoryUrl,
} from './sevenStoreDirectory.js';

const invalid = 'Zyte에서 세븐일레븐 공식 점포찾기 결과를 확인하지 못했습니다.';

function providerError(status: number) {
  if (status === 401 || status === 403)
    return 'Zyte 인증 또는 권한을 확인하세요. daiso setup zyte로 키를 설정할 수 있습니다.';
  if (status === 402 || status === 429) return 'Zyte 요금제와 사용 한도를 확인하세요.';
  return `Zyte 점포찾기 요청이 실패했습니다 (HTTP ${status}). 자동으로 재시도하지 않습니다.`;
}

function readBody(text: string) {
  const { url, statusCode, httpResponseBody } = JSON.parse(text);
  if (
    url !== sevenDirectoryUrl ||
    !Number.isInteger(statusCode) ||
    statusCode < 100 ||
    statusCode > 599
  )
    throw new Error(invalid);
  if (statusCode !== 200)
    throw new ZyteFailure(
      'ZYTE_SEVEN_TARGET_FAILED',
      `세븐일레븐 공식 점포찾기가 HTTP ${statusCode}을 반환했습니다. 다른 경로로 재요청하지 않습니다.`,
      statusCode,
    );
  if (typeof httpResponseBody !== 'string') throw new Error(invalid);
  const bytes = Buffer.from(httpResponseBody, 'base64');
  if (bytes.length > maxDirectoryBytes || bytes.toString('base64') !== httpResponseBody)
    throw new Error(invalid);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export const sevenZyteDirectory: SevenElevenStoreDirectory = async (query, limit, timeout) => {
  if (
    !/^(?=.*[가-힣a-zA-Z])[가-힣a-zA-Z0-9 ()·-]{1,50}$/.test(query) ||
    /\d{3}[- ]?\d{3}/.test(query)
  )
    throw new ZyteFailure(
      'ZYTE_INPUT_INVALID',
      'Zyte에는 개인정보 없이 1~50자의 매장명이나 지역명만 입력하세요.',
    );
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 120000)
    throw new ZyteFailure('ZYTE_INPUT_INVALID', 'Zyte 요청 시간은 1~120000ms로 입력하세요.');
  const key = loadZyteKey();
  if (!key)
    throw new ZyteFailure(
      'ZYTE_KEY_REQUIRED',
      'Zyte 키가 없습니다. daiso setup zyte로 설정하거나 무료 조회에 --source website를 사용하세요.',
    );
  const signal = AbortSignal.timeout(timeout);
  try {
    const init = {
      method: 'POST',
      credentials: 'omit',
      redirect: 'manual',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'),
      },
      body: JSON.stringify({
        url: sevenDirectoryUrl,
        httpRequestMethod: 'POST',
        httpRequestText: new URLSearchParams({ storeText: query, hiddentext: 'none' }).toString(),
        customHttpRequestHeaders: [
          { name: 'Content-Type', value: 'application/x-www-form-urlencoded' },
        ],
        httpResponseBody: true,
        followRedirect: false,
      }),
    } as const;
    const response = await fetch('https://api.zyte.com/v1/extract', init);
    const html = readBody(await publicText(response, 6 * 1024 * 1024, invalid));
    const result = parseSevenStoreDirectory(html, query, limit);
    return {
      ...result,
      storeNotice: 'Zyte로 세븐일레븐 공식 점포찾기를 조회했습니다. ' + result.storeNotice,
    };
  } catch (error) {
    if (signal.aborted)
      throw new ZyteFailure(
        'ZYTE_REQUEST_FAILED',
        'Zyte 점포찾기 시간이 초과됐습니다. 자동으로 재시도하지 않습니다.',
      );
    if (error instanceof HttpError) throw zyteApiFailure(error.status, providerError(error.status));
    if (error instanceof ZyteFailure) throw error;
    throw new ZyteFailure('ZYTE_REQUEST_FAILED', invalid);
  }
};
