/**
 * 메가박스 API 클라이언트
 */

import { ServiceError } from '../../core/errors.js';
import { checkCinemaAccess, readCinemaJson } from '../../utils/cinemaRequests.js';
import { MEGABOX_API } from './api.js';
import type {
  MegaboxBookingListResponse,
  MegaboxMovie,
  MegaboxShowtime,
  MegaboxTheater,
  MegaboxTheaterInfo,
} from './types.js';
import { formatTime, toSeatCount, toYyyymmdd } from '../../utils/format.js';
import { createTimeoutController } from '../../utils/http.js';

interface FetchBookingListParams {
  playDate: string;
  movieId?: string;
  theaterId?: string;
  areaCode?: string;
  timeout?: number;
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    quot: '"',
    apos: "'",
    lt: '<',
    gt: '>',
    nbsp: ' ',
  };
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (entity: string, code: string) => {
    if (!code.startsWith('#')) {
      const name = code.toLowerCase();
      return Object.hasOwn(named, name) ? named[name] : entity;
    }
    const hex = code[1].toLowerCase() === 'x';
    const point = parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
    return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  });
}

/** 회차의 대표 번호만 사용합니다. 이름이나 번호 앞부분으로 다른 영화를 합치지 않습니다. */
function playingMovies(catalog: MegaboxMovie[], showtimes: MegaboxShowtime[]): MegaboxMovie[] {
  const byId = new Map(catalog.map((movie) => [movie.movieId, movie]));
  const playing = new Map<string, MegaboxMovie>();
  for (const show of showtimes) {
    const movieId = show.representativeMovieId || show.movieId;
    if (playing.has(movieId)) continue;
    const movie = byId.get(movieId);
    if (movie) playing.set(movieId, movie);
    else if (show.movieName) playing.set(movieId, { movieId, movieName: show.movieName });
  }
  return [...playing.values()];
}

export async function fetchMegaboxBookingList(
  params: FetchBookingListParams,
): Promise<{ theaters: MegaboxTheater[]; movies: MegaboxMovie[]; showtimes: MegaboxShowtime[] }> {
  const { timeout = 15000 } = params;
  const form = new URLSearchParams({
    playDe: params.playDate,
    sellChnlCd: 'ONLINE',
    brchNoListCnt: '1',
    areaCd1: params.areaCode || '11',
    spclbYn1: 'N',
    theabKindCd1: '',
  });

  if (params.movieId) {
    form.set('arrMovieNo', params.movieId);
  }

  if (params.theaterId) {
    form.set('brchNo1', params.theaterId);
  }

  const { controller, timeoutId } = createTimeoutController(timeout);

  try {
    const response = await fetch(`${MEGABOX_API.BASE_URL}${MEGABOX_API.SELECT_BOOKING_LIST_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      checkCinemaAccess('MEGABOX', response.status);
      throw new Error(`메가박스 상영 목록 조회 실패: ${response.status}`);
    }

    const body = await readCinemaJson<MegaboxBookingListResponse>('MEGABOX', response);

    const theaters = (body.areaBrchList || [])
      .filter((item) => item.brchNo && item.brchNm)
      .map((item) => ({
        theaterId: item.brchNo as string,
        theaterName: decodeHtmlEntities(item.brchNm as string),
      }));

    const movies = (body.movieList || [])
      .filter((item) => item.movieNo && item.movieNm)
      .map((item) => ({
        movieId: item.movieNo as string,
        movieName: decodeHtmlEntities(item.movieNm as string),
        movieStatus: item.movieStatCdNm || undefined,
      }));

    const showtimes = (body.movieFormList || [])
      .filter((item) => item.playSchdlNo && item.movieNo && item.brchNo)
      .filter((item) => !item.playDe || item.playDe === params.playDate)
      .filter((item) => !params.theaterId || item.brchNo === params.theaterId)
      .filter((item) =>
        !params.movieId || item.movieNo === params.movieId || item.rpstMovieNo === params.movieId,
      )
      .map((item) => ({
        scheduleId: item.playSchdlNo as string,
        movieId: item.movieNo as string,
        ...(item.rpstMovieNo ? { representativeMovieId: item.rpstMovieNo } : {}),
        movieName: decodeHtmlEntities(item.movieNm || ''),
        theaterId: item.brchNo as string,
        theaterName: decodeHtmlEntities(item.brchNm || ''),
        playDate: item.playDe || params.playDate,
        startTime: formatTime(item.playStartTime),
        endTime: formatTime(item.playEndTime),
        totalSeats: toSeatCount(item.totSeatCnt),
        remainingSeats: toSeatCount(item.restSeatCnt),
      }));

    return {
      theaters,
      movies: params.theaterId ? playingMovies(movies, showtimes) : movies,
      showtimes,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ServiceError(
        'MEGABOX_BOOKING_TIMEOUT',
        '메가박스 상영 목록 조회 시간 초과',
        504,
        true,
      );
    }
    if (error instanceof TypeError) checkCinemaAccess('MEGABOX');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

function parseCoordinates(html: string): { latitude: number | null; longitude: number | null } {
  const latMatch = html.match(/(?:lat=|mapLat\s*[:=]\s*["']?)(-?\d+\.\d+)/i);
  const lngMatch = html.match(/(?:lng=|mapLng\s*[:=]\s*["']?)(-?\d+\.\d+)/i);

  return {
    latitude: latMatch ? parseFloat(latMatch[1]) : null,
    longitude: lngMatch ? parseFloat(lngMatch[1]) : null,
  };
}

function parseAddress(html: string): string {
  // 공식 지점 페이지는 도로명주소를 라벨 span 뒤의 li 본문에 제공합니다.
  const currentRoadAddress = html.match(
    /<li>\s*<span\b[^>]*>도로명주소\s*:\s*<\/span>([^<]*)<\/li>/i,
  );
  if (currentRoadAddress) {
    return decodeHtmlEntities(currentRoadAddress[1]).trim();
  }

  const roadAddressMatch = html.match(/도로명주소<\/dt>\s*<dd>([^<]+)<\/dd>/i);
  if (roadAddressMatch) {
    return decodeHtmlEntities(roadAddressMatch[1]).trim();
  }

  const addressMatch = html.match(/주소<\/dt>\s*<dd>([^<]+)<\/dd>/i);
  if (addressMatch) {
    return decodeHtmlEntities(addressMatch[1]).trim();
  }

  return '';
}

export async function fetchMegaboxTheaterInfo(
  theaterId: string,
  timeout = 15000,
): Promise<MegaboxTheaterInfo> {
  const form = new URLSearchParams({
    brchNo: theaterId,
  });

  const { controller, timeoutId } = createTimeoutController(timeout);

  try {
    const response = await fetch(`${MEGABOX_API.BASE_URL}${MEGABOX_API.THEATER_INFO_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'text/html, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      checkCinemaAccess('MEGABOX', response.status);
      throw new ServiceError(
        'MEGABOX_THEATER_INFO_FAILED',
        `메가박스 지점 정보 조회 실패: ${response.status}`,
        502,
        response.status >= 500,
        response.status,
      );
    }

    const html = await response.text();
    const coordinates = parseCoordinates(html);
    const address = parseAddress(html);

    return {
      theaterId,
      address,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ServiceError(
        'MEGABOX_THEATER_TIMEOUT',
        '메가박스 지점 정보 조회 시간 초과',
        504,
        true,
      );
    }
    if (error instanceof TypeError) checkCinemaAccess('MEGABOX');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export { toYyyymmdd };
