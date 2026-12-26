/** 롯데시네마 상영 회차 요청 공유와 잔여 좌석 갱신 검사 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createScheduleLookup } from '../../../src/services/lottecinema/client.js';
import { createLotteCinemaService } from '../../../src/services/lottecinema/index.js';

const fetcher = vi.fn();
const params = { playDate: '20261226', theaterId: '1016' };

function ticketing(count: number): Response {
  const theater = {
    CinemaID: '1016',
    CinemaNameKR: '월드타워',
    DivisionCode: '1',
    DetailDivisionCode: '0001',
  };
  const movies = Array.from({ length: count }, (_, i) => ({
    RepresentationMovieCode: String(i + 1),
    MovieNameKR: `영화 ${i + 1}`,
  }));
  return Response.json({
    Cinemas: { Cinemas: { Items: [theater, theater] } },
    Movies: { Movies: { Items: [...movies, movies[0]] } },
  });
}

beforeEach(() => vi.stubGlobal('fetch', fetcher.mockReset()));
afterEach(() => vi.unstubAllGlobals());

it('두 도구의 52개 영화 조회를 한 번만 보내고 다음 호출에서는 잔여 좌석을 갱신한다', async () => {
  let active = 0;
  let peak = 0;
  let remaining = 15;
  const ids: string[] = [];
  fetcher.mockImplementation(async (_url, { body }: { body: FormData }) => {
    const { MethodName, representationMovieCode: id } = JSON.parse(String(body.get('paramList')));
    if (MethodName === 'GetTicketingPageTOBE') return ticketing(52);
    ids.push(id);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return Response.json({
      PlaySeqs: {
        Items: [
          {
            CinemaID: '1016',
            RepresentationMovieCode: id,
            ScreenID: id,
            PlaySequence: '1',
            StartTime: '1400',
            EndTime: '1600',
            TotalSeatCount: 50,
            BookingSeatCount: remaining,
          },
        ],
      },
    });
  });
  const [, movies, seats] = createLotteCinemaService().getTools();
  const [list, first] = await Promise.all([
    movies.handler(params),
    seats.handler({ ...params, limit: 1 }),
  ]);
  const show = JSON.parse(list.content[0].text);
  expect(show.counts).toEqual({ theaters: 1, movies: 52, showtimes: 52 });
  expect(JSON.parse(first.content[0].text).seats).toMatchObject([{ remainingSeats: 15 }]);
  expect(fetcher).toHaveBeenCalledTimes(53);
  expect(new Set(ids).size).toBe(52);
  expect(peak).toBe(6);
  remaining = 0;
  const second = await seats.handler({ ...params, limit: 1 });
  expect(JSON.parse(second.content[0].text).seats).toMatchObject([{ remainingSeats: 0 }]);
  expect(fetcher).toHaveBeenCalledTimes(106);
});

it('서버, 영화, 지점, 날짜, 시간 제한이 다르면 요청을 공유하지 않는다', async () => {
  fetcher.mockImplementation(async () => Response.json({}));
  const lookup = createScheduleLookup();
  const other = createScheduleLookup();
  await Promise.all([
    lookup(params),
    lookup({ ...params, timeout: 15000 }),
    lookup({ ...params, timeout: 3000 }),
    lookup({ ...params, movieId: '100' }),
    lookup({ ...params, theaterId: '1017' }),
    lookup({ ...params, playDate: '20261227' }),
    other(params),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(6);
});

it('한도 초과 시 다음 회차를 요청하지 않고 실패를 보관하지 않는다', async () => {
  const lookup = createScheduleLookup();
  fetcher
    .mockResolvedValueOnce(ticketing(52))
    .mockImplementation(async () => new Response('한도', { status: 429 }));
  const first = lookup(params);
  expect(lookup(params)).toBe(first);
  await expect(first).rejects.toMatchObject({
    code: 'LOTTECINEMA_RATE_LIMITED',
    upstreamStatus: 429,
    retryable: true,
  });
  expect(fetcher).toHaveBeenCalledTimes(7);
  fetcher.mockResolvedValueOnce(Response.json({}));
  expect((await lookup(params)).showtimes).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(8);
});

it('진행 중인 조회가 64개이면 추가 조회는 공유하지 않는다', async () => {
  const lookup = createScheduleLookup();
  fetcher.mockImplementation(async () => Response.json({}));
  const batch = Array.from({ length: 64 }, (_, i) => lookup({ theaterId: String(i) }));
  const first = lookup(params);
  const second = lookup(params);
  expect(first).not.toBe(second);
  await Promise.all([...batch, first, second]);
  expect(fetcher).toHaveBeenCalledTimes(66);
});

it('회차 조회 중 연결이 끊기면 원본 오류 내용 없이 중단한다', async () => {
  fetcher.mockResolvedValueOnce(ticketing(52)).mockRejectedValue(new TypeError('fetch failed'));
  await expect(createScheduleLookup()(params)).rejects.toMatchObject({
    code: 'LOTTECINEMA_UNAVAILABLE',
    status: 503,
    retryable: true,
  });
  expect(fetcher).toHaveBeenCalledTimes(7);
});
