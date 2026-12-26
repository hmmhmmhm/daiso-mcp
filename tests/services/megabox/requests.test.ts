/** 메가박스 지점 조회 부하와 실패 판정 회귀 검사 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  __testOnlyClearMegaboxLocationCaches,
  fetchMegaboxNearbyTheaters,
  resolveMegaboxNearestTheater,
} from '../../../src/services/megabox/location.js';

const fetcher = vi.fn();
const params = { playDate: '20261226', latitude: 37.5, longitude: 127, limit: 1 };

function booking(count: number): Response {
  const areaBrchList = Array.from({ length: count }, (_, i) => ({
    brchNo: String(i + 1),
    brchNm: `극장 ${i + 1}`,
  }));
  return Response.json({ areaBrchList: [...areaBrchList, areaBrchList[0]] });
}

beforeEach(() => {
  __testOnlyClearMegaboxLocationCaches();
  vi.stubGlobal('fetch', fetcher.mockReset());
});

afterEach(() => {
  __testOnlyClearMegaboxLocationCaches();
  vi.unstubAllGlobals();
});

it('110개 지점을 모두 살피면서 중복 코드를 제거하고 마지막 지점이 가장 가까우면 선택한다', async () => {
  let active = 0;
  let peak = 0;
  const ids: string[] = [];
  fetcher.mockResolvedValueOnce(booking(110)).mockImplementation(async (_url, init) => {
    const id = new URLSearchParams(init.body).get('brchNo')!;
    ids.push(id);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    const lat = id === '110' ? '37.5' : '37.8';
    return new Response(`<a href="?lng=127.0&lat=${lat}">지도</a>`);
  });
  const found = await fetchMegaboxNearbyTheaters(params, { bypassCache: true });
  expect(found.theaters).toMatchObject([{ theaterId: '110', distanceKm: 0 }]);
  expect(peak).toBe(6);
  expect(ids).toHaveLength(110);
  expect(new Set(ids).size).toBe(110);
});

it.each([
  [401, 'MEGABOX_ACCESS_DENIED', false],
  [403, 'MEGABOX_ACCESS_DENIED', false],
  [429, 'MEGABOX_RATE_LIMITED', true],
  [503, 'MEGABOX_UNAVAILABLE', true],
] as const)(
  'HTTP %i이면 남은 지점을 요청하거나 빈 목록으로 처리하지 않는다',
  async (status, code, retryable) => {
    fetcher
      .mockResolvedValueOnce(booking(110))
      .mockImplementation(async () => new Response('원본 응답 비공개', { status }));
    await expect(fetchMegaboxNearbyTheaters(params)).rejects.toMatchObject({
      code,
      retryable,
      upstreamStatus: status,
      message: expect.not.stringContaining('원본 응답'),
    });
    expect(fetcher).toHaveBeenCalledTimes(7);
  },
);

it('등록 지점의 상세 요청이 전부 실패하면 극장 없음으로 판단하지 않는다', async () => {
  fetcher.mockResolvedValueOnce(booking(1)).mockRejectedValueOnce(new Error('detail failed'));
  await expect(resolveMegaboxNearestTheater(params)).rejects.toMatchObject({
    code: 'MEGABOX_THEATER_INFO_FAILED',
    retryable: true,
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('HTTP 404인 지점 하나는 제외하고 다른 지점의 좌표는 사용한다', async () => {
  fetcher
    .mockResolvedValueOnce(booking(2))
    .mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce(new Response('<a href="?lng=127.0&lat=37.5">지도</a>'));
  expect((await fetchMegaboxNearbyTheaters(params)).theaters).toMatchObject([{ theaterId: '2' }]);
});

it('상세 시간 초과를 좌표 누락으로 취급하지 않는다', async () => {
  fetcher
    .mockResolvedValueOnce(booking(1))
    .mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
  await expect(fetchMegaboxNearbyTheaters(params)).rejects.toMatchObject({
    code: 'MEGABOX_THEATER_TIMEOUT',
    status: 504,
  });
});

it('목록이 HTML이면 원본 내용을 노출하지 않고 잘못된 응답으로 처리한다', async () => {
  fetcher.mockResolvedValueOnce(new Response('<h1>원본 오류 세부 정보</h1>'));
  await expect(fetchMegaboxNearbyTheaters(params)).rejects.toMatchObject({
    code: 'MEGABOX_INVALID_RESPONSE',
    upstreamStatus: 200,
    message: expect.not.stringContaining('원본 오류 세부 정보'),
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(['null', '[]', '42'])(
  '지점 목록 객체가 없는 %s 응답으로 영업 지점이 없다고 판단하지 않는다',
  async (body) => {
    fetcher.mockResolvedValueOnce(new Response(body));
    await expect(fetchMegaboxNearbyTheaters(params)).rejects.toMatchObject({
      code: 'MEGABOX_INVALID_RESPONSE',
    });
  },
);

it.each(['목록', '상세'])('메가박스 %s 연결이 끊기면 남은 요청을 멈춘다', async (stage) => {
  if (stage === '상세') fetcher.mockResolvedValueOnce(booking(110));
  fetcher.mockRejectedValue(new TypeError('fetch failed'));
  await expect(fetchMegaboxNearbyTheaters(params)).rejects.toMatchObject({
    code: 'MEGABOX_UNAVAILABLE',
    retryable: true,
    status: 503,
  });
  expect(fetcher).toHaveBeenCalledTimes(stage === '상세' ? 7 : 1);
});

it('비표준 지점 요청 오류가 연속되면 전체 지점까지 반복하지 않는다', async () => {
  fetcher.mockResolvedValueOnce(booking(110)).mockRejectedValue(new Error('disconnected'));
  await expect(fetchMegaboxNearbyTheaters(params)).rejects.toMatchObject({
    code: 'MEGABOX_THEATER_INFO_FAILED',
  });
  expect(fetcher.mock.calls.length).toBeLessThanOrEqual(12);
});

it('404가 연속되더라도 살아 있는 뒤쪽 지점까지 확인한다', async () => {
  fetcher.mockResolvedValueOnce(booking(9));
  for (let i = 0; i < 8; i++) fetcher.mockResolvedValueOnce(new Response('', { status: 404 }));
  fetcher.mockResolvedValueOnce(new Response('<a href="?lng=127.0&lat=37.5">지도</a>'));
  expect((await fetchMegaboxNearbyTheaters(params)).theaters).toMatchObject([{ theaterId: '9' }]);
  expect(fetcher).toHaveBeenCalledTimes(10);
});
