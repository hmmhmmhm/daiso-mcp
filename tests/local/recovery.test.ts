import { afterEach, expect, it, vi } from 'vitest';
import { fetchCuStock, fetchCuStores } from '../../src/services/cu/client.js';
import { searchEmart24StockByStores } from '../../src/services/emart24/client.js';
import { requestOliveyoung } from '../../src/services/oliveyoung/transport.js';
import { requestSevenElevenJson } from '../../src/services/seveneleven/transport.js';
import { fetchCgvNearbyTheaters } from '../../src/services/cgv/location.js';
afterEach(() => {
  vi.unstubAllGlobals();
});
it('CU 연결 장애를 품절과 구분하고 매장명 검색 방법을 알려준다', async () => {
  const fetch = vi
    .fn()
    .mockRejectedValue(
      new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }),
    );
  vi.stubGlobal('fetch', fetch);
  await expect(fetchCuStores({ latitude: 37.5, longitude: 127 })).rejects.toThrow(
    '연결 시간 초과. 좌표를 빼고',
  );
  fetch.mockRejectedValue(new TypeError('fetch failed'));
  await expect(
    fetchCuStock({ keyword: '커피', offset: 0, limit: 1, searchSort: 'recom' }),
  ).rejects.toThrow('연결 실패. 재고를 확인하지 못했습니다');
});
it('403 응답 본문은 표시하지 않고 서비스별로 안내한다', async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () => new Response('<html>private</html>', { status: 403 }));
  vi.stubGlobal('fetch', fetch);
  await expect(requestOliveyoung('/p', {})).rejects.toThrow('올리브영 직접 요청 실패 (HTTP 403)');
  await expect(
    requestSevenElevenJson('/p', 'GET', undefined, { bypassCache: true }),
  ).rejects.toThrow('세븐일레븐이 직접 요청을 거부했습니다');
  const lookup = () => searchEmart24StockByStores({ pluCd: '1', bizNos: ['2'] });
  await expect(lookup()).rejects.toThrow('수량은 미확인입니다');
  fetch.mockRejectedValue(new Error('네트워크'));
  await expect(lookup()).rejects.toThrow('네트워크');
});
it('동일한 지점명이 여러 지역에 있으면 한 곳을 임의 선택하지 않는다', async () => {
  const siteList = [
    { siteNo: '01', siteNm: '테스트' },
    { siteNo: '02', siteNm: '테스트' },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ statusCode: 0, data: [{ siteList }] })),
  );
  await expect(
    fetchCgvNearbyTheaters({ keyword: '테스트', playDate: '20261005' }, { kakaoRestApiKey: '' }),
  ).rejects.toThrow('daiso setup kakao');
});
