/**
 * GS25 원본 서비스 장애 오류
 */
import { ServiceError } from '../../core/errors.js';

export class Gs25LocalSessionExpiredError extends ServiceError {
  constructor() {
    super('GS25_LOCAL_SESSION_EXPIRED', '로컬 GS25 접근 토큰이 만료됐거나 만료까지 1분 이하입니다. daiso setup gs25로 유효한 세션을 다시 지정하세요. 로컬 도구는 자동 갱신하지 않습니다.', 503, false);
  }
}

export class Gs25UpstreamUnavailableError extends Error {
  constructor() {
    super('GS25 재고 서비스 인증을 사용할 수 없습니다. 로컬 세션은 daiso setup gs25로 지정하세요. 운영자는 GS25_AUTH_SESSION_FILE의 인증 갱신 상태를 확인하세요. API 키 방식은 GS25_API_KEY 설정을 확인하세요. 로컬 CLI/MCP는 운영 중계의 GS25_AUTH_SESSION_FILE을 자동으로 사용하지 않습니다.');
    this.name = 'Gs25UpstreamUnavailableError';
  }
}

export function isGs25UpstreamUnavailableError(
  error: unknown,
): error is Gs25UpstreamUnavailableError {
  return error instanceof Gs25UpstreamUnavailableError;
}
