/**
 * 디트릭스 회차 조회 범위 제한과 극장명 정확 일치 우선 테스트
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleDtryxGetRemainingSeats,
  handleDtryxListNowShowing,
} from '../../../src/api/dtryxHandlers.js';
import type { McpToolResponse } from '../../../src/core/types.js';
import { pickDtryxCinema, resolveDtryxCinemas } from '../../../src/services/dtryx/location.js';
import { createGetRemainingSeatsTool } from '../../../src/services/dtryx/tools/getRemainingSeats.js';
import { createListNowShowingTool } from '../../../src/services/dtryx/tools/listNowShowing.js';
import type { DtryxCinema } from '../../../src/services/dtryx/types.js';
import {
  DTRYX_FILTER_REQUIRED,
  DTRYX_MAX_SEAT_CINEMAS,
  getDtryxSeatScopeError,
} from '../../../src/services/dtryx/validation.js';

// 극장 목록 원본 조회는 catalog 테스트에서 따로 검증하고, 여기서는 내장 목록으로 고정합니다.
vi.mock('../../../src/services/dtryx/catalog.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadDtryxCatalog: async () => ({
    source: 'builtin',
    cinemas: (await import('../../../src/services/dtryx/location.js')).DTRYX_CINEMAS,
  }),
}));

vi.mock('../../../src/services/dtryx/location.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/services/dtryx/location.js')>();
  return { ...actual, resolveDtryxCinemas: vi.fn(actual.resolveDtryxCinemas) };
});

const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function context(query: Record<string, string> = {}) {
  return {
    env: {},
    req: { query: (key: string) => query[key], param: () => undefined, url: 'https://example.com' },
    json: vi.fn().mockImplementation((data, status) => ({ data, status: status || 200 })),
  } as unknown as Parameters<typeof handleDtryxGetRemainingSeats>[0];
}

function cinema(cinemaCode: string, cinemaName: string): DtryxCinema {
  return { brandCode: 'etc', cinemaCode, cinemaName, region: '서울', address: '' };
}

function payload(response: McpToolResponse): Record<string, unknown> {
  return JSON.parse(response.content[0]?.text ?? '{}') as Record<string, unknown>;
}

describe('회차 조회 범위 검사', () => {
  it('cinemaCode, keyword, region, brandCode 가 모두 없으면 조건을 요구한다', () => {
    expect(getDtryxSeatScopeError({}, 22)).toBe(DTRYX_FILTER_REQUIRED);
    expect(getDtryxSeatScopeError({ keyword: '  ', region: ' ', brandCode: ' ' }, 22)).toBe(
      DTRYX_FILTER_REQUIRED,
    );
  });

  it('brandCode 만 있어도 상한 안이면 조회한다', () => {
    expect(getDtryxSeatScopeError({ brandCode: 'spacedog' }, 1)).toBeUndefined();
    expect(getDtryxSeatScopeError({ brandCode: 'etc' }, DTRYX_MAX_SEAT_CINEMAS + 1)).toContain(
      `${DTRYX_MAX_SEAT_CINEMAS + 1}곳`,
    );
  });

  it('조건이 있어도 극장이 상한을 넘으면 범위를 좁히도록 안내한다', () => {
    const count = DTRYX_MAX_SEAT_CINEMAS + 1;

    expect(getDtryxSeatScopeError({ keyword: '네' }, count)).toContain(`${count}곳`);
    expect(getDtryxSeatScopeError({ region: '강원' }, DTRYX_MAX_SEAT_CINEMAS)).toBeUndefined();
  });

  it.each([{}, { brandCode: ' ' }, { keyword: ' ' }])(
    'API 와 MCP 모두 원본을 호출하지 않고 거절한다: %o',
    async (query) => {
      const api = (await handleDtryxGetRemainingSeats(context(query))) as unknown as {
        status: number;
        data: { error: { code: string; message: string } };
      };
      const mcp = await createGetRemainingSeatsTool().handler(query);

      expect(api.status).toBe(400);
      expect(api.data.error).toEqual({
        code: 'DTRYX_FILTER_REQUIRED',
        message: DTRYX_FILTER_REQUIRED,
      });
      expect(mcp).toEqual({
        isError: true,
        content: [{ type: 'text', text: DTRYX_FILTER_REQUIRED }],
      });
      expect(mockFetch).not.toHaveBeenCalled();
    },
  );

  it('조건에 맞는 극장이 상한을 넘으면 API 와 MCP 모두 거절한다', async () => {
    const many = Array.from({ length: DTRYX_MAX_SEAT_CINEMAS + 1 }, (_, index) =>
      cinema(String(index).padStart(6, '0'), `극장${index}`),
    );
    vi.mocked(resolveDtryxCinemas).mockReturnValueOnce(many).mockReturnValueOnce(many);

    const api = (await handleDtryxGetRemainingSeats(context({ keyword: '극장' }))) as unknown as {
      status: number;
      data: { error: { code: string; message: string } };
    };
    const mcp = await createGetRemainingSeatsTool().handler({ keyword: '극장' });

    expect(api.status).toBe(400);
    expect(api.data.error.code).toBe('DTRYX_FILTER_REQUIRED');
    expect(api.data.error.message).toContain(`${many.length}곳`);
    expect(mcp.isError).toBe(true);
    expect(mcp.content[0]?.text).toBe(api.data.error.message);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('brandCode 만 넘긴 API 와 MCP 회차 조회는 원본 조회로 넘어간다', async () => {
    mockFetch.mockRejectedValue(new Error('network'));

    const api = (await handleDtryxGetRemainingSeats(
      context({ brandCode: 'spacedog' }),
    )) as unknown as { status: number };
    const mcp = await createGetRemainingSeatsTool().handler({ brandCode: 'spacedog' });

    expect(api.status).not.toBe(400);
    expect(mcp.content[0]?.text).not.toBe(DTRYX_FILTER_REQUIRED);
    expect(mockFetch).toHaveBeenCalled();
  });
});

describe('극장명 정확 일치 우선', () => {
  const list = [cinema('000001', '아트하우스모모 2관'), cinema('000002', '모모')];

  it('이름이 정확히 일치하는 극장을 먼저 고르고 나머지는 후보로 둔다', () => {
    expect(pickDtryxCinema(list, ' 모 모 ')).toEqual({ cinema: list[1], candidates: [list[0]] });
  });

  it('정확히 일치하는 극장이 없거나 키워드가 없으면 첫 번째 극장을 고른다', () => {
    expect(pickDtryxCinema(list, '모')?.cinema).toBe(list[0]);
    expect(pickDtryxCinema(list)?.cinema).toBe(list[0]);
    expect(pickDtryxCinema([], '모모')).toBeUndefined();
  });

  it('상영작 응답에 선택되지 않은 후보를 함께 담는다', async () => {
    vi.mocked(resolveDtryxCinemas).mockReturnValueOnce(list).mockReturnValueOnce(list);
    mockFetch.mockImplementation(
      async () =>
        new Response(JSON.stringify({ RetCode: 'success', Recordset: [] }), {
          headers: { 'Content-Type': 'application/json' },
        }),
    );

    const api = (await handleDtryxListNowShowing(context({ keyword: '모모' }))) as unknown as {
      data: { data: { cinema: DtryxCinema; candidates: DtryxCinema[] } };
    };
    const mcp = payload(await createListNowShowingTool().handler({ keyword: '모모' }));

    expect(api.data.data.cinema.cinemaCode).toBe('000002');
    expect(api.data.data.candidates.map((item) => item.cinemaCode)).toEqual(['000001']);
    expect(mcp.cinema).toEqual(api.data.data.cinema);
    expect(mcp.candidates).toEqual(api.data.data.candidates);
    expect(String(mockFetch.mock.calls[0]?.[0])).toContain('CinemaCd=000002');
  });
});
