import { describe, expect, it, vi } from 'vitest';
import { handleCuCheckInventory } from '../../src/api/handlers.js';
import { createMockContext, stubCuRequests } from './cu-handler-fixture.js';

const mockFetch=stubCuRequests();

describe('CU 재고 검색 위치', () => {
  it('storeKeyword만 있으면 위치를 null로 반환한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { stockResult: { result: { total_count: 0, rows: [] } } },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          '<table><tbody><tr><td><span class="name">안산중앙점</span></td></tr></tbody></table>',
        ),
      );

    const ctx = createMockContext({ keyword: '치킨', storeKeyword: '안산 중앙역' });
    await handleCuCheckInventory(ctx);

    expect(ctx.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          location: null,
        }),
      }),
    );
  });

  it('주소가 있어도 Google 키가 없으면 키워드 매장 결과를 그대로 사용한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            spellModifyYn: 'N',
            data: { stockResult: { result: { total_count: 0, rows: [] } } },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          `
          <table>
            <tbody>
              <tr>
                <td><span class="name">안산중앙역에코점</span></td>
                <td><div class="detail_info"><address><a href="#">경기도 안산시 단원구 중앙대로 885</a></address></div></td>
              </tr>
            </tbody>
          </table>
          `,
        ),
      );

    const ctx = createMockContext({ keyword: '치킨', storeKeyword: '안산 중앙역' });
    await handleCuCheckInventory(ctx);

    expect(ctx.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          nearbyStores: expect.objectContaining({ totalCount: 1 }),
        }),
      }),
    );
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('재고 시드가 없으면 기본 페이지 타입으로 매장 조회한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            spellModifyYn: 'N',
            data: { stockResult: { result: { total_count: 0, rows: [] } } },
          }),
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ totalCnt: 0, storeList: [] })));

    const ctx = createMockContext({ keyword: '치킨', lat: '37.3177', lng: '126.8412' });
    await handleCuCheckInventory(ctx);

    const requestInit = mockFetch.mock.calls[2][1] as RequestInit;
    const body = JSON.parse(String(requestInit.body));
    expect(body.isRecommend).toBe('');
    expect(body.recommendId).toBe('');
    expect(body.pageType).toBe('search_improve');
  });

  it('storeKeyword 지오코딩 성공 시 좌표 기반으로 재조회한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            spellModifyYn: 'N',
            data: {
              stockResult: {
                result: {
                  total_count: 1,
                  rows: [{ fields: { item_cd: '2202000140047', on_item_no: '2026020061628' } }],
                },
              },
            },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          `
          <table>
            <tbody>
              <tr>
                <td><span class="name">안산중앙역에코점</span></td>
                <td>
                  <div class="detail_info">
                    <address><a href="#">경기도 안산시 단원구 중앙대로 885</a></address>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          `,
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            documents: [
              {
                place_name: '안산 중앙역',
                address_name: '경기도 안산시 단원구 중앙대로 885',
                y: 37.3172,
                x: 126.8354,
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ totalCnt: 0, storeList: [] })));

    const ctx = createMockContext(
      { keyword: '치킨', storeKeyword: '안산 중앙역' },
      { KAKAO_REST_API_KEY: 'test-google-key' },
    );
    await handleCuCheckInventory(ctx);

    const geocodeUrl = String(mockFetch.mock.calls[3][0]);
    expect(geocodeUrl).toContain('dapi.kakao.com/v2/local/search/address.json');
    const requestInit = mockFetch.mock.calls[4][1] as RequestInit;
    const body = JSON.parse(String(requestInit.body));
    expect(body.latVal).toBe('37.3172');
    expect(body.longVal).toBe('126.8354');
  });

  it('지오코딩 성공 + 재고 시드 없음이면 기본 페이지 타입으로 재조회한다', async () => {
    vi.stubEnv('KAKAO_REST_API_KEY', 'test-free-key');
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            spellModifyYn: 'N',
            data: { stockResult: { result: { total_count: 0, rows: [] } } },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          `
          <table><tbody>
            <tr>
              <td><span class="name">안산중앙역에코점</span></td>
              <td><div class="detail_info"><address><a href="#">경기도 안산시 단원구 중앙대로 885</a></address></div></td>
            </tr>
          </tbody></table>
          `,
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            documents: [
              {
                place_name: '안산 중앙역',
                address_name: '경기도 안산시 단원구 중앙대로 885',
                y: 37.3172,
                x: 126.8354,
              },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ totalCnt: 0, storeList: [] })));

    const ctx = createMockContext(
      { keyword: '치킨', storeKeyword: '안산 중앙역' },
      { KAKAO_REST_API_KEY: 'test-google-key' },
    );
    await handleCuCheckInventory(ctx);

    const requestInit = mockFetch.mock.calls[4][1] as RequestInit;
    const body = JSON.parse(String(requestInit.body));
    expect(body.isRecommend).toBe('');
    expect(body.recommendId).toBe('');
    expect(body.pageType).toBe('search_improve');
  });

});
