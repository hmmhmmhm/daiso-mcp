/**
 * CU 재고 클라이언트 테스트
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchCuStock,
  primeCuStockDisplay,
} from '../../../src/services/cu/client.js';

const mockFetch = vi.fn();

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('상품 가격의 숫자가 아닌 문자열은 유효 가격으로 해석하지 않는다', async () => {
  mockFetch.mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({
    data: { stockResult: { result: { total_count: 1, rows: [{ fields: { item_cd: 'P', item_nm: '콜라', hyun_maega: 'invalid-price' } }] } } },
  }));
  const result = await fetchCuStock({ keyword: '콜라', limit: 1, offset: 0, searchSort: 'recom' });
  expect(result.items[0].price).toBeNull();
});

it('CU 조회 실패 응답을 빈 재고로 처리하지 않는다', async () => {
  mockFetch.mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response(
    JSON.stringify({ resp_cd: '3000', resp_msg: '재고조회 조회 실패' }),
  ));
  await expect(fetchCuStock({ keyword: '과자', limit: 1, offset: 0, searchSort: 'recom' }))
    .rejects.toThrow('CU 재고 API가 조회 실패 응답을 반환했습니다 (3000).');
});

it('재고 HTML 응답은 빈 재고 성공 대신 사용 불가로 반환한다', async () => {
  mockFetch
    .mockResolvedValueOnce(new Response('{}'))
    .mockResolvedValueOnce(new Response('\r\n<!DOCTYPE html><html>upstream page</html>'));
  const result = await fetchCuStock({ keyword: '과자', limit: 1, offset: 0, searchSort: 'recom' });
  expect(result).toMatchObject({
    available: false,
    unavailableReason: 'CU 재고 API가 JSON 대신 HTML을 반환하여 재고를 확인할 수 없습니다.',
    items: [],
  });
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

describe('primeCuStockDisplay', () => {
  it('재고 초기화 API를 호출한다', async () => {
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ areaList: [] })));

    await primeCuStockDisplay();

    expect(mockFetch).toHaveBeenCalledWith(
      'https://www.pocketcu.co.kr/api/search/display/stock',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('공식 앱 식별자가 포함된 User-Agent를 전송한다', async () => {
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ areaList: [] })));

    await primeCuStockDisplay();

    const options = mockFetch.mock.calls[0][1] as RequestInit;
    const userAgent = new Headers(options.headers).get('user-agent') || '';
    expect(userAgent).toMatch(/;BGFCU$/);
  });
});

describe('fetchCuStock', () => {

  it('원본 500 오류는 unavailable로 숨기지 않는다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(new Response('origin error', { status: 500 }));

    await expect(
      fetchCuStock(
        { keyword: '과자', limit: 1, offset: 0, searchSort: 'recom' },
        { apiKey: 'test-key' },
      ),
    ).rejects.toThrow('API 요청 실패: 500');
  });

  it('재고 검색 결과를 정규화해서 반환한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            spellModifyYn: 'Y',
            data: {
              stockResult: {
                result: {
                  total_count: 2,
                  rows: [
                    {
                      fields: {
                        item_cd: '8801',
                        on_item_no: '2026020061628',
                        item_nm: '감자칩',
                        hyun_maega: '1700',
                        pickup_yn: 'Y',
                        deliv_yn: 'N',
                        reserv_yn: 'N',
                      },
                    },
                    {
                      fields: {
                        item_cd: '8802',
                        item_nm: '초코바',
                        hyun_maega: 1200,
                        pickup_yn: 'N',
                        deliv_yn: 'Y',
                        reserv_yn: 'Y',
                      },
                    },
                  ],
                },
              },
            },
          }),
        ),
      );

    const result = await fetchCuStock({ keyword: '과자', limit: 8, offset: 0, searchSort: 'recom' });

    expect(result.totalCount).toBe(2);
    expect(result.spellModifyYn).toBe('Y');
    expect(result.items[0].price).toBe(1700);
    expect(result.items[0].onItemNo).toBe('2026020061628');
    expect(result.items[1].reserveYn).toBe(true);
  });

  it('display 호출이 실패해도 메인 검색을 시도한다', async () => {
    mockFetch
      .mockRejectedValueOnce(new Error('display fail'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { stockResult: { result: { total_count: 0, rows: [] } } },
          }),
        ),
      );

    const result = await fetchCuStock({ keyword: '과자', limit: 8, offset: 0, searchSort: 'recom' });

    expect(result.totalCount).toBe(0);
    expect(result.items).toEqual([]);
  });

  it('검색 결과 구조가 비어있으면 기본값을 사용한다', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ areaList: [] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: {} })));

    const result = await fetchCuStock({ keyword: '과자', limit: 8, offset: 0, searchSort: 'recom' });

    expect(result.totalCount).toBe(0);
    expect(result.spellModifyYn).toBe('N');
    expect(result.items).toEqual([]);
  });

  it('아이템 필드 누락 시 기본값을 사용한다', async () => {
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
                  rows: [{ fields: {} }],
                },
              },
            },
          }),
        ),
      );

    const result = await fetchCuStock({ keyword: '과자', limit: 8, offset: 0, searchSort: 'recom' });

    expect(result.items[0].itemCode).toBe('');
    expect(result.items[0].onItemNo).toBe('');
    expect(result.items[0].itemName).toBe('');
  });
});

it('재고 원본 차단 후 Zyte 요청을 보내지 않는다', async () => {
  mockFetch.mockResolvedValueOnce(new Response('{}'))
    .mockResolvedValueOnce(new Response('blocked', { status: 403 }));
  await expect(fetchCuStock({ keyword: '과자', limit: 1, offset: 0, searchSort: 'recom' }, { apiKey: 'remaining-key' }))
    .resolves.toMatchObject({
      available: false,
      unavailableReason: expect.stringContaining('403 Request Blocked'),
      items: [],
    });
  expect(mockFetch).toHaveBeenCalledTimes(2);
  expect(mockFetch.mock.calls.every(([url]) => new URL(String(url)).hostname !== 'api.zyte.com')).toBe(true);
});

it.each([400, 403, 429])('키가 없는 재고 원본 %i 차단은 조회 불가로 표시한다', async (status) => {
  mockFetch.mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response('blocked', { status }));
  const result = await fetchCuStock({ keyword: '과자', limit: 1, offset: 0, searchSort: 'recom' });
  expect(result.available).toBe(false);
  expect(result.unavailableReason).toContain(status === 429 ? '한도에 도달했습니다 (HTTP 429)' : `${status} Request Blocked`);
  expect(mockFetch).toHaveBeenCalledTimes(2);
});
