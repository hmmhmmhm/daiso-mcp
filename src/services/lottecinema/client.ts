import { ServiceError } from '../../core/errors.js';
/**
 * 롯데시네마 API 클라이언트
 */

import {
  checkCinemaAccess,
  mapCinemaRequests,
  readCinemaJson,
} from '../../utils/cinemaRequests.js';
import { formatTime, toNumber, toSeatCount, toYyyymmdd } from '../../utils/format.js';
import { createTimeoutController } from '../../utils/http.js';
import { LOTTECINEMA_API } from './api.js';
import type {
  LotteCinemaMovie,
  LotteCinemaPlaySequenceResponse,
  LotteCinemaShowtime,
  LotteCinemaTheater,
  LotteCinemaTicketingPageResponse,
} from './types.js';

interface CommonFetchParams {
  playDate?: string;
  theaterId?: string;
  movieId?: string;
  timeout?: number;
}

const DEFAULT_OS_VERSION =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

function normalizeDateForRequest(playDate: string): string {
  if (/^\d{8}$/.test(playDate)) {
    return `${playDate.slice(0, 4)}-${playDate.slice(4, 6)}-${playDate.slice(6, 8)}`;
  }

  return playDate;
}

function normalizeDateForOutput(playDate: string): string {
  return playDate.replace(/-/g, '');
}

function toNullableNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildRequestPayload(
  methodName: string,
  fields: Record<string, unknown>,
): Record<string, unknown> {
  return {
    MethodName: methodName,
    channelType: 'HO',
    osType: 'W',
    osVersion: DEFAULT_OS_VERSION,
    ...fields,
  };
}

async function requestLotteCinema<T>(
  methodName: string,
  fields: Record<string, unknown>,
  timeout = 15000,
): Promise<T> {
  const { controller, timeoutId } = createTimeoutController(timeout);

  try {
    const body = new FormData();
    body.append('paramList', JSON.stringify(buildRequestPayload(methodName, fields)));

    const response = await fetch(`${LOTTECINEMA_API.BASE_URL}${LOTTECINEMA_API.TICKETING_PATH}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json, text/javascript, */*; q=0.01',
      },
      body,
      signal: controller.signal,
    });

    if (!response.ok) {
      checkCinemaAccess('LOTTECINEMA', response.status);
      throw new Error(`롯데시네마 API 호출 실패: ${response.status}`);
    }

    const parsed = await readCinemaJson<T & { IsOK?: boolean }>('LOTTECINEMA', response);
    if (parsed.IsOK === false) {
      throw new ServiceError(
        'LOTTECINEMA_REQUEST_FAILED',
        '롯데시네마에서 조회 요청을 처리하지 못했습니다.',
        502,
        false,
        response.status,
      );
    }

    return parsed;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ServiceError('LOTTECINEMA_TIMEOUT', '롯데시네마 API 호출 시간 초과', 504, true);
    }

    if (error instanceof TypeError) checkCinemaAccess('LOTTECINEMA');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

function buildCompositeCinemaId(theater: LotteCinemaTheater): string {
  return `${theater.regionCode}|${theater.regionDetailCode}|${theater.theaterId}`;
}

function buildScheduleId(
  playDate: string,
  theaterId: string,
  screenId: string,
  playSequence: string,
): string {
  return `${playDate}-${theaterId}-${screenId}-${playSequence}`;
}

export async function fetchLotteCinemaTicketingPage(
  timeout = 15000,
): Promise<{ theaters: LotteCinemaTheater[]; movies: LotteCinemaMovie[] }> {
  const response = await requestLotteCinema<LotteCinemaTicketingPageResponse>(
    LOTTECINEMA_API.METHODS.GET_TICKETING_PAGE,
    {
      memberOnNo: '0',
    },
    timeout,
  );

  const theaters = Array.from(
    new Map(
      (response.Cinemas?.Cinemas?.Items || [])
        .filter(
          (item) =>
            item.CinemaID && item.CinemaNameKR && item.DivisionCode && item.DetailDivisionCode,
        )
        .map((item) => ({
          theaterId: String(item.CinemaID),
          theaterName: item.CinemaNameKR as string,
          regionCode: String(item.DivisionCode),
          regionDetailCode: String(item.DetailDivisionCode),
          latitude: toNullableNumber(item.Latitude),
          longitude: toNullableNumber(item.Longitude),
          address: item.CinemaAddrSummary || '',
        }))
        .map((theater) => [theater.theaterId, theater] as const),
    ).values(),
  );

  const candidates = (response.Movies?.Movies?.Items || [])
    .filter((item) => item.RepresentationMovieCode && item.MovieNameKR)
    .map((item) => ({
      movieId: String(item.RepresentationMovieCode),
      movieName: item.MovieNameKR as string,
      rating: item.ViewGradeNameKR || undefined,
      durationMinutes:
        item.PlayTime === null || item.PlayTime === undefined ? undefined : toNumber(item.PlayTime),
      releaseDate: item.ReleaseDate || undefined,
    }));

  const movies = Array.from(new Map(candidates.map((movie) => [movie.movieId, movie])).values());
  return { theaters, movies };
}

async function fetchPlaySequenceByPair(
  playDate: string,
  theater: LotteCinemaTheater,
  movie: LotteCinemaMovie,
  timeout = 15000,
): Promise<LotteCinemaShowtime[]> {
  const response = await requestLotteCinema<LotteCinemaPlaySequenceResponse>(
    LOTTECINEMA_API.METHODS.GET_PLAY_SEQUENCE,
    {
      playDate: normalizeDateForRequest(playDate),
      cinemaID: buildCompositeCinemaId(theater),
      representationMovieCode: movie.movieId,
    },
    timeout,
  );

  return (response.PlaySeqs?.Items || [])
    .filter(
      (item) => item.CinemaID && item.RepresentationMovieCode && item.ScreenID && item.PlaySequence,
    )
    .map((item) => {
      const totalSeats = toSeatCount(item.TotalSeatCount);
      // 공식 BookingSeatCount는 예매된 수가 아니라 예매 가능(잔여) 좌석 수다.
      const remainingSeats = toSeatCount(item.BookingSeatCount);
      const bookedSeats =
        totalSeats === null || remainingSeats === null
          ? null
          : Math.max(totalSeats - remainingSeats, 0);
      const normalizedPlayDate = normalizeDateForOutput(item.PlayDt || playDate);
      const theaterId = String(item.CinemaID);
      const screenId = String(item.ScreenID);
      const playSequence = String(item.PlaySequence);

      return {
        scheduleId: buildScheduleId(normalizedPlayDate, theaterId, screenId, playSequence),
        theaterId,
        theaterName: item.CinemaNameKR || theater.theaterName,
        movieId: String(item.RepresentationMovieCode),
        movieName: item.MovieNameKR || movie.movieName,
        screenId,
        screenName: item.ScreenNameKR || '',
        playDate: normalizedPlayDate,
        startTime: formatTime(item.StartTime),
        endTime: formatTime(item.EndTime),
        totalSeats,
        bookedSeats,
        remainingSeats,
      };
    });
}

export async function fetchLotteCinemaNowShowing(params: CommonFetchParams): Promise<{
  theaters: LotteCinemaTheater[];
  movies: LotteCinemaMovie[];
  showtimes: LotteCinemaShowtime[];
}> {
  const playDate = params.playDate || toYyyymmdd();
  const timeout = params.timeout || 15000;
  const ticketingPage = await fetchLotteCinemaTicketingPage(timeout);

  if (!params.theaterId && !params.movieId) {
    return {
      theaters: ticketingPage.theaters,
      movies: ticketingPage.movies,
      showtimes: [],
    };
  }

  const theaters = params.theaterId
    ? ticketingPage.theaters.filter((theater) => theater.theaterId === params.theaterId)
    : ticketingPage.theaters;
  const movies = params.movieId
    ? ticketingPage.movies.filter((movie) => movie.movieId === params.movieId)
    : ticketingPage.movies;

  if (theaters.length === 0 || movies.length === 0) {
    return { theaters, movies, showtimes: [] };
  }

  const targets = theaters.flatMap((theater) => movies.map((movie) => ({ theater, movie })));
  const results = await mapCinemaRequests(
    targets,
    timeout,
    new ServiceError('LOTTECINEMA_TIMEOUT', '롯데시네마 API 호출 시간 초과', 504, true),
    ({ theater, movie }, remaining) => fetchPlaySequenceByPair(playDate, theater, movie, remaining),
  );

  const uniqueShowtimes = Array.from(
    new Map(results.flat().map((item) => [item.scheduleId, item])).values(),
  );
  const theaterIds = new Set(uniqueShowtimes.map((item) => item.theaterId));
  const movieIds = new Set(uniqueShowtimes.map((item) => item.movieId));

  return {
    theaters: ticketingPage.theaters.filter((theater) =>
      params.theaterId ? theater.theaterId === params.theaterId : theaterIds.has(theater.theaterId),
    ),
    movies: ticketingPage.movies.filter((movie) =>
      params.movieId ? movie.movieId === params.movieId : movieIds.has(movie.movieId),
    ),
    showtimes: uniqueShowtimes,
  };
}

/**
 * 같은 서버의 영화 목록과 좌석 도구가 진행 중인 조회만 공유합니다.
 * 응답 완료 후에는 좌석 수와 오류 모두 보관하지 않습니다.
 */
export function createScheduleLookup(): typeof fetchLotteCinemaNowShowing {
  const pending = new Map<string, ReturnType<typeof fetchLotteCinemaNowShowing>>();
  return (params) => {
    const { playDate = toYyyymmdd(), theaterId, movieId, timeout = 15000 } = params;
    const key = JSON.stringify([playDate, theaterId, movieId, timeout]);
    const existing = pending.get(key);
    if (existing) return existing;
    const request = fetchLotteCinemaNowShowing({ playDate, theaterId, movieId, timeout });
    if (pending.size >= 64) return request;
    const shared = request.finally(() => pending.delete(key));
    pending.set(key, shared);
    return shared;
  };
}

export { toYyyymmdd };
