import { describe, expect, it, vi } from 'vitest';
import {
  fetchOpinetAveragePrices,
  fetchOpinetLowestStations,
  fetchOpinetStationDetail,
  fetchOpinetStationsAround,
  normalizeFuelCode,
  normalizeOpinetSort,
} from '../../../src/services/opinet/client.js';

describe('opinet client', () => {
  it('전국 평균 유가 응답을 정규화한다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          RESULT: {
            OIL: [
              {
                TRADE_DT: '20260528',
                PRODCD: 'B027',
                PRODNM: '휘발유',
                PRICE: '1667.33',
                DIFF: '-0.23',
              },
            ],
          },
        }),
      ),
    );

    const result = await fetchOpinetAveragePrices({ apiKey: 'key', fetchImpl });

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://www.opinet.co.kr/api/avgAllPrice.do?out=json&certkey=key',
      expect.any(Object),
    );
    expect(result.prices[0]).toMatchObject({
      tradeDate: '20260528',
      productCode: 'B027',
      productName: '휘발유',
      price: 1667.33,
      diff: '-0.23',
    });
  });

  it('지역별 최저가 주유소 응답을 정규화한다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          RESULT: {
            OIL: {
              UNI_ID: 'A0010207',
              PRICE: '1745',
              POLL_DIV_CO: 'SKE',
              OS_NM: 'SK서광주유소',
              VAN_ADR: '서울 강남구 역삼동',
              NEW_ADR: '서울 강남구 역삼로',
              GIS_X_COOR: '314871.8',
              GIS_Y_COOR: '544012',
            },
          },
        }),
      ),
    );

    const result = await fetchOpinetLowestStations(
      { fuelCode: 'D047', areaCode: '0113', count: 2 },
      { apiKey: 'key', fetchImpl },
    );

    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('prodcd=D047');
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('area=0113');
    expect(result.fuelCode).toBe('D047');
    expect(result.stations[0]).toMatchObject({
      stationId: 'A0010207',
      brandCode: 'SKE',
      brandName: 'SK에너지',
      name: 'SK서광주유소',
      price: 1745,
      katecX: 314871.8,
    });
  });

  it('반경 내 주유소 검색 파라미터를 오피넷 형식으로 보낸다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          RESULT: {
            OIL: [
              {
                UNI_ID: 'A0009907',
                POLL_DIV_CD: 'GSC',
                OS_NM: '에너지플러스허브',
                PRICE: '1725',
                DISTANCE: '885.4',
              },
            ],
          },
        }),
      ),
    );

    const result = await fetchOpinetStationsAround(
      { x: 314681.8, y: 544837, radiusMeters: 99999, fuelCode: 'B027', sort: 'distance' },
      { apiKey: 'key', fetchImpl },
    );

    const url = String(fetchImpl.mock.calls[0]?.[0]);
    expect(url).toContain('radius=5000');
    expect(url).toContain('sort=2');
    expect(result.sort).toBe('distance');
    expect(result.stations[0]?.distanceMeters).toBe(885.4);
  });

  it('오피넷 키가 없으면 좌표 변환 서비스에 위치명을 전달하지 않는다', async () => {
    vi.stubEnv('OPINET_API_KEY', undefined);
    const fetchImpl = vi.fn<typeof fetch>();
    try {
      await expect(
        fetchOpinetStationsAround(
          { location: '강남역' },
          {
            apiKey: '  ',
            kakaoRestApiKey: 'kakao-key',
            naverClientId: 'client-id',
            naverClientSecret: 'client-secret',
            fetchImpl,
          },
        ),
      ).rejects.toThrow('daiso setup opinet');
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('유종을 잘못 입력해도 위치명은 보내지 않는다', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(
      fetchOpinetStationsAround(
        { location: '강남역', fuelCode: 'invalid' },
        { apiKey: 'opinet-key', kakaoRestApiKey: 'kakao-key', fetchImpl },
      ),
    ).rejects.toThrow('fuelCode');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('위경도와 location 기반 반경 검색을 지원한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ RESULT: { OIL: [] } })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            documents: [
              { place_name: '강남역', address_name: '서울 강남역', y: 37.4979, x: 127.0276 },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ RESULT: { OIL: [] } })));

    const coordinateResult = await fetchOpinetStationsAround(
      { latitude: 37.4979, longitude: 127.0276 },
      { apiKey: 'key', fetchImpl },
    );
    const locationResult = await fetchOpinetStationsAround(
      { location: '강남역' },
      { apiKey: 'key', kakaoRestApiKey: 'google-key', fetchImpl },
    );

    expect(coordinateResult.location).toMatchObject({
      latitude: 37.4979,
      longitude: 127.0276,
      inputType: 'coordinates',
    });
    expect(locationResult.location).toMatchObject({
      location: '강남역',
      formattedAddress: '서울 강남역',
      geocodeUsed: true,
      inputType: 'location',
    });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain('x=314213.309');
    expect(String(fetchImpl.mock.calls[2]?.[0])).toContain('y=544413.58');
  });

  it('주유소 상세 정보를 정규화한다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          RESULT: {
            OIL: {
              UNI_ID: 'A0010207',
              POLL_DIV_CO: 'SKE',
              OS_NM: 'SK서광주유소',
              TEL: '02-562-4855',
              SIGUNCD: '0113',
              LPG_YN: 'N',
              MAINT_YN: 'Y',
              CAR_WASH_YN: 'N',
              CVS_YN: 'Y',
              KPETRO_YN: 'N',
              OIL_PRICE: [
                { PRODCD: 'B027', PRICE: '1745', TRADE_DT: '20260528', TRADE_TM: '101010' },
              ],
            },
          },
        }),
      ),
    );

    const result = await fetchOpinetStationDetail('A0010207', { apiKey: 'key', fetchImpl });

    expect(result.station).toMatchObject({
      stationId: 'A0010207',
      phone: '02-562-4855',
      hasMaintenance: true,
      hasCarWash: false,
      hasConvenienceStore: true,
      isKpetroCertified: false,
    });
    expect(result.station?.prices[0]).toMatchObject({ productCode: 'B027', price: 1745 });
  });

  it('입력값과 오류를 명확히 처리한다', async () => {
    expect(normalizeFuelCode(undefined)).toBe('B027');
    expect(normalizeOpinetSort('2')).toBe('distance');
    expect(() => normalizeFuelCode('BAD')).toThrow('fuelCode');
    await expect(fetchOpinetAveragePrices({ apiKey: '' })).rejects.toThrow('OPINET_API_KEY');
    await expect(
      fetchOpinetStationsAround({ x: Number.NaN, y: 1 }, { apiKey: 'key' }),
    ).rejects.toThrow('location');
    await expect(fetchOpinetStationDetail('', { apiKey: 'key' })).rejects.toThrow('주유소 ID');
  });

  it('HTTP 실패와 JSON 파싱 실패를 오류로 전달한다', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('not-json', { status: 503 }));

    await expect(fetchOpinetAveragePrices({ apiKey: 'key', fetchImpl })).rejects.toThrow(
      'HTTP 503',
    );
  });

  it('빈 응답과 기본값 분기를 안정적으로 처리한다', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('not-json'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ RESULT: {} })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            RESULT: {
              OIL: [
                null,
                {
                  UNI_ID: 123,
                  POLL_DIV_CD: 'ZZZ',
                  OS_NM: '무상표',
                  PRICE: '',
                  DISTANCE: 'bad',
                },
              ],
            },
          }),
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ RESULT: { OIL: [] } })));

    await expect(fetchOpinetAveragePrices({ apiKey: 'key', fetchImpl })).rejects.toThrow('JSON');
    await expect(fetchOpinetLowestStations({}, { apiKey: 'key', fetchImpl })).rejects.toThrow(
      '응답',
    );

    const around = await fetchOpinetStationsAround(
      { x: 1, y: 2, radiusMeters: 1, sort: 'price' },
      { apiKey: 'key', fetchImpl },
    );
    expect(String(fetchImpl.mock.calls[2]?.[0])).toContain('radius=100');
    expect(String(fetchImpl.mock.calls[2]?.[0])).toContain('sort=1');
    expect(around.stations[1]).toMatchObject({
      stationId: '123',
      brandName: 'ZZZ',
      price: null,
      distanceMeters: null,
    });

    await expect(
      fetchOpinetStationDetail('A0', { apiKey: 'key', fetchImpl }),
    ).resolves.toMatchObject({
      station: null,
    });
  });
});

it('상세 조회는 정확히 일치한 ID의 가격만 사용하고 공백과 잘못된 가격을 0원으로 바꾸지 않는다', async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    RESULT: { OIL: [
      { UNI_ID: 'A001', PRICE: 1111 },
      { UNI_ID: ' A002 ', PRICE: ' 1700.35 ', DISTANCE: '0', OIL_PRICE: [
        { PRICE: ' ' }, { PRICE: true }, { PRICE: [] }, { PRICE: -1 }, { PRICE: '0x10' }, { PRICE: '1650' },
      ] },
    ] },
  }));
  const result = await fetchOpinetStationDetail(' A002 ', { apiKey: 'key', fetchImpl });
  expect(result.station).toMatchObject({ stationId: 'A002', price: 1700.35, distanceMeters: 0 });
  expect(result.station?.prices.map((p) => p.price)).toEqual([null, null, null, null, null, 1650]);
});

it.each([
  [{ UNI_ID: 'A999' }],
  [{ OS_NM: '확인 불가' }],
  [{ UNI_ID: 'A001' }, { UNI_ID: 'A001' }],
])('요청한 주유소가 없거나 중복되면 잘못된 상세 결과를 반환하지 않는다', async (...rows) => {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ RESULT: { OIL: rows } }));
  await expect(fetchOpinetStationDetail('A001', { apiKey: 'key', fetchImpl })).rejects.toThrow('주유소 ID');
});
