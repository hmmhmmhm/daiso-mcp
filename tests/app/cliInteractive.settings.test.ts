import { afterEach, expect, it, vi } from 'vitest';
import { runInteractiveCli } from '../../src/cliInteractive.js';
import { openSettings, settingsCommand } from '../../src/cli/interactiveSettings.js';
import { createInteractiveCliFetch } from '../../src/cli/localFetch.js';
import { setupOliveyoungMode } from '../../src/local/oliveyoungMode.js';
import { loadProviders, setupProvider } from '../../src/local/providers.js';
import { askSetting } from '../../src/local/secretPrompt.js';
import { runSetup } from '../../src/local/setup.js';

vi.mock('../../src/local/providers.js', () => ({
  loadProviders: vi.fn(),
  setupProvider: vi.fn(async () => 0),
}));
vi.mock('../../src/local/oliveyoungMode.js', () => ({ setupOliveyoungMode: vi.fn(() => 0), loadOliveyoungMode: vi.fn() }));
vi.mock('../../src/local/setup.js', () => ({ runSetup: vi.fn(async () => 0) }));
vi.mock('../../src/local/secretPrompt.js', () => ({ askSetting: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it.each([
  [5, 'menu'],
  ['설정', 'menu'],
  ['setup', 'zyte'],
  ['daiso setup', 'zyte'],
  ['setup status', 'status'],
  ['setup naver', 'naver'],
  ['setup oliveyoung', 'oliveyoung'],
  ['daiso setup oliveyoung safari', 'oliveyoung safari'],
  ['setup oliveyoung direct', 'oliveyoung direct'],
  ['setup oliveyoung invalid-hidden', 'invalid'],
  ['setup unexpected', 'invalid'],
  ['setup zyte do-not-send', 'invalid'],
  ['setupHistory', undefined],
  [1, undefined],
] as const)('설정 명령을 다이소 자유 검색과 구분한다 %s', (input, expected) => {
  expect(settingsCommand(input)).toBe(expected);
});

it('검색 프롬프트를 닫고 설정한 뒤 새 프롬프트를 열어 조회 화면으로 돌아온다', async () => {
  let active = false;
  const choices = ['5', 'setup invalid-hidden', '0'];
  const createPrompt = vi.fn(() => {
    active = true;
    return {
      ask: async () => choices.shift()!,
      close: () => {
        active = false;
      },
    };
  });
  const setup = vi.fn(async () => {
    expect(active).toBe(false);
    return 0;
  });
  const fetchImpl = vi.fn();
  const writeOut = vi.fn();
  const writeErr = vi.fn();
  expect(
    await runInteractiveCli({ fetchImpl, writeOut, writeErr, createPrompt, openSettings: setup }),
  ).toBe(0);
  expect(setup.mock.calls).toEqual([['menu'], ['invalid']]);
  expect(active).toBe(false);
  expect(createPrompt).toHaveBeenCalledTimes(3);
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(JSON.stringify(writeOut.mock.calls)).not.toContain('invalid-hidden');
  expect(writeErr).not.toHaveBeenCalled();
});

it('상태만 확인하거나 설정을 취소하면 조회하지 않는다', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    vi.mocked(askSetting).mockResolvedValueOnce('');
    await openSettings('menu');
    await openSettings('status');
    expect(setupProvider).toHaveBeenCalledTimes(2);
    expect(setupProvider).toHaveBeenCalledWith('status');
    expect(runSetup).not.toHaveBeenCalled();
    vi.mocked(askSetting).mockResolvedValueOnce('1');
    await openSettings('menu');
    expect(runSetup).toHaveBeenCalledOnce();
    vi.mocked(askSetting).mockResolvedValueOnce('naver');
    await openSettings('menu');
    expect(setupProvider).toHaveBeenLastCalledWith('naver');
  } finally {
    log.mockRestore();
  }
});

it('메뉴에서 고친 설정을 다음 요청부터 불러오고 프로세스 환경에는 쓰지 않는다', async () => {
  vi.stubEnv('KAKAO_REST_API_KEY', undefined);
  const settings: NodeJS.ProcessEnv[] = [];
  vi.mocked(loadProviders).mockImplementation((_status, env) => {
    settings.push(env!);
    env!.KAKAO_REST_API_KEY = 'test-setting';
  });
  const request = createInteractiveCliFetch();
  await request('https://daiso.local.invalid/health');
  expect(settings).toHaveLength(0);
  await request('https://daiso.local.invalid/api/daiso/invalid');
  await request('https://daiso.local.invalid/api/daiso/invalid');
  expect(settings).toHaveLength(2);
  expect(settings[0]).not.toBe(settings[1]);
  expect(process.env.KAKAO_REST_API_KEY).toBeUndefined();
  vi.mocked(loadProviders).mockReset();
});

it('올리브영 조회 방식은 명시적으로 선택해야 바뀌며 취소 또는 잘못된 파일은 그대로 둔다', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const ask = vi.mocked(askSetting);
  const mode = vi.mocked(setupOliveyoungMode);
  try {
    ask.mockResolvedValueOnce('6').mockResolvedValueOnce('');
    expect(await openSettings('menu')).toBe(0);
    expect(mode.mock.calls).toEqual([[[]]]);
    ask.mockResolvedValueOnce('oliveyoung').mockResolvedValueOnce('Safari');
    expect(await openSettings('menu')).toBe(0);
    expect(mode).toHaveBeenLastCalledWith(['safari']);
    expect(await openSettings('oliveyoung direct')).toBe(0);
    expect(mode).toHaveBeenLastCalledWith(['direct']);
    expect(await openSettings('oliveyoung')).toBe(0);
    expect(mode).toHaveBeenLastCalledWith([]);
    mode.mockReturnValueOnce(1);
    ask.mockResolvedValueOnce('6');
    expect(await openSettings('menu')).toBe(1);
    expect(ask).toHaveBeenCalledTimes(5);
    expect(runSetup).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
