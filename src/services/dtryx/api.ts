/**
 * 디트릭스(Dtryx) API 엔드포인트 및 상수
 *
 * 디트릭스는 국내 독립·예술영화관 다수가 공용으로 사용하는 예매 플랫폼입니다.
 * 공개 조회 엔드포인트이며 별도 인증 키가 필요하지 않습니다.
 */

export const DTRYX_API = {
  /**
   * 두 포트의 공개 조회 응답이 동일함을 확인해 표준 HTTPS 포트를 사용합니다.
   * Worker의 간헐 연결 실패는 양쪽 포트에서 관측되어 별도로 추적합니다(#187).
   */
  BASE_URL: 'https://api.dtryx.com',
  THIRDPARTY_PATH: '/dtryx/cms/thirdparty/movie',
  /** 디트릭스 홈페이지 극장 찾기 화면이 사용하는 극장 목록 경로입니다. */
  CINEMA_LIST_PATH: '/dtryx/cms/online/contents/theater-cinema-list',
  /** 극장 목록 응답에 섞여 오는 플랫폼 자체 항목입니다. 홈페이지도 제외하고 표시합니다. */
  PLATFORM_BRAND_CODE: 'dtryx',
  PLATFORM_CINEMA_CODE: '000001',
  CHANNEL_CODE: 'homepage',
  ENDPOINTS: {
    TIMETABLE_LIST: 'third-party-type2-timetable-list',
    PLAY_DATE_LIST: 'third-party-type2-timetable-play-date-list',
    MOVIE_NOW: 'third-party-type2-movie-now',
  },
  /**
   * 엔드포인트별 고정 작업 식별자입니다.
   * 각 극장 홈페이지에 공개된 값과 동일합니다.
   */
  WORK_GUIDS: {
    TIMETABLE_LIST: '37E0BA0F-DA5F-4376-9BA4-B5D27286AB87',
    PLAY_DATE_LIST: '324A2914-AB19-42A3-BDFE-58A08B2DC35D',
    MOVIE_NOW: '6D741A36-A973-4BC4-87B4-2475E6654114',
    CINEMA_LIST: '324A2914-AB19-42A3-BDFE-58A08B2DC35D',
  },
} as const;

/** 극장 목록 조회 URL 입니다. 지역 구분 없이 전체 목록을 받습니다. */
export function buildDtryxCinemaListUrl(): URL {
  const url = new URL(DTRYX_API.CINEMA_LIST_PATH, DTRYX_API.BASE_URL);
  url.search = new URLSearchParams({
    BrandCd: DTRYX_API.PLATFORM_BRAND_CODE,
    RegionCd: 'all',
    ChannelCd: DTRYX_API.CHANNEL_CODE,
    EngVerYn: 'N',
    ImgSize: 'small',
    WorkGuID: DTRYX_API.WORK_GUIDS.CINEMA_LIST,
  }).toString();
  return url;
}
