/**
 * CGV 위치 해석 테스트
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __testOnlyClearCgvLocationCaches,
  fetchCgvNearbyTheaters,
  resolveCgvLocation,
  resolveCgvNearestTheater,
} from '../../../src/services/cgv/location.js';

const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  __testOnlyClearCgvLocationCaches();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('resolveCgvLocation', () => {
  it('명시적인 좌표를 그대로 사용한다', async () => {
    const result = await resolveCgvLocation({
      keyword: '안산 중앙역',
      latitude: 37.3171,
      longitude: 126.8389,
    });

    expect(result).toEqual({
      keyword: '안산 중앙역',
      latitude: 37.3171,
      longitude: 126.8389,
      geocodeUsed: false,
      formattedAddress: null,
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('키워드를 구글 지오코드로 보강한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ documents: [{ place_name: '안산 중앙역', address_name: '대한민국 경기도 안산시 단원구 고잔동', y: 37.3171, x: 126.8389 }] }),
      ),
    );

    const result = await resolveCgvLocation(
      { keyword: '안산 중앙역' },
      { kakaoRestApiKey: 'test-google-key' },
    );

    expect(result).toEqual({
      keyword: '안산 중앙역',
      latitude: 37.3171,
      longitude: 126.8389,
      geocodeUsed: true,
      formattedAddress: '대한민국 경기도 안산시 단원구 고잔동',
    });
  });

  it('formatted_address가 없어도 좌표는 사용한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ documents: [{ place_name: '안산 중앙역', address_name: '', y: 37.3171, x: 126.8389 }] }),
      ),
    );

    const result = await resolveCgvLocation(
      { keyword: '안산 중앙역' },
      { kakaoRestApiKey: 'test-google-key' },
    );

    expect(result.latitude).toBe(37.3171);
    expect(result.longitude).toBe(126.8389);
    expect(result.formattedAddress).toBeNull();
  });

  it('지오코드 결과가 없으면 빈 좌표를 반환한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ documents: [] }),
      ),
    );

    const result = await resolveCgvLocation(
      { keyword: '없는 위치' },
      { kakaoRestApiKey: 'test-google-key' },
    );

    expect(result.latitude).toBeNull();
    expect(result.longitude).toBeNull();
    expect(result.geocodeUsed).toBe(false);
    expect(result.formattedAddress).toBeNull();
  });

  it('키워드와 좌표가 모두 없으면 빈 위치를 반환한다', async () => {
    const result = await resolveCgvLocation({});

    expect(result).toEqual({
      keyword: null,
      latitude: null,
      longitude: null,
      geocodeUsed: false,
      formattedAddress: null,
    });
  });
});

describe('fetchCgvNearbyTheaters', () => {
  it('키워드와 극장명 지오코드를 사용해 가까운 극장을 정렬한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    mockFetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            statusCode: 0,
            statusMessage: '조회 되었습니다.',
            data: [
              {
                regnGrpCd: '02',
                regnGrpNm: '경기',
                siteList: [
                  { siteNo: '0211', siteNm: '안산' },
                  { siteNo: '0212', siteNm: '야탑' },
                ],
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ documents: [{ place_name: '안산 중앙역', address_name: '대한민국 경기도 안산시 단원구 고잔동', y: 37.3171, x: 126.8389 }] }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ documents: [{ place_name: 'CGV 안산', address_name: '대한민국 경기도 안산시 단원구 고잔동 535', y: 37.3172, x: 126.839 }] }),
        ),
      );

    const result = await fetchCgvNearbyTheaters(
      {
        playDate: '20260315',
        keyword: '안산 중앙역',
      },
      {
        kakaoRestApiKey: 'test-google-key',
      },
    );

    expect(result.keyword).toBe('안산 중앙역');
    expect(result.theaters[0].theaterCode).toBe('0211');
    expect(result.theaters[0].distanceKm).toBeTypeOf('number');
    expect(result.theaters[0].address).toContain('안산시');
  });

  it('카카오 키가 없으면 주변 검색을 빈 결과로 표시하지 않는다', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          statusCode: 0,
          statusMessage: '조회 되었습니다.',
          data: [
            {
              regnGrpCd: '01',
              regnGrpNm: '서울',
              siteList: [{ siteNo: '0056', siteNm: '강남' }],
            },
          ],
        }),
      ),
    );

    await expect(fetchCgvNearbyTheaters({
      playDate: '20260315',
      latitude: 37.3171,
      longitude: 126.8389,
    }, { kakaoRestApiKey: '' })).rejects.toThrow('daiso setup kakao');
  });
});

describe('resolveCgvNearestTheater', () => {
  it('가장 가까운 극장을 선택한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    mockFetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            statusCode: 0,
            statusMessage: '조회 되었습니다.',
            data: [
              {
                regnGrpCd: '02',
                regnGrpNm: '경기',
                siteList: [{ siteNo: '0211', siteNm: '안산' }],
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ documents: [{ place_name: '안산 중앙역', address_name: '대한민국 경기도 안산시 단원구 고잔동', y: 37.3171, x: 126.8389 }] }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ documents: [{ place_name: 'CGV 안산', address_name: '대한민국 경기도 안산시 단원구 고잔동 535', y: 37.3172, x: 126.839 }] }),
        ),
      );

    const result = await resolveCgvNearestTheater(
      { playDate: '20260315', keyword: '안산 중앙역' },
      { kakaoRestApiKey: 'test-google-key' },
    );

    expect(result.location.keyword).toBe('안산 중앙역');
    expect(result.theater?.theaterCode).toBe('0211');
  });
});

describe('서울시 공개 좌표로 CGV 거리 계산', () => {
  const target = { latitude: 37.4979, longitude: 127.0276, playDate: '20261226' };
  function listing() {
    mockFetch.mockResolvedValueOnce(Response.json({
      data: [
        { regnGrpCd: '01', siteList: [
          { siteNo: '0040', siteNm: '압구정' },
          { siteNo: '0056', siteNm: '강남' },
          { siteNo: '0013', siteNm: '용산아이파크몰' },
          { siteNo: '0107', siteNm: '다른 이름' },
          { siteNo: 'constructor', siteNm: '알 수 없음' },
        ] },
        { regnGrpCd: '02', siteList: [{ siteNo: '0056', siteNm: '강남' }] },
      ],
    }));
  }

  it('카카오 키가 없으면 영업 지점 코드, 이름, 서울 지역과 반경을 모두 대조한다', async () => {
    listing();
    const result = await fetchCgvNearbyTheaters(target, { kakaoRestApiKey: '' });
    expect(result.theaters.map(t => t.theaterCode)).toEqual(['0056', '0040']);
    expect(result.theaters[0]).toMatchObject({
      address: '서울특별시 강남구 강남대로 438',
      distanceKm: 0.45,
      coordinateSource: expect.stringContaining('OA-16053'),
    });
    expect(result.geocodeUsed).toBe(false);
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it('선택한 지역에 일치하는 지점이 없으면 다른 지역의 결과를 대입하지 않는다', async () => {
    listing();
    await expect(fetchCgvNearbyTheaters({ ...target, regionCode: '02' }, { kakaoRestApiKey: '' }))
      .rejects.toThrow('daiso setup kakao');
  });
});
