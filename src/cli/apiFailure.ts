/** 로컬 API가 제공한 진단을 CLI와 대화형 메뉴에서 같은 방식으로 안내합니다. */
import { redactSecrets } from '../utils/redactSecrets.js';

const credentialNames = [
  'ZYTE_API_KEY',
  'NAVER_CLIENT_ID',
  'NAVER_CLIENT_SECRET',
  'KAKAO_REST_API_KEY',
  'OPINET_API_KEY',
  'GS25_API_KEY',
  'GS25_LOCAL_ACCESS_TOKEN',
  'GS25_LOCAL_DEVICE_ID',
  'GS25_LOCAL_SESSION_FILE',
];

export function safeMessage(message: string) {
  const keys = credentialNames
    .map((name) => process.env[name])
    .filter((value): value is string => Boolean(value));
  return redactSecrets(message, keys)
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, 800);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recoveryHint(message: string, source: Record<string, unknown>): string | undefined {
  if (message.includes('GS25') && /인증|세션/.test(message))
    return '정상 로그인 세션을 준비한 뒤 daiso setup gs25로 파일 경로를 지정하세요.';
  if (source.retryable === false && typeof source.hint === 'string')
    return safeMessage(source.hint);
  if (message.includes('Zyte 대상'))
    return '다이소몰의 응답을 확인하세요. Zyte 키의 인증 결과와는 별개입니다.';
  if (message.includes('Zyte API 인증'))
    return 'daiso setup status로 키 출처를 확인하고 daiso setup으로 연결을 확인하세요.';
  if (message.includes('Zyte API 요청 한도')) return 'Zyte 계정의 사용량과 한도를 확인하세요.';
  if (typeof source.hint === 'string') return safeMessage(source.hint);
}

export function apiFailure(status: number, payload: unknown) {
  const data = record(payload) ? payload : {};
  const error = record(data.error) ? data.error : {};
  const code =
    typeof error.code === 'string' && /^[A-Z0-9_]{1,96}$/.test(error.code)
      ? error.code
      : 'LOCAL_REQUEST_FAILED';
  const message =
    typeof error.message === 'string' && error.message.trim()
      ? safeMessage(error.message)
      : '응답에서 오류 원인을 확인할 수 없습니다.';
  const diagnostics: Record<string, unknown> = { status };
  const source = record(data.diagnostics) ? data.diagnostics : {};
  for (const key of [
    'retryable',
    'service',
    'operation',
    'quotaReason',
    'retryAfter',
    'upstreamCode',
    'upstreamStatus',
    'upstreamMessage',
  ]) {
    const value = source[key];
    if (typeof value === 'string') diagnostics[key] = safeMessage(value);
    else if (typeof value === 'number' || typeof value === 'boolean') diagnostics[key] = value;
  }
  const hint = recoveryHint(message, source);
  return {
    success: false,
    error: { code, message },
    diagnostics: { ...diagnostics, status, code, message, hint },
  };
}

export function humanFailure(failure: ReturnType<typeof apiFailure>): string[] {
  const { code, message } = failure.error;
  const { status, hint } = failure.diagnostics;
  const lines = [`요청 실패: HTTP ${status} [${code}]`, message];
  if (
    hint &&
    !message.includes(hint) &&
    !message.includes('daiso setup') &&
    !message.includes('공식 앱') &&
    !message.includes('포켓CU') &&
    !message.includes('수량은 미확인')
  )
    lines.push(hint);
  return lines;
}

/** API 진단은 유지하고 여러 줄의 입력 오류와 사용법은 stderr 한 건으로 묶습니다. */
export function jsonCommandError(errors: string[]): string {
  const [first, ...rest] = errors;
  if (!rest.length && first.startsWith('{')) {
    try {
      const payload: unknown = JSON.parse(first);
      if (record(payload) && payload.success === false && record(payload.error)) return first;
    } catch {
      // 일반 오류 문구를 JSON과 혼동하지 않습니다.
    }
  }
  const code = first.includes('서비스 지원이 종료')
    ? 'SERVICE_RETIRED'
    : first.startsWith('서버 상태 확인')
      ? 'HEALTH_CHECK_FAILED'
      : 'INVALID_ARGUMENT';
  return JSON.stringify({
    success: false,
    error: { code, message: safeMessage(first) },
    ...(rest.length ? { hints: rest.map(safeMessage) } : {}),
  });
}
