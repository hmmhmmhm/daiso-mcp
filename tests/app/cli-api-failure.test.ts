import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';
import { fetchEnvelope } from '../../src/cli/interactiveFetch.js';
import { runCuItemSearch } from '../../src/cli/interactiveItemSearch.js';
import { apiFailure, humanFailure } from '../../src/cli/apiFailure.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

async function invoke(args: string[], fetchImpl: typeof fetch) {
  const errors: string[] = [];
  const output: string[] = [];
  const result = await runCli(args, {
    fetchImpl,
    writeErr: (text) => errors.push(text),
    writeOut: (text) => output.push(text),
  });
  expect(result).toBe(1);
  expect(output).toEqual([]);
  return errors;
}

it.each([
  ['products', '상자'],
  ['stores', '강남역'],
  ['get', '/api/daiso/products', '--q', '상자'],
])('HTTP 오류는 --json에서 stderr 한 건으로 파싱할 수 있다 %s', async (...args) => {
  const result = await invoke([...args, '--json'], async () =>
    Response.json(
      {
        success: false,
        error: { code: 'SEARCH_FAILED', message: 'Zyte API 인증 확인 필요: HTTP 401' },
        diagnostics: { retryable: false, providerRaw: 'do-not-print', service: 'daiso' },
        raw: 'do-not-print',
      },
      { status: 500 },
    ),
  );
  expect(result).toHaveLength(1);
  expect(JSON.parse(result[0])).toMatchObject({
    success: false,
    error: { code: 'SEARCH_FAILED' },
    diagnostics: {
      status: 500,
      retryable: false,
      service: 'daiso',
      hint: expect.stringContaining('daiso setup status'),
    },
  });
  expect(result[0]).not.toContain('do-not-print');
});

it('일반 출력에서는 HTML과 원문 로그를 숨기고 오류 코드와 복구 방법을 안내한다', async () => {
  const result = await invoke(['products', '수납박스'], async () =>
    Response.json(
      {
        error: { code: 'SEARCH_FAILED', message: 'Zyte API 요청 한도 초과: HTTP 429' },
        raw: 'do-not-print',
      },
      { status: 503 },
    ),
  );
  expect(result.join(' ')).toContain('HTTP 503 [SEARCH_FAILED]');
  expect(result.join(' ')).toContain('사용량과 한도');
  expect(result.join(' ')).not.toContain('do-not-print');
  const html = await invoke(
    ['stores', '강남역'],
    async () => new Response('<html>do-not-print</html>', { status: 403 }),
  );
  expect(html.join(' ')).not.toContain('do-not-print');
  expect(html.join(' ')).toContain('HTTP 403');
});

it('네트워크 예외와 파싱 오류도 올바른 JSON으로 출력하고 비밀값을 지운다', async () => {
  vi.stubEnv('ZYTE_API_KEY', 'private-value+trace');
  const result = await invoke(['products', '상자', '--json'], async () => {
    throw Error('invalid private-value%2Btrace\nmore');
  });
  expect(JSON.parse(result[0]).error.message).toContain('[REDACTED]');
  expect(result[0]).not.toContain('private-value');
  const broken = await invoke(
    ['stores', '강남역', '--json'],
    async () => new Response('private-sentinel'),
  );
  expect(broken[0]).not.toContain('private-sentinel');
  expect(JSON.parse(broken[0]).success).toBe(false);
});

it('대화형 조회에서 인증 문제의 복구 방법과 상태 코드를 보존한다', async () => {
  const fetchImpl = async () =>
    Response.json({ error: { code: 'GS25_AUTH', message: 'GS25 세션 만료' } }, { status: 401 });
  await expect(fetchEnvelope(fetchImpl, '/api/gs25/inventory')).rejects.toThrow('daiso setup gs25');
  const upstream = apiFailure(502, { error: { message: 'Zyte 대상 응답 실패: HTTP 403' } });
  expect(humanFailure(upstream).join(' ')).toContain('다이소몰');
});

it('대화형 CU는 원본 차단을 상품 없음으로 오인하지 않는다', async () => {
  const lines: string[] = [];
  const fetchImpl = async () =>
    Response.json({
      success: true,
      data: {
        inventory: { available: false, unavailableReason: '재고 요청 거절', items: [] },
      },
    });
  await runCuItemSearch(
    { fetchImpl, writeOut: (v) => lines.push(v), writeErr: vi.fn() },
    { ask: async () => '커피', close: vi.fn() },
    { name: '강남', address: '서울', phone: '' },
  );
  expect(lines.join(' ')).toContain('포켓CU');
  expect(lines.join(' ')).not.toContain('검색된 상품이 없습니다');
});

it.each([
  ['products', '--json'],
  ['inventory', '123', '--bogus', '--json'],
  ['cu-inventory', '--json=true'],
  ['get', 'http://', '--json'],
  ['get', 'https://example:never-print@example.test', '--json'],
  ['products', '상자', '--__proto__', 'off', '--json'],
  ['unknown', '--json'],
])('잘못된 명령과 옵션은 --json에서 단일 오류를 출력한다 %#', async (...args) => {
  const fetch = vi.fn();
  const errors = await invoke(args, fetch);
  expect(errors).toHaveLength(1);
  expect(errors[0]).not.toContain('never-print');
  expect(JSON.parse(errors[0])).toMatchObject({
    success: false,
    error: { code: 'INVALID_ARGUMENT', message: expect.any(String) },
  });
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ['products', '수납'],
  ['stores', '강남역'],
])(
  'HTTP 200이어도 실패 응답은 성공 처리하거나 다른 검색어로 요청하지 않는다 %s',
  async (...args) => {
    const fetch = vi.fn(async () =>
      Response.json({ success: false, error: { code: 'SEARCH_FAILED', message: '조회 불가' } }),
    );
    const errors = await invoke([...args, '--json'], fetch);
    expect(fetch).toHaveBeenCalledOnce();
    expect(JSON.parse(errors[0])).toMatchObject({
      success: false,
      error: { code: 'SEARCH_FAILED', message: '조회 불가' },
      diagnostics: { status: 200 },
    });
  },
);

it('지원 종료와 상태 확인 실패도 자동화에서 구분한다', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  const retired = await invoke(['lottemart-stores', '--json'], fetch);
  expect(JSON.parse(retired[0]).error.code).toBe('SERVICE_RETIRED');
  const unhealthy = await invoke(['health', '--json'], fetch);
  expect(JSON.parse(unhealthy[0]).error.code).toBe('HEALTH_CHECK_FAILED');
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([
  ['codex', '--exec', 'false'],
  ['claude', '--exec', '--exec'],
  ['codex', '--exec=true'],
  ['claude', 'unexpected'],
])('등록 옵션이 모호하면 설정을 변경하지 않는다 %#', async (...args) => {
  const runCommand = vi.fn();
  const result = await runCli(args, { runCommand, writeErr: vi.fn(), writeOut: vi.fn() });
  expect(result).toBe(1);
  expect(runCommand).not.toHaveBeenCalled();
});
