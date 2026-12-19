/**
 * 다이소 클라이언트 테스트
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDaisoAuthContext,
  daisoFetch,
  fetchDaisoHtml,
  fetchDaisoJson,
  fetchDaisoJsonWithAuth,
} from '../../../src/services/daiso/client.js';

const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Zyte 상품 검색', () => {
  it('설정된 키로 상품 검색을 요청하고 본문을 해석한다', async () => {
    vi.stubEnv('ZYTE_API_KEY', 'example-key');
    mockFetch.mockResolvedValue(new Response(JSON.stringify({
      statusCode: 200,
      httpResponseBody: Buffer.from(JSON.stringify({ result: 'ok' })).toString('base64'),
    })));
    const url = 'https://prdm.daisomall.co.kr/ssn/search/FindStoreGoods?searchTerm=test';
    await expect(fetchDaisoJson(url)).resolves.toEqual({ result: 'ok' });
    expect(mockFetch).toHaveBeenCalledWith('https://api.zyte.com/v1/extract', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ url, httpResponseBody: true }),
    }));
  });

  it('Zyte 오류와 대상 오류를 실패로 반환한다', async () => {
    vi.stubEnv('ZYTE_API_KEY', 'example-key');
    const url = 'https://prdm.daisomall.co.kr/ssn/search/FindStoreGoods';
    mockFetch.mockResolvedValueOnce(new Response('', { status: 429 }));
    await expect(fetchDaisoJson(url)).rejects.toThrow('HTTP 429');
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: 403 })));
    await expect(fetchDaisoJson(url)).rejects.toThrow('HTTP 403');
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({})));
    await expect(fetchDaisoJson(url)).rejects.toThrow('HTTP 확인 불가');
  });

  it('인증, 제한 시간과 잘못된 응답을 구분한다', async () => {
    vi.stubEnv('ZYTE_API_KEY', 'example-key');
    const url = 'https://prdm.daisomall.co.kr/ssn/search/FindStoreGoods';
    mockFetch.mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(fetchDaisoJson(url)).rejects.toThrow('인증 확인 필요');
    mockFetch.mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'));
    await expect(fetchDaisoJson(url)).rejects.toThrow('시간이 초과');
    mockFetch.mockResolvedValueOnce(new Response('not-json'));
    await expect(fetchDaisoJson(url)).rejects.toThrow('Zyte API 응답이 올바른 JSON');
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: 200, httpResponseBody: 'bm90LWpzb24=' })));
    await expect(fetchDaisoJson(url)).rejects.toThrow('Zyte 대상 응답이 올바른 JSON');
    for (const cause of [new Error('network example-key'), 'network example-key']) {
      mockFetch.mockRejectedValueOnce(cause);
      await expect(fetchDaisoJson(url)).rejects.toThrow(
        /^Zyte API에 연결하지 못했습니다. 네트워크 상태를 확인하세요\.$/,
      );
    }
    mockFetch.mockRejectedValueOnce(new DOMException('example-key', 'AbortError'));
    await expect(fetchDaisoJson(url)).rejects.toMatchObject({
      name: 'AbortError', message: 'Zyte API 요청을 취소했습니다.',
    });
    mockFetch.mockResolvedValueOnce(new Response('', { status: 503 }));
    await expect(fetchDaisoJson(url)).rejects.toThrow('요청 실패: HTTP 503');
  });

  it('호출자가 지정한 취소 신호와 시간 제한을 적용한다', async () => {
    vi.stubEnv('ZYTE_API_KEY', 'example-key');
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ statusCode: 200, httpResponseBody: 'e30=' })));
    const controller = new AbortController();
    await fetchDaisoJson('https://prdm.daisomall.co.kr/ssn/search/FindStoreGoods', { signal: controller.signal, timeout: 1000 });
    expect(mockFetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ statusCode: 200, httpResponseBody: 'e30=' })));
    await fetchDaisoJson('https://prdm.daisomall.co.kr/ssn/search/FindStoreGoods', { signal: controller.signal });
  });

  it('다른 대상 또는 명시적 POST는 직접 조회한다', async () => {
    vi.stubEnv('ZYTE_API_KEY', 'example-key');
    mockFetch.mockImplementation(async () => new Response('{}'));
    await fetchDaisoJson('https://example.com/api');
    await fetchDaisoJson('https://prdm.daisomall.co.kr/ssn/search/FindStoreGoods', { method: 'POST' });
    expect(mockFetch.mock.calls.every(([url]) => url !== 'https://api.zyte.com/v1/extract')).toBe(true);
  });

  it('process가 없는 환경에서는 직접 조회한다', async () => {
    mockFetch.mockResolvedValue(new Response('{}'));
    vi.stubGlobal('process', undefined);
    const url = 'https://prdm.daisomall.co.kr/ssn/search/FindStoreGoods';
    const result = fetchDaisoJson(url);
    vi.unstubAllGlobals();
    expect(mockFetch.mock.calls[0][0]).toBe(url);
    await expect(result).resolves.toEqual({});
  });
});

describe('daisoFetch', () => {
  it('다이소 기본 헤더를 포함한다', async () => {
    mockFetch.mockResolvedValue(new Response('OK'));

    await daisoFetch('https://example.com/api');

    expect(mockFetch).toHaveBeenCalledWith(
      'https://example.com/api',
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': expect.any(String),
          Accept: 'application/json, text/html, */*',
          'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
        }),
      }),
    );
  });

  it('커스텀 헤더를 병합한다', async () => {
    mockFetch.mockResolvedValue(new Response('OK'));

    await daisoFetch('https://example.com/api', {
      headers: { 'X-Custom': 'value' },
    });

    expect(mockFetch).toHaveBeenCalledWith(
      'https://example.com/api',
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Custom': 'value',
          Accept: 'application/json, text/html, */*',
        }),
      }),
    );
  });
});

describe('fetchDaisoJson', () => {
  it('JSON 응답을 반환한다', async () => {
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    const result = await fetchDaisoJson<{ ok: boolean }>('https://example.com/api');
    expect(result.ok).toBe(true);
  });

  it('GET 계열 요청은 일시적인 5xx 응답을 기본 재시도한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response('origin timeout', { status: 522, statusText: 'Origin Timeout' }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })));

    const result = await fetchDaisoJson<{ ok: boolean }>('https://example.com/api', { retryDelayMs: 0 });

    expect(result.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('POST 요청은 기본 재시도 대상에서 제외한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response('origin timeout', { status: 522, statusText: 'Origin Timeout' }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })));

    await expect(
      fetchDaisoJson<{ ok: boolean }>('https://example.com/api', {
        method: 'POST',
        retryDelayMs: 0,
      }),
    ).rejects.toThrow('API 요청 실패: 522 Origin Timeout');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('fetchDaisoHtml', () => {
  it('HTML 응답을 반환한다', async () => {
    mockFetch.mockResolvedValue(new Response('<html></html>'));
    const result = await fetchDaisoHtml('https://example.com/page');
    expect(result).toBe('<html></html>');
  });
});

describe('createDaisoAuthContext', () => {
  it('auth/request 응답으로 인증 컨텍스트를 만든다', async () => {
    mockFetch.mockResolvedValue(
      new Response('sample-token', {
        headers: {
          'X-DM-UID': 'dm-uid-123',
        },
      }),
    );

    const context = await createDaisoAuthContext();

    expect(context.dmUid).toBe('dm-uid-123');
    expect(context.cookie).toBe('DM_UID=dm-uid-123');
    expect(context.authorization).toMatch(/^Bearer /);
  });


  it('응답 상태가 실패면 에러를 던진다', async () => {
    mockFetch.mockResolvedValue(new Response('nope', { status: 500, statusText: 'Internal Server Error' }));

    await expect(createDaisoAuthContext()).rejects.toThrow('다이소 인증 토큰 요청 실패: 500');
  });

  it('토큰이 비어 있으면 에러를 던진다', async () => {
    mockFetch.mockResolvedValue(
      new Response('   ', {
        headers: { 'X-DM-UID': 'dm-uid-123' },
      }),
    );

    await expect(createDaisoAuthContext()).rejects.toThrow('다이소 인증 토큰이 비어 있습니다.');
  });


  it('X-DM-UID 헤더가 없으면 에러를 던진다', async () => {
    mockFetch.mockResolvedValue(new Response('sample-token'));

    await expect(createDaisoAuthContext()).rejects.toThrow('X-DM-UID');
  });
});

describe('fetchDaisoJsonWithAuth', () => {
  it('인증 헤더를 포함해 요청한다', async () => {
    mockFetch
      .mockResolvedValueOnce(
        new Response('sample-token', {
          headers: { 'X-DM-UID': 'dm-uid-123' },
        }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })));

    const result = await fetchDaisoJsonWithAuth<{ ok: boolean }>('https://example.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hello: 'world' }),
    });

    expect(result.ok).toBe(true);
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://example.com/api',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: expect.stringMatching(/^Bearer /),
          'X-DM-UID': 'dm-uid-123',
          Cookie: 'DM_UID=dm-uid-123',
        }),
      }),
    );
  });
});
