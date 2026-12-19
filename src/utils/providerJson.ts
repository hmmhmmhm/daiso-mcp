import { fetchJson, HttpError, UnexpectedHtmlResponseError, type FetchOptions } from './http.js';

/** 인증 헤더와 인증 쿼리가 있는 요청은 리디렉션을 따라가지 않고 원문 없이 진단합니다. */
export async function fetchProviderJson<T>(
  service: '네이버 지역 검색' | '오피넷',
  url: URL,
  options: Pick<FetchOptions, 'headers' | 'fetchImpl' | 'timeout'>,
): Promise<T> {
  try {
    return await fetchJson<T>(url.toString(), { ...options, redirect: 'manual' });
  } catch (error) {
    if (error instanceof HttpError) {
      const status = error.status;
      const hint =
        status === 429
          ? '요청 한도를 확인한 후 다시 시도하세요.'
          : status === 401 || status === 403
            ? '인증 설정과 서비스 접근 권한을 확인하세요.'
            : '잠시 후 다시 시도하세요.';
      throw new Error(`${service} API 호출 실패: HTTP ${status}. ${hint}`);
    }
    if (error instanceof SyntaxError || error instanceof UnexpectedHtmlResponseError)
      throw new Error(`${service} API 응답이 올바른 JSON이 아닙니다.`);
    throw new Error(`${service} API에 연결하지 못했습니다. 네트워크 상태를 확인하세요.`);
  }
}
