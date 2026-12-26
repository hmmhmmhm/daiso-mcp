/** 영화관 상세 요청의 순서와 조회 단위 시간 제한 회귀 검사 */
import { afterEach, expect, it, vi } from 'vitest';
import { ServiceError } from '../../src/core/errors.js';
import { mapCinemaRequests } from '../../src/utils/cinemaRequests.js';

const timeout = new ServiceError('TEST_TIMEOUT', '시간 초과', 504, true);

afterEach(() => vi.useRealTimers());

it('먼저 끝난 자리부터 다음 요청을 보내고, 결과는 입력 순서로 돌려준다', async () => {
  vi.useFakeTimers();
  const started: number[][] = [];
  const result = mapCinemaRequests([8, 2, 3, 4, 5, 6, 7], 30, timeout, async (item, remaining) => {
    started.push([item, remaining]);
    await new Promise((resolve) => setTimeout(resolve, item));
    return item * 2;
  });
  expect(started).toHaveLength(6);
  await vi.advanceTimersByTimeAsync(2);
  expect(started.at(-1)).toEqual([7, 28]);
  await vi.advanceTimersByTimeAsync(7);
  expect(await result).toEqual([16, 4, 6, 8, 10, 12, 14]);
  expect(vi.getTimerCount()).toBe(0);
});

it('공유한 요청이 지연되면 미완료 항목을 기다리지 않고 기한에 실패한다', async () => {
  vi.useFakeTimers();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const request = vi.fn(() => pending);
  const result = mapCinemaRequests([1, 2, 3, 4, 5, 6, 7], 20, timeout, request);
  const rejection = expect(result).rejects.toBe(timeout);
  await vi.advanceTimersByTimeAsync(20);
  await rejection;
  finish();
  await pending;
  expect(request).toHaveBeenCalledTimes(6);
  expect(vi.getTimerCount()).toBe(0);
});

it('타이머가 호출되기 전이라도 남은 시간이 없으면 새 요청을 보내지 않는다', async () => {
  vi.useFakeTimers();
  const request = vi.fn(async () => {
    vi.setSystemTime(Date.now() + 21);
  });
  await expect(mapCinemaRequests([1, 2], 20, timeout, request)).rejects.toBe(timeout);
  expect(request).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it('실패가 확인되면 늦게 끝나는 다른 작업도 남은 항목을 시작하지 않는다', async () => {
  vi.useFakeTimers();
  const started: number[] = [];
  const result = mapCinemaRequests([1, 2, 3, 4, 5, 6, 7], 50, timeout, async (n) => {
    started.push(n);
    if (n === 2) throw new Error('중단');
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  await expect(result).rejects.toThrow('중단');
  await vi.advanceTimersByTimeAsync(5);
  expect(started).toEqual([1, 2, 3, 4, 5, 6]);
  expect(vi.getTimerCount()).toBe(0);
});

it('마지막 결과라도 마감 시간을 넘겼으면 성공으로 처리하지 않는다', async () => {
  vi.useFakeTimers();
  await expect(
    mapCinemaRequests([1], 20, timeout, async () => {
      vi.setSystemTime(Date.now() + 20);
      return 0;
    }),
  ).rejects.toBe(timeout);
  expect(vi.getTimerCount()).toBe(0);
});
