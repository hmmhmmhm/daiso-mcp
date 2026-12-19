import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const exec = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFile: exec }));
import { createSafariLifecycle } from '../../scripts/relay/safari-lifecycle.js';
import { createRelayWatchdog } from '../../scripts/relay/watchdog.js';
let done: (error: Error | null, stdout: string, stderr?: string) => void;
let child: EventEmitter & { stdin: PassThrough; kill: ReturnType<typeof vi.fn> };
beforeEach(() => {
  exec.mockReset();
  exec.mockImplementation((_cmd, _args, _opts, callback) => {
    done = callback;
    child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      kill: vi.fn(() => {
        done(new Error('terminated'), '');
        return true;
      }),
    });
    return child;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
async function ready() {
  const x = createSafariLifecycle('/state');
  const start = x.start();
  done(null, '{"ready":true}');
  await start;
  return x;
}
it('Safari 전용 전송은 Chrome을 시작하지 않고 비밀 없는 환경으로 준비한다', async () => {
  vi.stubEnv('OY_RELAY_TOKEN', 'secret');
  const x = await ready();
  expect(exec.mock.calls[0][1]).toContain('--check');
  expect(exec.mock.calls[0][2].env).not.toHaveProperty('OY_RELAY_TOKEN');
  expect(x.status()).toMatchObject({ transport: 'safari', state: 'ready', pages: 0 });
  await x.start();
  expect(exec).toHaveBeenCalledTimes(1);
  await x.close();
});
it('고정 fetch를 전달하고 원본 성공 판정을 재사용한다', async () => {
  const x = await ready();
  const call = x.run('/oystore/api/stock/stock-stores', { productId: 'x' });
  const input = JSON.parse(child.stdin.read().toString());
  expect(input.args.path).toBe('/oystore/api/stock/stock-stores');
  expect(input.script).toContain('fetch');
  expect(x.status().active).toBe(true);
  await expect(x.run('x', {})).rejects.toThrow('active');
  done(null, JSON.stringify({ status: 200, body: { status: 'SUCCESS', data: {} } }));
  await expect(call).resolves.toEqual({ status: 'SUCCESS', data: {} });
  expect(x.status()).toMatchObject({ active: false, calls: 1 });
  await x.close();
});
it.each(['bad JSON', 'null', '{"status":403,"body":null}'])(
  '실패를 품절이나 성공으로 바꾸지 않는다: %s',
  async (output) => {
    const x = await ready();
    const call = x.run('/x', {});
    done(null, output);
    await expect(call).rejects.toThrow();
    await x.close();
  },
);
it('시작 전 요청을 거절한다', async () => {
  const x = createSafariLifecycle('/state');
  await expect(x.run('x', {})).rejects.toThrow('ready');
  await x.close();
});
it('동기 readiness guard가 idle, active, failed, ready, closed 상태를 구분한다', async () => {
  const x = createSafariLifecycle('/state');
  expect(() => x.assertReady()).toThrow('ready');

  const start = x.start();
  done(null, '{"ready":true}');
  await start;
  expect(() => x.assertReady()).not.toThrow();

  const active = x.run('x', {});
  expect(() => x.assertReady()).toThrow('active');
  done(null, JSON.stringify({ status: 200, body: { status: 'SUCCESS', data: {} } }));
  await active;

  const failed = x.run('x', {});
  done(new Error('helper failed'), '');
  await expect(failed).rejects.toThrow('safari-helper');
  expect(() => x.assertReady()).toThrow('ready');

  const recovery = x.start();
  done(null, '{"ready":true}');
  await recovery;
  expect(() => x.assertReady()).not.toThrow();
  await x.close();
  expect(() => x.assertReady()).toThrow('closed');
});
it('자식 오류 원문을 노출하지 않고 정상 정리 신호를 보낸다', async () => {
  const x = await ready();
  const call = x.run('x', {});
  const rejected = expect(call).rejects.toThrow('safari-helper');
  await x.close();
  await rejected;
  expect(child.kill).toHaveBeenCalledWith('SIGTERM');
  await expect(x.run('x', {})).rejects.toThrow('closed');
  await expect(x.start()).rejects.toThrow('closed');
});
it('준비 실패는 재시도 가능하며 동시에 준비할 때 하나만 실행한다', async () => {
  const x = createSafariLifecycle('/state');
  const a = x.start(),
    b = x.start();
  const caught = Promise.allSettled([a, b]);
  expect(exec).toHaveBeenCalledTimes(1);
  done(new Error('private'), 'private');
  expect((await caught).every((v) => v.status === 'rejected')).toBe(true);
  const retry = x.start();
  done(null, '{"ready":true}');
  await retry;
  await x.close();
});
it('준비 응답이 잘못되면 거절한다', async () => {
  const x = createSafariLifecycle('/state');
  const a = x.start();
  done(null, '{}');
  await expect(a).rejects.toThrow();
  await x.close();
});
it('preflight 응답 직후 close가 오면 ready 상태로 다시 열리지 않는다', async () => {
  const x = createSafariLifecycle('/state');
  const starting = x.start();
  done(null, '{"ready":true}');
  const closing = x.close();

  await expect(starting).rejects.toThrow('closed');
  await closing;
  expect(x.status().state).toBe('closed');
  await expect(x.start()).rejects.toThrow('closed');
  await expect(x.run('x', {})).rejects.toThrow('closed');
});
it('요청 중 helper 실패와 stdin 오류는 인증 정보를 감춘다', async () => {
  const x = await ready();
  const a = x.run('x', {});
  child.stdin.emit('error', new Error('private'));
  await expect(a).rejects.toThrow('safari-helper');
  await x.close();
});

it.each([
  ['preflight', 'not-attempted'],
  ['start', 'not-attempted'],
  ['navigate', 'success'],
  ['initial-evaluate', 'success'],
  ['result-poll', 'success'],
  ['stop', 'failed'],
  ['stop', 'failed', 'stop-timeout'],
  ['stop', 'failed', 'stop-os-error'],
  ['navigate', 'failed', 'stop-output-decode-error'],
  ['initial-evaluate', 'failed', 'stop-unknown'],
  ['stop', 'failed', 'stop-helper-error'],
  ['stop', 'failed', 'stop-ownership-unconfirmed'],
] as const)(
  'helper의 검증된 단계/정리 enum만 고정 이벤트로 전달한다: %s',
  async (stage, cleanup, detail?) => {
    const onEvent = vi.fn();
    const x = createSafariLifecycle('/state', onEvent);
    const start = x.start();
    done(null, '{"ready":true}');
    await start;

    const call = x.run('x', {});
    const rejection = expect(call).rejects.toThrow('safari-helper');
    done(
      new Error('private detail URL cookie'),
      '',
      `Safari relay diagnostic stage=${stage} cleanup=${cleanup}${detail ? ` detail=${detail}` : ''}\n`,
    );
    await rejection;
    expect(onEvent.mock.calls).toEqual([
      [`safari-stage-${stage}`],
      [`safari-cleanup-${cleanup}`],
      ...(detail ? [[`safari-cleanup-detail-${detail}`]] : []),
    ]);
    expect(JSON.stringify(onEvent.mock.calls)).not.toMatch(/private|URL|cookie/);
    await x.close();
  },
);

it('진단 callback 실패가 helper 오류와 failed 상태를 덮지 않는다', async () => {
  const onEvent = vi.fn(() => {
    throw new Error('private logger failure');
  });
  const x = createSafariLifecycle('/state', onEvent);
  const start = x.start();
  done(null, '{"ready":true}');
  await start;

  const call = x.run('x', {});
  const rejection = expect(call).rejects.toThrow('safari-helper');
  done(
    new Error('private helper failure'),
    '',
    'Safari relay diagnostic stage=navigate cleanup=failed\n',
  );
  await rejection;
  expect(x.status()).toMatchObject({ state: 'failed', recoveryRequired: true });
  expect(onEvent).toHaveBeenCalledTimes(2);
  await x.close();
});

it('비동기 진단 callback reject는 소비하고 helper 실패 상태를 유지한다', async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  const onEvent = vi.fn(async () => {
    throw new Error('private async logger failure');
  });
  const x = createSafariLifecycle('/state', onEvent);
  process.on('unhandledRejection', onUnhandled);
  try {
    const start = x.start();
    done(null, '{"ready":true}');
    await start;

    const call = x.run('x', {});
    const rejection = expect(call).rejects.toThrow('safari-helper');
    done(
      new Error('private helper failure'),
      '',
      'Safari relay diagnostic stage=navigate cleanup=failed\n',
    );
    await rejection;
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(x.status()).toMatchObject({ state: 'failed', recoveryRequired: true });
    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(unhandled).toEqual([]);
  } finally {
    process.off('unhandledRejection', onUnhandled);
    await x.close();
  }
});

it('진단을 추가해도 check 실패 후 기존 수동 재시도를 유지한다', async () => {
  const onEvent = vi.fn();
  const x = createSafariLifecycle('/state', onEvent);
  const start = x.start();
  const rejection = expect(start).rejects.toThrow('safari-helper');
  done(
    new Error('private readiness failure'),
    '',
    'Safari relay diagnostic stage=preflight cleanup=not-attempted\n',
  );
  await rejection;
  expect(x.status().state).toBe('failed');
  expect(onEvent.mock.calls).toEqual([
    ['safari-stage-preflight'],
    ['safari-cleanup-not-attempted'],
  ]);

  expect(exec).toHaveBeenCalledOnce();
  const retry = x.start();
  expect(exec).toHaveBeenCalledTimes(2);
  done(null, '{"ready":true}');
  await retry;
  expect(x.status().state).toBe('ready');
  expect(exec).toHaveBeenCalledTimes(2);
  await x.close();
});

it.each([
  'untrusted stderr with private detail',
  `Safari relay diagnostic stage=navigate cleanup=failed${'x'.repeat(2048)}`,
  'Safari relay diagnostic stage=invalid cleanup=failed',
  'Safari relay diagnostic stage=navigate cleanup=failed\n\n',
  'Safari relay diagnostic stage=navigate cleanup=failed\nextra',
  'Safari relay diagnostic stage=navigate cleanup=success detail=stop-timeout',
])('helper stderr가 enum/크기 계약을 어기면 원문을 기록하지 않는다', async (stderr) => {
  const onEvent = vi.fn();
  const x = createSafariLifecycle('/state', onEvent);
  const start = x.start();
  done(null, '{"ready":true}');
  await start;

  const call = x.run('x', {});
  const rejection = expect(call).rejects.toThrow('safari-helper');
  done(new Error('private original exception'), '', stderr);
  await rejection;
  expect(onEvent).not.toHaveBeenCalled();
  await x.close();
});

it('상세 cleanup 이벤트가 있어도 기존 failed 집계 이벤트를 보존하고 logger 실패를 격리한다', async () => {
  const onEvent = vi.fn((outcome: string) => {
    if (outcome === 'safari-cleanup-failed') throw new Error('private logger failure');
  });
  const x = createSafariLifecycle('/state', onEvent);
  const start = x.start();
  done(null, '{"ready":true}');
  await start;

  const call = x.run('x', {});
  const rejection = expect(call).rejects.toThrow('safari-helper');
  done(
    new Error('private helper failure'),
    '',
    'Safari relay diagnostic stage=stop cleanup=failed detail=stop-timeout\n',
  );
  await rejection;
  expect(onEvent.mock.calls).toEqual([
    ['safari-stage-stop'],
    ['safari-cleanup-failed'],
    ['safari-cleanup-detail-stop-timeout'],
  ]);
  expect(x.status()).toMatchObject({ state: 'failed', recoveryRequired: true });
  await x.close();
});

it('다른 Safari 작업의 잠금을 원본 오류와 구분한다', async () => {
  const x = await ready();
  const a = x.run('x', {});
  done(null, '{"relayError":"safari-busy"}');
  await expect(a).rejects.toThrow('safari-busy');
  await x.close();
});
it('45초 경계에서 소유 child만 SIGKILL하고 process group kill은 호출하지 않는다', async () => {
  vi.useFakeTimers();
  const processKill = vi.spyOn(process, 'kill').mockReturnValue(true);
  const x = await ready();
  const a = x.run('x', {});
  const rejected = expect(a).rejects.toThrow('safari-helper');
  const owned = child;
  Object.assign(owned, { pid: 12345 });
  let callbackCompleted = false;
  const complete = (error: Error) => {
    if (callbackCompleted) return;
    callbackCompleted = true;
    done(error, '');
  };
  owned.kill.mockImplementation(() => {
    complete(new Error('synthetic SIGKILL'));
    return true;
  });
  try {
    await vi.advanceTimersByTimeAsync(44999);
    expect(owned.kill).not.toHaveBeenCalledWith('SIGKILL');
    expect(processKill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(owned.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
    expect(processKill).not.toHaveBeenCalled();
    await rejected;
  } finally {
    complete(new Error('synthetic test cleanup'));
    await Promise.allSettled([a, rejected]);
    await x.close();
  }
});

it('30초 child timeout은 SIGTERM 설정을 유지하고 lifecycle 실패 의미를 보존한다', async () => {
  vi.useFakeTimers();
  const processKill = vi.spyOn(process, 'kill').mockReturnValue(true);
  const x = await ready();
  const a = x.run('x', {});
  const rejection = expect(a).rejects.toThrow('safari-helper');
  const owned = child;
  const options = exec.mock.calls[1][2];
  let callbackCompleted = false;
  const complete = (error: Error) => {
    if (callbackCompleted) return;
    callbackCompleted = true;
    done(error, '');
  };
  let simulatedTimeout: ReturnType<typeof setTimeout> | undefined;
  try {
    expect(options).toMatchObject({ timeout: 30000, killSignal: 'SIGTERM' });
    simulatedTimeout = setTimeout(() => {
      owned.kill(options.killSignal);
      complete(new Error('synthetic timeout'));
    }, options.timeout);
    await vi.advanceTimersByTimeAsync(29999);
    expect(owned.kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await rejection;
    expect(owned.kill).toHaveBeenCalledExactlyOnceWith('SIGTERM');
    expect(processKill).not.toHaveBeenCalled();
    expect(x.status()).toMatchObject({ state: 'failed', pages: null, recoveryRequired: true });
  } finally {
    if (simulatedTimeout) clearTimeout(simulatedTimeout);
    complete(new Error('synthetic test cleanup'));
    await Promise.allSettled([a, rejection]);
    await x.close();
  }
});

it('helper callback 완료 뒤에는 45초 강제 종료 timer가 남지 않는다', async () => {
  vi.useFakeTimers();
  const processKill = vi.spyOn(process, 'kill').mockReturnValue(true);
  const x = await ready();
  const call = x.run('x', {});
  const owned = child;
  done(null, JSON.stringify({ status: 200, body: { status: 'SUCCESS', data: {} } }));
  await expect(call).resolves.toEqual({ status: 'SUCCESS', data: {} });

  await vi.advanceTimersByTimeAsync(45000);
  expect(owned.kill).not.toHaveBeenCalled();
  expect(processKill).not.toHaveBeenCalled();
  await x.close();
});

it('준비 중 닫아도 실패 상태로 되살리지 않는다', async () => {
  const x = createSafariLifecycle('/state');
  const a = x.start();
  const rejection = expect(a).rejects.toThrow('safari-helper');
  await x.close();
  await rejection;
  expect(x.status().state).toBe('closed');
  expect(x.status().reason).toBe('shutdown');
});
it('helper 회수 실패를 ready나 페이지 0으로 숨기지 않는다', async () => {
  const x = await ready();
  const a = x.run('x', {});
  done(new Error('failed'), '');
  await expect(a).rejects.toThrow();
  expect(x.status()).toMatchObject({ state: 'failed', pages: null, recoveryRequired: true });
  const recovery = x.start();
  done(null, '{"ready":true}');
  await recovery;
  expect(x.status()).toMatchObject({ state: 'ready', pages: 0, recoveryRequired: false });
  await x.close();
});

it('세븐일레븐의 고정 공개 조회도 같은 수명 보호로 실행한다', async () => {
  const x = await ready();
  const a = x.evaluate('async () => ({})', {
    origin: 'https://new.7-elevenapp.co.kr',
    path: '/api/v1/open/search/goods',
  });
  done(null, '{"status":200,"text":"{}"}');
  await expect(a).resolves.toEqual({ status: 200, text: '{}' });
  await x.close();
});

it('helper 오류 뒤60초에 소유 상태만 한 번 재확인하고 정상 복귀한다', async () => {
  vi.useFakeTimers();
  const x = await ready();
  const call = x.run('x', {});
  done(new Error('helper failed'), '');
  await expect(call).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(59999);
  expect(exec).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(exec).toHaveBeenCalledTimes(3);
  expect(exec.mock.calls[2][1]).toContain('--check');
  done(null, '{"ready":true}');
  await Promise.resolve();
  await Promise.resolve();
  expect(x.status()).toMatchObject({ state: 'ready', recoveryRequired: false });
  await x.close();
});
it('소유 확인 실패는 무한 재시도하지 않고 종료하면 예약도 취소한다', async () => {
  vi.useFakeTimers();
  const x = await ready();
  const call = x.run('x', {});
  done(new Error('failed'), '');
  await expect(call).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(60000);
  done(new Error('ownership unresolved'), '');
  await Promise.resolve();
  await Promise.resolve();
  await vi.advanceTimersByTimeAsync(60000);
  expect(exec).toHaveBeenCalledTimes(3);
  expect(x.status().state).toBe('failed');
  await x.close();
});

it('정상 종료는 예약된 소유 상태 재확인을 취소한다', async () => {
  vi.useFakeTimers();
  const x = await ready();
  const call = x.run('x', {});
  done(new Error('failed'), '');
  await expect(call).rejects.toThrow();
  await x.close();
  await vi.advanceTimersByTimeAsync(60000);
  expect(exec).toHaveBeenCalledTimes(2);
  expect(x.status()).toMatchObject({ state: 'closed', retryAt: 0 });
});
it('수동 준비 성공은 이전 실패의 재확인 예약을 취소한다', async () => {
  vi.useFakeTimers();
  const x = await ready();
  const call = x.run('x', {});
  done(new Error('failed'), '');
  await expect(call).rejects.toThrow();
  const start = x.start();
  done(null, '{"ready":true}');
  await start;
  await vi.advanceTimersByTimeAsync(60000);
  expect(exec).toHaveBeenCalledTimes(3);
  expect(x.status()).toMatchObject({ state: 'ready', retryAt: 0 });
  await x.close();
});

it('실제 watchdog과 같이 써도 Safari의 단발 재확인을 앞당기거나 반복하지 않는다', async () => {
  vi.useFakeTimers();
  const x = await ready();
  const tick = createRelayWatchdog(x);
  const call = x.run('x', {});
  done(new Error('failed'), '');
  await expect(call).rejects.toThrow();
  const firstTick = tick();
  expect(exec).toHaveBeenCalledTimes(2);
  await firstTick;
  await vi.advanceTimersByTimeAsync(60000);
  done(new Error('still unresolved'), '');
  await Promise.resolve();
  await Promise.resolve();
  await tick();
  await vi.advanceTimersByTimeAsync(60000);
  await tick();
  expect(exec).toHaveBeenCalledTimes(3);
  await x.close();
});

it('창 준비 시간을 포함해도15초 이내 원본 응답을 중간 종료하지 않는다', async () => {
  vi.useFakeTimers();
  const x = await ready();
  exec.mockImplementationOnce((_cmd, _args, opts, callback) => {
    child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), kill: vi.fn() });
    const limit = setTimeout(() => callback(new Error('helper timeout'), ''), opts.timeout);
    setTimeout(() => {
      clearTimeout(limit);
      callback(null, JSON.stringify({ status: 200, body: { status: 'SUCCESS', data: {} } }));
    }, 22000);
    return child;
  });
  const call = x.run('/oystore/api/stock/stock-stores', { productId: 'x' });
  const result = Promise.allSettled([call]);
  expect(JSON.parse(child.stdin.read().toString()).args.timeout).toBe(15000);
  await vi.advanceTimersByTimeAsync(22000);
  expect(await result).toEqual([{ status: 'fulfilled', value: { status: 'SUCCESS', data: {} } }]);
  await x.close();
});

it.each([
  ['', true],
  ['Safari relay diagnostic stage=stop cleanup=failed\n', true],
  ['Safari relay diagnostic stage=navigate cleanup=success\n', false],
  ['Safari relay diagnostic stage=preflight cleanup=not-attempted\n', true],
  ['Safari relay diagnostic stage=start cleanup=not-attempted\n', true],
])('records whether an interrupted Safari request confirmed cleanup (%s)', async (stderr, uncertain) => {
  const lifecycle = await ready();
  const call = lifecycle.evaluate('script', {});
  const rejection = expect(call).rejects.toThrow('safari-helper');
  done(new Error('private helper error'), '', stderr);
  await rejection;
  await lifecycle.close();
  expect(lifecycle.cleanupUncertain()).toBe(uncertain);
});

it.each([
  '',
  'Safari relay diagnostic stage=preflight cleanup=not-attempted\n',
])('keeps earlier Safari ownership unconfirmed when readiness fails (%s)', async (stderr) => {
  const lifecycle = createSafariLifecycle('/state');
  const start = lifecycle.start();
  const rejection = expect(start).rejects.toThrow('safari-helper');
  done(new Error('private readiness failure'), '', stderr);
  await rejection;
  await lifecycle.close();
  expect(lifecycle.cleanupUncertain()).toBe(true);
});

it('accepts successful helper cleanup during close without marking cleanup uncertain', async () => {
  const lifecycle = await ready();
  const call = lifecycle.evaluate('script', {});
  const rejection = expect(call).rejects.toThrow('safari-helper');
  child.kill.mockImplementation(() => true);

  const closing = lifecycle.close();
  done(null, JSON.stringify({ status: 200, body: { status: 'SUCCESS', data: {} } }));

  await rejection;
  await closing;
  expect(lifecycle.cleanupUncertain()).toBe(false);
});
