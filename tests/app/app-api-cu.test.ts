/**
 * 앱 통합 테스트 - CU API
 */

import { describe, expect, it, vi } from 'vitest';
import app from '../../src/index.js';
import { setupFetchMock } from './testHelpers.js';

const mockFetch = vi.fn();
setupFetchMock(mockFetch);

describe('GET /api/cu/stores', () => {
  it('키워드만으로 CU 매장 검색 결과를 반환한다', async () => {
    mockFetch.mockResolvedValue(
      new Response(
        `
        <table>
          <tbody>
            <tr>
              <td>
                <span class="name">안산중앙역에코점</span>
                <span class="tel"></span>
              </td>
              <td>
                <div class="detail_info">
                  <address>
                    <a href="#" onClick="searchLatLng('경기도 안산시 단원구 중앙대로 885', '48806'); return false;">
                      경기도 안산시 단원구 중앙대로 885
                    </a>
                  </address>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        `,
      ),
    );

    const res = await app.request('/api/cu/stores?keyword=안산%20중앙역', undefined, {
      ZYTE_API_KEY: 'test-key',
    });
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.data.stores).toHaveLength(1);
    expect(data.data.stores[0].storeName).toBe('안산중앙역에코점');
  });
});

describe('GET /api/cu/inventory', () => {
  it.each([
    ['CU 원본 403', 502, { 'x-relay-upstream-status': '403' }, 403, undefined, 502],
    ['릴레이 또는 Access 502', 502, {}, undefined, undefined, 502],
    [
      '자체 quota 429',
      429,
      { 'x-relay-quota-reason': 'minute', 'retry-after': '60' },
      undefined,
      'minute',
      429,
    ],
  ])(
    '%s 상태를 공개 JSON 진단으로 직렬화하고 민감한 값을 제외한다',
    async (_label, status, headers, expected, quotaReason, apiStatus) => {
      mockFetch.mockImplementation(
        async () =>
          new Response(
            expected === undefined
              ? 'private upstream body'
              : JSON.stringify({ error: 'Relay request failed' }),
            {
              status,
              headers:
                expected === undefined
                  ? headers
                  : { 'content-type': 'application/json', ...headers },
            },
          ),
      );
      const res = await app.request('/api/cu/inventory?keyword=과자&storeCheck=false', undefined, {
        CONVENIENCE_RELAY_URL: 'https://relay.example',
        CONVENIENCE_RELAY_TOKEN: 'private-relay-token',
      });
      expect(res.status).toBe(apiStatus);
      const serialized = await res.text();
      const body = JSON.parse(serialized);
      expect(body.success).toBe(false);
      if (expected === undefined) expect(body.diagnostics).not.toHaveProperty('upstreamStatus');
      else expect(body.diagnostics.upstreamStatus).toBe(expected);
      if (quotaReason === undefined) expect(body.diagnostics).not.toHaveProperty('quotaReason');
      else expect(body.diagnostics.quotaReason).toBe(quotaReason);
      expect(res.headers.get('retry-after')).toBe(quotaReason ? '60' : null);
      expect(serialized).not.toContain('private upstream body');
      expect(serialized).not.toContain('private-relay-token');
    },
  );

  it('HTML 응답은 재고 확인 불가 사유를 API 응답에 보존한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response('{}'))
      .mockResolvedValueOnce(new Response('<!DOCTYPE html><html>private upstream page</html>'));
    const res = await app.request('/api/cu/inventory?keyword=과자&storeCheck=false');
    const body = await res.json();
    expect(body.data.inventory).toMatchObject({
      available: false,
      unavailableReason: 'CU 재고 API가 JSON 대신 HTML을 반환하여 재고를 확인할 수 없습니다.',
      items: [],
    });
    expect(JSON.stringify(body)).not.toContain('private upstream page');
  });

  it('CU 재고 검색 결과를 반환한다', async () => {
    mockFetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            areaList: [],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              stockResult: {
                result: {
                  total_count: 1,
                  rows: [
                    {
                      fields: {
                        item_cd: '8801',
                        item_nm: '감자칩',
                        hyun_maega: '1700',
                        pickup_yn: 'Y',
                        deliv_yn: 'N',
                        reserv_yn: 'N',
                      },
                    },
                  ],
                },
              },
            },
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            totalCnt: 1,
            storeList: [
              { storeCd: '1', storeNm: '강남점', latVal: 37.5, longVal: 127.0, stock: '4' },
            ],
          }),
        ),
      );

    const res = await app.request('/api/cu/inventory?keyword=과자&lat=37.5&lng=127.0', undefined, {
      ZYTE_API_KEY: 'test-key',
    });
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.data.inventory.items).toHaveLength(1);
    expect(data.data.nearbyStores.stockItemCode).toBe('8801');
  });

  it('keyword 없이 요청하면 에러를 반환한다', async () => {
    const res = await app.request('/api/cu/inventory');
    expect(res.status).toBe(400);

    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error.code).toBe('MISSING_QUERY');
  });
});
