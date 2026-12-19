/**
 * 공용 HTTP 유틸리티 테스트
 */

import { describe, expect, it } from 'vitest';
import { HttpError } from '../../src/utils/http.js';

describe('HttpError', () => {
  it('본문이 비어 있으면 상세 메시지를 붙이지 않는다', () => {
    const error = new HttpError(500, 'Internal Server Error', '   ');

    expect(error.message).toBe('API 요청 실패: 500 Internal Server Error');
    expect(error.bodyText).toBe('   ');
  });
});

it('원본 오류의 본문과 임의 사유는 진단 메시지나 JSON에 포함하지 않는다', () => {
  const body = JSON.stringify({ private: 'private-sentinel' });
  const error = new HttpError(403, 'private-sentinel', body);
  expect(error.message).toBe('API 요청 실패: 403');
  expect(error.bodyText).toBe(body);
  expect(JSON.stringify(error)).not.toContain('private-sentinel');
  expect(String(error)).not.toContain('private-sentinel');
  expect(new HttpError(403, 'Forbidden', body).message).toBe('API 요청 실패: 403 Forbidden');
});

it('JSON 파싱 오류에 응답 원문 일부를 포함하지 않는다', async () => {
  const { fetchJson } = await import('../../src/utils/http.js');
  await expect(
    fetchJson('https://example.test', {
      fetchImpl: async () => new Response('private-sentinel'),
    }),
  ).rejects.toMatchObject({ name: 'SyntaxError', message: 'API 응답이 올바른 JSON이 아닙니다.' });
});
