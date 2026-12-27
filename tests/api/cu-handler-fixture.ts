/** CU 핸들러 검사에서만 사용하는 외부 요청과 응답 대역입니다. */
import { afterEach, beforeEach, vi } from 'vitest';
import type { handleCuFindStores } from '../../src/api/handlers.js';

export function stubCuRequests() {
  const mockFetch = vi.fn();
  beforeEach(() => {
    mockFetch.mockReset();
    vi.stubGlobal('fetch', mockFetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  return mockFetch;
}

export function createMockContext(
  query: Record<string, string> = {},
  env: Record<string, string> = {},
) {
  return {
    env,
    req: {
      query: (key: string) => query[key],
      param: () => undefined,
    },
    json: vi.fn().mockImplementation((data, status) => ({
      data,
      status: status || 200,
    })),
  } as unknown as Parameters<typeof handleCuFindStores>[0];
}
