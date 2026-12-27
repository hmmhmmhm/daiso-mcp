/** CU 재고 조회 불가 사유를 응답 형식과 전송 실패에 따라 구분합니다. */
import { HttpError, UnexpectedHtmlResponseError } from '../../utils/http.js';

export function cuStockUnavailableReason(error: unknown): string | null {
  if (error instanceof UnexpectedHtmlResponseError) {
    return 'CU 재고 API가 JSON 대신 HTML을 반환하여 재고를 확인할 수 없습니다.';
  }
  if (error instanceof HttpError) {
    if (error.status === 401) return 'CU 재고 조회에 인증이 필요합니다 (HTTP 401).';
    if (error.status === 429) return 'CU 재고 요청 한도에 도달했습니다 (HTTP 429).';
    if (error.status === 400 || error.status === 403)
      return `CU 재고 API가 차단되었습니다 (${error.status} Request Blocked).`;
  }
  return null;
}

export function isCuConnectTimeout(error: unknown) {
  return (
    error instanceof TypeError &&
    (error.cause as { code?: string } | undefined)?.code === 'UND_ERR_CONNECT_TIMEOUT'
  );
}

export class CuConnectionError extends Error {}

export function cuConnectionError(error: unknown, stores: boolean) {
  const reason = isCuConnectTimeout(error) ? '연결 시간 초과' : '연결 실패';
  const hint = stores
    ? '좌표를 빼고 매장명으로 검색하세요. 예) daiso cu-stores 강남'
    : '재고를 확인하지 못했습니다. 포켓CU에서 확인하세요. 가까운 매장 정보는 daiso cu-stores 매장명 --source website로 확인할 수 있습니다.';
  return new CuConnectionError(`CU ${reason}. ${hint}`, { cause: error });
}
