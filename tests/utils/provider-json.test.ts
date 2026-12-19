import { expect, it, vi } from 'vitest';
import { fetchProviderJson } from '../../src/utils/providerJson.js';

const url = new URL('https://service.invalid/query?certkey=private-fixture');

it.each([
  [401, '인증 설정'],
  [403, '인증 설정'],
  [429, '요청 한도'],
  [503, '잠시 후'],
] as const)('인증 요청의 HTTP %i에서 상태와 복구 방법만 표시한다', async (status, hint) => {
  const fetchImpl = vi.fn(async () =>
    new Response('private-fixture', { status, statusText: 'private-message' }),
  );
  const error = await fetchProviderJson('오피넷', url, { fetchImpl }).catch((value) => value);
  expect(error).toBeInstanceOf(Error);
  expect(error.message).toContain('HTTP ' + status);
  expect(error.message).toContain(hint);
  expect(String(error)).not.toContain('private-');
  expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
    url.toString(),
    expect.objectContaining({ redirect: 'manual' }),
  );
});

it.each(['<html>private-fixture</html>', '{private-fixture'])(
  '성공 상태의 잘못된 데이터도 본문을 포함하지 않는다 %#',
  async (body) => {
    const fetchImpl = async () => new Response(body, { headers: { 'content-type': 'text/html' } });
    await expect(fetchProviderJson('네이버 지역 검색', url, { fetchImpl })).rejects.toThrow(
      /^네이버 지역 검색 API 응답이 올바른 JSON이 아닙니다\.$/,
    );
  },
);

it('응답 읽기가 실패해도 주소나 인증 쿼리를 출력하지 않는다', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.error(new Error(url.href));
    },
  });
  const fetchImpl = async () => new Response(stream);
  await expect(fetchProviderJson('오피넷', url, { fetchImpl })).rejects.toThrow(
    /^오피넷 API에 연결하지 못했습니다\. 네트워크 상태를 확인하세요\.$/,
  );
});
