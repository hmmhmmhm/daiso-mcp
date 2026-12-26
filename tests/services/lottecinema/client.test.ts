/**
 * 롯데시네마 클라이언트 테스트
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchLotteCinemaNowShowing,
  fetchLotteCinemaTicketingPage,
  toYyyymmdd,
} from '../../../src/services/lottecinema/client.js';

const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function createTicketingResponse() {
  return new Response(
    JSON.stringify({
      IsOK: true,
      ResultMessage: 'SUCCESS',
      Cinemas: {
        Cinemas: {
          Items: [
            {
              CinemaID: '1016',
              CinemaNameKR: '월드타워',
              DivisionCode: '1',
              DetailDivisionCode: '0001',
              Latitude: '37.5132941',
              Longitude: '127.104215',
              CinemaAddrSummary: '서울 송파구 올림픽로 300',
            },
            {
              CinemaID: '1001',
              CinemaNameKR: '건대입구',
              DivisionCode: '1',
              DetailDivisionCode: '0001',
              Latitude: '37.5405',
              Longitude: '127.0693',
              CinemaAddrSummary: '서울 광진구 아차산로 262',
            },
          ],
        },
      },
      Movies: {
        Movies: {
          Items: [
            {
              RepresentationMovieCode: '23816',
              MovieNameKR: '왕과 사는 남자',
              ViewGradeNameKR: '12세이상관람가',
              PlayTime: '127',
              ReleaseDate: '2026-03-10',
            },
            {
              RepresentationMovieCode: '24024',
              MovieNameKR: '굿 윌 헌팅',
              ViewGradeNameKR: '15세이상관람가',
              PlayTime: '126',
              ReleaseDate: '2026-03-01',
            },
          ],
        },
      },
    }),
  );
}

describe('fetchLotteCinemaTicketingPage', () => {
  it('극장/영화 목록을 정규화한다', async () => {
    mockFetch.mockResolvedValue(createTicketingResponse());

    const result = await fetchLotteCinemaTicketingPage();

    expect(result.theaters[0].theaterId).toBe('1016');
    expect(result.theaters[0].latitude).toBe(37.5132941);
    expect(result.movies[0].movieId).toBe('23816');
    expect(result.movies[0].durationMinutes).toBe(127);
  });

  it('같은 theaterId가 여러 지역 상세 코드로 내려와도 한 번만 반환한다', async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          IsOK: true,
          ResultMessage: 'SUCCESS',
          Cinemas: {
            Cinemas: {
              Items: [
                {
                  CinemaID: '1016',
                  CinemaNameKR: '월드타워',
                  DivisionCode: '1',
                  DetailDivisionCode: '0001',
                  Latitude: '37.5132941',
                  Longitude: '127.104215',
                  CinemaAddrSummary: '서울 송파구 올림픽로 300',
                },
                {
                  CinemaID: '1016',
                  CinemaNameKR: '월드타워',
                  DivisionCode: '2',
                  DetailDivisionCode: '0002',
                  Latitude: '37.5132941',
                  Longitude: '127.104215',
                  CinemaAddrSummary: '서울 송파구 올림픽로 300',
                },
              ],
            },
          },
          Movies: { Movies: { Items: [] } },
        }),
      ),
    );

    const result = await fetchLotteCinemaTicketingPage();

    expect(result.theaters).toHaveLength(1);
    expect(result.theaters[0].theaterId).toBe('1016');
  });

  it('HTTP 에러를 처리한다', async () => {
    mockFetch.mockResolvedValue(new Response('fail', { status: 500 }));

    await expect(fetchLotteCinemaTicketingPage()).rejects.toThrow('롯데시네마 API 호출 실패: 500');
  });

  it('AbortError를 시간 초과 에러로 변환한다', async () => {
    mockFetch.mockRejectedValue(new DOMException('aborted', 'AbortError'));

    await expect(fetchLotteCinemaTicketingPage()).rejects.toThrow('롯데시네마 API 호출 시간 초과');
  });

  it('비어 있는 좌표와 누락된 상영시간은 null/undefined로 처리한다', async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          IsOK: true,
          ResultMessage: 'SUCCESS',
          Cinemas: {
            Cinemas: {
              Items: [
                {
                  CinemaID: '1016',
                  CinemaNameKR: '월드타워',
                  DivisionCode: '1',
                  DetailDivisionCode: '0001',
                  Latitude: '',
                  Longitude: null,
                  CinemaAddrSummary: '서울 송파구 올림픽로 300',
                },
              ],
            },
          },
          Movies: {
            Movies: {
              Items: [
                {
                  RepresentationMovieCode: '23816',
                  MovieNameKR: '왕과 사는 남자',
                  ViewGradeNameKR: null,
                },
              ],
            },
          },
        }),
      ),
    );

    const result = await fetchLotteCinemaTicketingPage();

    expect(result.theaters[0].latitude).toBeNull();
    expect(result.theaters[0].longitude).toBeNull();
    expect(result.movies[0].durationMinutes).toBeUndefined();
    expect(result.movies[0].rating).toBeUndefined();
  });

  it('IsOK=false 응답을 실패로 처리한다', async () => {
    mockFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          IsOK: false,
          ResultMessage: '표시하면 안 되는 원본 정보',
        }),
      ),
    );

    await expect(fetchLotteCinemaTicketingPage()).rejects.toMatchObject({
      code: 'LOTTECINEMA_REQUEST_FAILED',
      message: '롯데시네마에서 조회 요청을 처리하지 못했습니다.',
      retryable: false,
    });
  });
});

describe('fetchLotteCinemaNowShowing', () => {
  it('필터가 없으면 기본 극장/영화 목록과 빈 회차를 반환한다', async () => {
    mockFetch.mockResolvedValue(createTicketingResponse());

    const result = await fetchLotteCinemaNowShowing({ playDate: '20260310' });

    expect(result.theaters).toHaveLength(2);
    expect(result.movies).toHaveLength(2);
    expect(result.showtimes).toHaveLength(0);
  });

  it('극장/영화 조합별 회차를 정규화한다', async () => {
    mockFetch
      .mockResolvedValueOnce(createTicketingResponse())
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            IsOK: true,
            ResultMessage: 'SUCCESS',
            PlaySeqs: {
              Items: [
                {
                  CinemaID: '1016',
                  CinemaNameKR: '월드타워',
                  RepresentationMovieCode: '23816',
                  MovieNameKR: '왕과 사는 남자',
                  ScreenID: '1201',
                  ScreenNameKR: '1관 샤롯데',
                  PlaySequence: '1',
                  PlayDt: '2026-03-10',
                  StartTime: '1040',
                  EndTime: '1247',
                  TotalSeatCount: '32',
                  BookingSeatCount: '28',
                },
              ],
            },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ IsOK: true, ResultMessage: 'SUCCESS', PlaySeqs: { Items: [] } }),
        ),
      );

    const result = await fetchLotteCinemaNowShowing({ playDate: '20260310', theaterId: '1016' });

    expect(result.theaters).toHaveLength(1);
    expect(result.movies).toHaveLength(1);
    expect(result.showtimes[0].scheduleId).toBe('20260310-1016-1201-1');
    // BookingSeatCount는 예매 가능(잔여) 좌석 수다.
    expect(result.showtimes[0].remainingSeats).toBe(28);
    expect(result.showtimes[0].bookedSeats).toBe(4);
    expect(result.showtimes[0].totalSeats).toBe(32);
  });

  it('movieId만 있으면 여러 극장을 순회해 회차를 모은다', async () => {
    mockFetch
      .mockResolvedValueOnce(createTicketingResponse())
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            IsOK: true,
            ResultMessage: 'SUCCESS',
            PlaySeqs: {
              Items: [
                {
                  CinemaID: '1016',
                  CinemaNameKR: '월드타워',
                  RepresentationMovieCode: '23816',
                  MovieNameKR: '왕과 사는 남자',
                  ScreenID: '1201',
                  ScreenNameKR: '1관 샤롯데',
                  PlaySequence: '1',
                  PlayDt: '2026-03-10',
                  StartTime: '1040',
                  EndTime: '1247',
                  TotalSeatCount: '32',
                  BookingSeatCount: '28',
                },
              ],
            },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            IsOK: true,
            ResultMessage: 'SUCCESS',
            PlaySeqs: {
              Items: [
                {
                  CinemaID: '1001',
                  CinemaNameKR: '건대입구',
                  RepresentationMovieCode: '23816',
                  MovieNameKR: '왕과 사는 남자',
                  ScreenID: '2201',
                  ScreenNameKR: '2관',
                  PlaySequence: '2',
                  PlayDt: '2026-03-10',
                  StartTime: '1320',
                  EndTime: '1527',
                  TotalSeatCount: '100',
                  BookingSeatCount: '10',
                },
              ],
            },
          }),
        ),
      );

    const result = await fetchLotteCinemaNowShowing({ playDate: '20260310', movieId: '23816' });

    expect(result.theaters).toHaveLength(2);
    expect(result.movies).toHaveLength(1);
    expect(result.showtimes).toHaveLength(2);
  });

  it('playDate가 하이픈 형식이어도 회차를 정규화한다', async () => {
    mockFetch
      .mockResolvedValueOnce(createTicketingResponse())
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            IsOK: true,
            ResultMessage: 'SUCCESS',
            PlaySeqs: {
              Items: [
                {
                  CinemaID: '1016',
                  CinemaNameKR: '월드타워',
                  RepresentationMovieCode: '23816',
                  MovieNameKR: '왕과 사는 남자',
                  ScreenID: '1201',
                  ScreenNameKR: '1관 샤롯데',
                  PlaySequence: '1',
                  PlayDt: '2026-03-10',
                  StartTime: '1040',
                  EndTime: '1247',
                  TotalSeatCount: '32',
                  BookingSeatCount: '28',
                },
              ],
            },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ IsOK: true, ResultMessage: 'SUCCESS', PlaySeqs: { Items: [] } }),
        ),
      );

    const result = await fetchLotteCinemaNowShowing({ playDate: '2026-03-10', theaterId: '1016' });

    expect(result.showtimes[0].playDate).toBe('20260310');
  });

  it('존재하지 않는 극장/영화 필터면 빈 회차를 반환한다', async () => {
    mockFetch.mockResolvedValue(createTicketingResponse());

    const result = await fetchLotteCinemaNowShowing({ playDate: '20260310', theaterId: '9999' });

    expect(result.theaters).toHaveLength(0);
    expect(result.showtimes).toHaveLength(0);
  });
});

describe('toYyyymmdd', () => {
  it('Date를 YYYYMMDD로 변환한다', () => {
    expect(toYyyymmdd(new Date('2026-03-10T00:00:00.000Z'))).toBe('20260310');
  });
});

it.each(['<!DOCTYPE html><html>private upstream content</html>', '{invalid'])(
  '비 JSON 원본 응답을 안전한 외부 오류로 분류한다: %s',
  async (body) => {
    mockFetch.mockResolvedValue(new Response(body, { status: 200 }));
    await expect(fetchLotteCinemaTicketingPage()).rejects.toMatchObject({
      code: 'LOTTECINEMA_INVALID_RESPONSE',
      status: 502,
      upstreamStatus: 200,
      retryable: true,
      message: '롯데시네마 원본 응답을 읽을 수 없습니다. 잠시 후 다시 조회해주세요.',
    });
  },
);

it('JSON 본문 읽기 중 취소는 원본 형식 오류 대신 기존 시간 초과로 유지한다', async () => {
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => {
      throw new DOMException('aborted', 'AbortError');
    },
  });
  await expect(fetchLotteCinemaTicketingPage()).rejects.toThrow('롯데시네마 API 호출 시간 초과');
});
