import type { CgvTransportOptions } from './relayTransport.js';
/**
 * CGV API 클라이언트
 */

import { formatTime, toSeatCount, toYyyymmdd } from '../../utils/format.js';
import { CGV_API } from './api.js';
import { requestCgv } from './transport.js';
import type {
  CgvMovie,
  CgvMovieListResponse,
  CgvTheater,
  CgvTheaterListResponse,
  CgvTimetable,
  CgvTimetableResponse,
} from './types.js';

interface CommonFetchParams extends CgvTransportOptions {
  playDate?: string;
  theaterCode?: string;
  movieCode?: string;
  regionCode?: string;
  timeout?: number;
  zyteApiKey?: string;
}

const DEFAULT_THEATER_CODE = '0056';
const MAX_FALLBACK_THEATERS = 5;

function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

async function resolveTheaterCode(
  playDate: string,
  theaterCode: string | undefined,
  params: CommonFetchParams,
) {
  if (theaterCode) {
    return theaterCode;
  }

  const theaters = await fetchCgvTheaters({
    ...params,
    playDate,
  });

  return theaters[0]?.theaterCode || DEFAULT_THEATER_CODE;
}

async function fetchMoviesByTheaterCode(
  playDate: string,
  theaterCode: string,
  params: CommonFetchParams,
): Promise<CgvMovie[]> {
  const searchParams = new URLSearchParams({
    coCd: CGV_API.COMPANY_CODE,
    siteNo: theaterCode,
    scnYmd: playDate,
  });

  const response = await requestCgv<CgvMovieListResponse>(
    CGV_API.MOVIE_LIST_PATH,
    searchParams,
    params.timeout,
    params.zyteApiKey,
    params,
  );

  return asArray(response.data)
    .filter((item) => item.movNo && item.movNm)
    .map((item) => ({
      movieCode: item.movNo as string,
      movieName: item.movNm as string,
      rating: item.cratgClsNm || undefined,
    }));
}

async function fetchTimetableByMovieCode(
  playDate: string,
  theaterCode: string,
  movieCode: string,
  params: CommonFetchParams,
): Promise<CgvTimetable[]> {
  const searchParams = new URLSearchParams({
    coCd: CGV_API.COMPANY_CODE,
    siteNo: theaterCode,
    scnYmd: playDate,
    movNo: movieCode,
    rtctlScopCd: CGV_API.TIMETABLE_SCOPE_CODE,
  });

  const response = await requestCgv<CgvTimetableResponse>(
    CGV_API.TIMETABLE_PATH,
    searchParams,
    params.timeout,
    params.zyteApiKey,
    params,
  );

  return asArray(response.data)
    .filter((item) =>
      item.siteNo === theaterCode && item.scnYmd === playDate && item.movNo === movieCode,
    )
    .map((item) => ({
      scheduleId: `${item.scnYmd}${item.siteNo}${item.scnSseq || ''}`,
      movieCode: item.movNo as string,
      movieName: item.movNm || '',
      theaterCode: item.siteNo as string,
      theaterName: item.siteNm || '',
      playDate: item.scnYmd as string,
      startTime: formatTime(item.scnsrtTm),
      endTime: formatTime(item.scnendTm),
      totalSeats: toSeatCount(item.stcnt),
      remainingSeats: toSeatCount(item.frSeatCnt ?? item.frtmpSeatCnt),
    }));
}

async function fetchSiteSchedule(
  playDate: string,
  theaterCode: string,
  params: CommonFetchParams,
) {
  const searchParams = new URLSearchParams({
    coCd: CGV_API.COMPANY_CODE,
    siteNo: theaterCode,
    scnYmd: playDate,
    rtctlScopCd: CGV_API.TIMETABLE_SITE_SCOPE_CODE,
  });

  const response = await requestCgv<CgvTimetableResponse>(
    CGV_API.TIMETABLE_BY_SITE_PATH,
    searchParams,
    params.timeout,
    params.zyteApiKey,
    params,
  );

  return asArray(response.data).filter(
    (row) => row.siteNo === theaterCode && row.scnYmd === playDate,
  );
}

async function fetchTimetableBySite(
  playDate: string,
  theaterCode: string,
  params: CommonFetchParams,
): Promise<CgvTimetable[]> {
  const schedule = await fetchSiteSchedule(playDate, theaterCode, params);
  return schedule.map((item) => ({
    scheduleId: `${item.scnYmd}${item.siteNo}${item.scnSseq || ''}`,
    movieCode: (item.movNo || '') as string,
    movieName: item.movNm || item.prodNm || '',
    theaterCode: item.siteNo as string,
    theaterName: item.siteNm || '',
    playDate: item.scnYmd as string,
    startTime: formatTime(item.scnsrtTm),
    endTime: formatTime(item.scnendTm),
    totalSeats: toSeatCount(item.stcnt),
    remainingSeats: toSeatCount(item.frSeatCnt ?? item.frtmpSeatCnt),
  }));
}

export async function fetchCgvTheaters(params: CommonFetchParams): Promise<CgvTheater[]> {
  const searchParams = new URLSearchParams({
    coCd: CGV_API.COMPANY_CODE,
  });

  const response = await requestCgv<CgvTheaterListResponse>(
    CGV_API.THEATER_LIST_PATH,
    searchParams,
    params.timeout,
    params.zyteApiKey,
    params,
  );

  const list = asArray(response.data).flatMap((region) =>
    asArray(region.siteList).map((site) => ({
      theaterCode: site.siteNo || '',
      theaterName: site.siteNm || '',
      regionCode: region.regnGrpCd || undefined,
      regionName: region.regnGrpNm || '',
    })),
  );

  return list
    .filter((item) => item.theaterCode && item.theaterName)
    .filter((item) => (params.regionCode ? item.regionCode === params.regionCode : true))
    .map(({ theaterCode, theaterName, regionCode }) => ({ theaterCode, theaterName, regionCode }));
}

export async function fetchCgvMovies(params: CommonFetchParams): Promise<CgvMovie[]> {
  const playDate = params.playDate || toYyyymmdd();
  const theaterCode = await resolveTheaterCode(playDate, params.theaterCode, params);

  // 별도 영화 목록과 지점별 상영작이 다를 수 있어 시간표에서 영화를 추립니다.
  const schedule = await fetchSiteSchedule(playDate, theaterCode, params);
  const movies = new Map<string, CgvMovie>();
  for (const row of schedule) {
    const movieName = (row.movNm || row.prodNm || '').trim();
    if (!row.movNo || !movieName || movies.has(row.movNo)) continue;
    movies.set(row.movNo, {
      movieCode: row.movNo,
      movieName,
      rating: row.cratgClsNm || undefined,
    });
  }
  return [...movies.values()];
}

function pickFallbackTheaterCodes(theaters: CgvTheater[]): string[] {
  const uniqueCodes = theaters
    .map((theater) => theater.theaterCode)
    .filter((code, index, array) => code && array.indexOf(code) === index);

  return [
    DEFAULT_THEATER_CODE,
    ...uniqueCodes.filter((code) => code !== DEFAULT_THEATER_CODE),
  ].slice(0, MAX_FALLBACK_THEATERS);
}

export async function fetchCgvTimetable(params: CommonFetchParams): Promise<CgvTimetable[]> {
  const playDate = params.playDate || toYyyymmdd();
  const theaterCode = await resolveTheaterCode(playDate, params.theaterCode, params);
  const timetableBySite = await fetchTimetableBySite(playDate, theaterCode, params);

  if (timetableBySite.length > 0) {
    if (params.movieCode) {
      const filteredByMovie = timetableBySite.filter((item) => item.movieCode === params.movieCode);
      if (filteredByMovie.length > 0) {
        return filteredByMovie;
      }
      const timetableByMovieCode = await fetchTimetableByMovieCode(
        playDate,
        theaterCode,
        params.movieCode,
        params,
      );
      return timetableByMovieCode.filter((item) => item.movieCode === params.movieCode);
    }
    return timetableBySite;
  }

  if (params.movieCode) {
    return fetchTimetableByMovieCode(playDate, theaterCode, params.movieCode, params);
  }

  const theaterCodes = params.theaterCode
    ? [params.theaterCode]
    : pickFallbackTheaterCodes(
        await fetchCgvTheaters({
          ...params,
          playDate,
        }),
      );

  for (const theaterCode of theaterCodes) {
    const movies = await fetchMoviesByTheaterCode(playDate, theaterCode, params);
    const timetableByTheater: CgvTimetable[] = [];

    for (const movie of movies) {
      const timetable = await fetchTimetableByMovieCode(
        playDate,
        theaterCode,
        movie.movieCode,
        params,
      );
      if (timetable.length > 0) {
        timetableByTheater.push(...timetable);
      }
    }

    if (timetableByTheater.length > 0) {
      return timetableByTheater;
    }
  }

  return [];
}

export { toYyyymmdd };
