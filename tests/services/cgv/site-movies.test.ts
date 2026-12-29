/** 지점별 영화 목록의 코드를 같은 날짜 시간표에 그대로 쓸 수 있어야 합니다. */
import { afterEach, expect, it, vi } from 'vitest';
import { fetchCgvMovies, fetchCgvTimetable } from '../../../src/services/cgv/client.js';

afterEach(() => vi.unstubAllGlobals());

const request = { playDate: '20261229', theaterCode: '0056' };
const item = { siteNo: '0056', scnYmd: '20261229', movNo: '100', movNm: '영화' };

it('지점 시간표에서 한 번에 상영작을 추리고 같은 코드의 회차만 묶는다', async () => {
  const data = [
    { ...item, scnSseq: '1', cratgClsNm: '전체' },
    { ...item, scnSseq: '2' },
    { ...item, movNo: '101' },
    { ...item, movNo: '102', movNm: '', prodNm: '특별 상영' },
    { ...item, movNo: '103', movNm: '  ' },
    { ...item, movNo: '104', movNm: undefined },
    { ...item, movNo: '' },
  ];
  const fetcher = vi.fn(async () => Response.json({ statusCode: 0, data }));
  vi.stubGlobal('fetch', fetcher);
  const movies = await fetchCgvMovies(request);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(movies).toEqual([
    { movieCode: '100', movieName: '영화', rating: '전체' },
    { movieCode: '101', movieName: '영화' },
    { movieCode: '102', movieName: '특별 상영' },
  ]);
  const shows = await fetchCgvTimetable({ ...request, movieCode: movies[0].movieCode });
  expect(shows.map((row) => row.scheduleId)).toEqual(['2026122900561', '2026122900562']);
  expect(fetcher).toHaveBeenCalledTimes(2);
  for (const args of vi.mocked(fetch).mock.calls) {
    expect(String(args[0])).toContain('https://cgv.co.kr/api/v1/booking/searchMovScnInfo?');
    expect(String(args[0])).toContain('siteNo=0056');
    expect(String(args[0])).toContain('scnYmd=20261229');
  }
});

it('다른 지점이나 날짜, 출처가 빠진 영화는 목록에 넣지 않는다', async () => {
  const data = [
    { ...item, siteNo: '0057' },
    { ...item, scnYmd: '20261230' },
    { ...item, siteNo: undefined },
    { ...item, scnYmd: undefined },
    { movNo: '150', movNm: '다른 기획전' },
  ];
  const fetcher = vi.fn(async () => Response.json({ statusCode: 0, data }));
  vi.stubGlobal('fetch', fetcher);
  expect(await fetchCgvMovies(request)).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await fetchCgvTimetable({ ...request, movieCode: item.movNo })).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
