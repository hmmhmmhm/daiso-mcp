import { afterEach, expect, it, vi } from 'vitest';
import { requestConvenienceRelay } from '../../src/utils/convenienceTransport.js';

const options = {
  convenienceRelayUrl: 'https://relay.example',
  convenienceRelayToken: 'private-test-token',
};
const relayEnvelope = JSON.stringify({ error: 'Relay request failed' });

afterEach(() => vi.unstubAllGlobals());

it('고정된 JSON 릴레이 오류 envelope일 때만 CU 원본 상태를 전달한다', async () => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            const bytes = new TextEncoder().encode(relayEnvelope);
            controller.enqueue(bytes.slice(0, 12));
            controller.enqueue(bytes.slice(12));
            controller.close();
          },
        }),
        {
          status: 502,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'x-relay-upstream-status': '403',
          },
        },
      ),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    status: 502,
    upstreamStatus: 403,
  });
});

it.each([
  ['맞는 길이', String(new TextEncoder().encode(relayEnvelope).byteLength), 403],
  ['잘못된 길이', 'unknown', undefined],
  ['한도 초과 길이', '4097', undefined],
])('Content-Length가 %s일 때 경계를 적용한다', async (_label, contentLength, expectedStatus) => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(relayEnvelope, {
        status: 502,
        headers: {
          'content-type': 'application/json',
          'content-length': contentLength,
          'x-relay-upstream-status': '403',
        },
      }),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    status: 502,
    upstreamStatus: expectedStatus,
  });
});

it('본문이 없는 CU 502에서는 원본 상태를 전달하지 않는다', async () => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(null, {
        status: 502,
        headers: {
          'content-type': 'application/json',
          'x-relay-upstream-status': '403',
        },
      }),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    status: 502,
    upstreamStatus: undefined,
  });
});

it('잘못된 Content-Length를 취소하는 도중 생긴 오류를 흡수한다', async () => {
  const cancel = vi.fn(() => Promise.reject(new Error('private cancel error')));
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(new ReadableStream<Uint8Array>({ cancel }), {
        status: 502,
        headers: {
          'content-type': 'application/json',
          'content-length': 'invalid',
          'x-relay-upstream-status': '403',
        },
      }),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    status: 502,
    upstreamStatus: undefined,
  });
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
  await Promise.resolve();
});

it('요청 timeout 뒤 도착한 헤더는 원본 상태를 전달하지 않는다', async () => {
  vi.stubGlobal('fetch', async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    return new Response(relayEnvelope, {
      status: 502,
      headers: {
        'content-type': 'application/json',
        'x-relay-upstream-status': '403',
      },
    });
  });
  await expect(requestConvenienceRelay('cu-prime', {}, options, 10)).rejects.toMatchObject({
    code: 'CONVENIENCE_RELAY_TIMEOUT',
    status: 504,
    upstreamStatus: undefined,
  });
});

it('잘못된 JSON 오류 envelope에서는 파싱 실패를 처리하고 원본 상태를 제외한다', async () => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response('{invalid json', {
        status: 502,
        headers: {
          'content-type': 'application/json',
          'x-relay-upstream-status': '403',
        },
      }),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    status: 502,
    upstreamStatus: undefined,
  });
});

it('CU 502 빈 조각 스트림은 조각 수 제한으로 원본 상태 진단을 거절한다', async () => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            controller.enqueue(new Uint8Array());
          },
        }),
        {
          status: 502,
          headers: {
            'content-type': 'application/json',
            'x-relay-upstream-status': '403',
          },
        },
      ),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    status: 502,
    upstreamStatus: undefined,
  });
});

it.each([
  ['HTML proxy page', '<html>private proxy body</html>', 'text/html'],
  ['unexpected JSON', JSON.stringify({ error: 'private proxy body' }), 'application/json'],
  [
    'oversized JSON',
    JSON.stringify({ error: 'Relay request failed', extra: 'x'.repeat(65536) }),
    'application/json',
  ],
])('CU 502의 %s 응답은 원본 상태로 간주하지 않는다', async (_label, body, contentType) => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(body, {
        status: 502,
        headers: { 'content-type': contentType, 'x-relay-upstream-status': '403' },
      }),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    status: 502,
    upstreamStatus: undefined,
  });
});

it('CU 502 본문이 멈춰도 요청 timeout 안에 끝내고 원본 상태를 전달하지 않는다', async () => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(new ReadableStream<Uint8Array>({ start() {} }), {
        status: 502,
        headers: {
          'content-type': 'application/json',
          'x-relay-upstream-status': '403',
        },
      }),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options, 20)).rejects.toMatchObject({
    code: 'CONVENIENCE_RELAY_TIMEOUT',
    status: 504,
    retryable: true,
    upstreamStatus: undefined,
  });
});

it('CU 502 본문 스트림 오류는 릴레이 오류로 남고 원본 상태를 전달하지 않는다', async () => {
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.error(new Error('private stream error'));
          },
        }),
        {
          status: 502,
          headers: {
            'content-type': 'application/json',
            'x-relay-upstream-status': '403',
          },
        },
      ),
  );
  await expect(requestConvenienceRelay('cu-prime', {}, options)).rejects.toMatchObject({
    code: 'CONVENIENCE_RELAY_FAILED',
    status: 502,
    retryable: true,
    upstreamStatus: undefined,
  });
});
