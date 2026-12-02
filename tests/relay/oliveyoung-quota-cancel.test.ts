import { expect, it, vi } from 'vitest';
import { createOliveyoungRelay } from '../../scripts/relay/oliveyoung.js';

function request(signal: AbortSignal, consumer: string): Request {
  return new Request('http://localhost/v1/oliveyoung/stock-goods-info-v3', {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'x-relay-consumer': consumer.repeat(64) },
    body: JSON.stringify({ goodsNo: 'test' }),
    signal,
  });
}

it('할당량 확인 중 모든 요청이 취소되면 원본을 실행하지 않는다', async () => {
  let release!: (allowed: boolean) => void;
  const takeQuota = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        release = resolve;
      }),
  );
  const runner = vi.fn(async () => ({ status: 'SUCCESS' }));
  const relay = createOliveyoungRelay('test', runner, { takeQuota });
  const controller = new AbortController();
  const response = relay(request(controller.signal, 'a'));
  await vi.waitFor(() => expect(takeQuota).toHaveBeenCalledOnce());
  controller.abort();
  release(true);
  expect((await response).status).toBe(503);
  expect(takeQuota).toHaveBeenCalledOnce();
  expect(runner).not.toHaveBeenCalled();
});

it('할당량 확인 중 합류한 요청이 살아 있으면 원본을 한 번 실행한다', async () => {
  let release!: (allowed: boolean) => void;
  const takeQuota = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        release = resolve;
      }),
  );
  const runner = vi.fn(async () => ({ status: 'SUCCESS' }));
  const onEvent = vi.fn();
  const relay = createOliveyoungRelay('test', runner, { takeQuota, onEvent });
  const first = new AbortController();
  const second = new AbortController();
  const firstResponse = relay(request(first.signal, 'a'));
  await vi.waitFor(() => expect(takeQuota).toHaveBeenCalledOnce());
  first.abort();
  const secondResponse = relay(request(second.signal, 'b'));
  await vi.waitFor(() =>
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ stage: 'cache', outcome: 'coalesced' }),
    ),
  );
  release(true);
  expect((await firstResponse).status).toBe(503);
  expect((await secondResponse).status).toBe(200);
  expect(runner).toHaveBeenCalledOnce();
});

it('취소된 작업이 종료되는 순간 도착한 새 요청은 새 작업으로 처리한다', async () => {
  let release!: (allowed: boolean) => void;
  let releaseSecond!: (allowed: boolean) => void;
  const takeQuota = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          release = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          releaseSecond = resolve;
        }),
    );
  const runner = vi.fn(async () => ({ status: 'SUCCESS' }));
  const first = new AbortController();
  const second = new AbortController();
  const third = new AbortController();
  const outcomes: string[] = [];
  let secondResponse: Promise<Response> | undefined;
  const relay = createOliveyoungRelay('test', runner, {
    takeQuota,
    onEvent: (event) => {
      if (event.stage === 'cache') outcomes.push(event.outcome);
      if (event.stage === 'quota' && event.outcome === 'consumed' && !secondResponse)
        secondResponse = relay(request(second.signal, 'b'));
    },
  });
  const firstResponse = relay(request(first.signal, 'a'));
  await vi.waitFor(() => expect(takeQuota).toHaveBeenCalledOnce());
  first.abort();
  release(true);
  expect((await firstResponse).status).toBe(503);
  expect(secondResponse).toBeDefined();
  await vi.waitFor(() => expect(takeQuota).toHaveBeenCalledTimes(2));
  const thirdResponse = relay(request(third.signal, 'c'));
  await vi.waitFor(() => expect(outcomes).toContain('coalesced'));
  releaseSecond(true);
  expect((await secondResponse!).status).toBe(200);
  expect((await thirdResponse).status).toBe(200);
  expect(takeQuota).toHaveBeenCalledTimes(2);
  expect(runner).toHaveBeenCalledOnce();
});
