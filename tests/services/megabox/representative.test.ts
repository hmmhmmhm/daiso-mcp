/** 지점의 실제 상영 회차와 대표 영화 번호를 대조합니다. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import app from '../../../src/index.js';
import { fetchMegaboxBookingList } from '../../../src/services/megabox/client.js';
import { createGetRemainingSeatsTool } from '../../../src/services/megabox/tools/getRemainingSeats.js';

const request = { theaterId: '1372', playDate: '20261229' };
const row = {
  playSchdlNo: 's1',
  brchNo: '1372',
  playDe: '20261229',
  movieNo: '26074004',
  rpstMovieNo: '26074000',
  movieNm: '상영작',
  restSeatCnt: 5,
  totSeatCnt: 100,
  playStartTime: '1330',
};
const body = {
  movieList: [
    { movieNo: '26074000', movieNm: '상영작', movieStatCdNm: '상영중' },
    { movieNo: '999', movieNm: '다른 지점 영화' },
  ],
  movieFormList: [
    { ...row, playSchdlNo: 's2', movieNo: '26074002', playStartTime: '1430' },
    row,
    { ...row, playSchdlNo: 's3', brchNo: '1000' },
    { ...row, playSchdlNo: 's4', playDe: '20261230' },
    { ...row, playSchdlNo: 's5', movieNo: '26074099', rpstMovieNo: undefined },
    { ...row, playSchdlNo: 's6', movieNo: 'any', rpstMovieNo: undefined, movieNm: '' },
  ],
};
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(body)),
  );
});
afterEach(() => vi.unstubAllGlobals());

it('지점에서 상영하는 영화만 반환하고 대표 번호와 회차별 번호를 구분한다', async () => {
  const result = await fetchMegaboxBookingList(request);
  expect(result.movies).toEqual([
    { movieId: '26074000', movieName: '상영작', movieStatus: '상영중' },
    { movieId: '26074099', movieName: '상영작' },
  ]);
  expect(result.showtimes.map((v) => v.scheduleId)).toEqual(['s2', 's1', 's5', 's6']);
  expect(result.showtimes[0]).toMatchObject({
    movieId: '26074002',
    representativeMovieId: result.movies[0].movieId,
  });
  expect(result.showtimes[2]).not.toHaveProperty('representativeMovieId');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each([
  ['26074000', ['s1', 's2']],
  ['26074004', ['s1']],
  ['26074099', ['s5']],
  ['26074001', []],
])('영화 %s의 잔여 좌석을 CLI 경로와 MCP에서 같은 순서로 반환한다', async (movieId, ids) => {
  const params = { ...request, movieId };
  const response = await app.request('/api/megabox/seats?' + new URLSearchParams(params));
  expect(response.status).toBe(200);
  const result = await createGetRemainingSeatsTool().handler(params);
  const rest = (await response.json()).data;
  const mcp = JSON.parse(result.content[0].text);
  expect(rest.seats).toEqual(mcp.seats);
  expect(rest.seats.map((v: { scheduleId: string }) => v.scheduleId)).toEqual(ids);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('선택한 지점의 회차가 없으면 전체 영화 목록으로 대체하지 않는다', async () => {
  const result = await fetchMegaboxBookingList({ ...request, theaterId: '0001' });
  expect(result.showtimes).toEqual([]);
  expect(result.movies).toEqual([]);
  const all = await fetchMegaboxBookingList({ playDate: request.playDate });
  expect(all.movies.map((movie) => movie.movieId)).toEqual(['26074000', '999']);
});
