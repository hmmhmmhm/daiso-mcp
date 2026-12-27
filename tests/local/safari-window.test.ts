import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openOliveyoungWindow } from '../../src/local/safariWindow.js';

const calls = vi.hoisted(() => ({
  commands: [] as string[],
  brokenPipe: false,
  answers: [] as (string | Error)[],
}));
vi.mock('node:child_process', () => ({
  execFile: (
    path: string,
    args: string[],
    options: { timeout: number; maxBuffer: number },
    callback: (error: Error | undefined, output: string) => void,
  ) => {
    expect(path).toBe('/usr/bin/osascript');
    expect(args).toEqual(['-']);
    expect(options.timeout).toBeLessThanOrEqual(20000);
    expect(options.maxBuffer).toBe(2097152);
    const stdin = {
      on(event: string, handle: (error: Error) => void) {
        expect(event).toBe('error');
        if (calls.brokenPipe) handle(new Error('EPIPE private'));
        return stdin;
      },
      end(text: string) {
        calls.commands.push(text);
        const reply = calls.answers.shift();
        if (typeof reply === 'string') callback(undefined, reply);
        else callback(reply ?? new Error('없는 응답'), '');
      },
    };
    return { stdin };
  },
}));

const original = process.platform;
let home: string;
const files = () => readdirSync(join(home, '.config/daiso/safari'));
beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  calls.brokenPipe = false;
  calls.commands.length = 0;
  calls.answers.length = 0;
  home = mkdtempSync(join(tmpdir(), 'daiso-mac-'));
  vi.stubEnv('HOME', home);
});
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: original });
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

it('전용 창 ID, 단일 탭, 최소화, PID, 고정 주소를 검사한 뒤 닫힌 창의 기록만 지운다', async () => {
  calls.answers.push('81', '999', '', '결과\\n', '', 'closed', '81');
  const page = await openOliveyoungWindow(false);
  expect(page.url).toMatch(
    /^https:\/\/www\.oliveyoung\.co\.kr\/store\/store\/getStoreInfoMain\.do#daiso-/,
  );
  expect(files()).toHaveLength(1);
  expect(await page.evaluate('"안녕"', 300)).toBe('결과\\n');
  await page.close();
  expect(files()).toEqual([]);
  const [, start, navigate, query, unload, close] = calls.commands;
  expect(start).toContain('count of previousIDs');
  expect(start).toContain('make new document');
  expect(start).toContain('set allIDs to id of every window');
  expect(start).toContain('repeat with wid in allIDs');
  expect(navigate).toContain('about:blank#daiso-');
  expect(query).toContain('location.href');
  expect(query).toContain('do JavaScript');
  expect(close).toContain('close ownedWindow');
  expect(close).not.toContain('set miniaturized of ownedWindow to false');
  expect(close).toContain('count of tabs of ownedWindow');
  expect(close).toContain('if not (exists window id ownedID)');
  expect(close).toContain('about:blank#daiso-');
  for (const command of [navigate, query, unload, close]) {
    expect(command).toContain('window id 999');
    expect(command).toContain('count of tabs of ownedWindow');
    expect(command).toContain('miniaturized of ownedWindow');
    expect(command).toContain('current tab of ownedWindow');
    expect(command).toContain('pgrep -x Safari');
    if (command !== close) expect(command).toContain(page.url);
  }
});

it('macOS 외부와 불명확한 프로세스에서는 창을 만들지 않는다', async () => {
  Object.defineProperty(process, 'platform', { value: 'linux' });
  await expect(openOliveyoungWindow(false)).rejects.toThrow('macOS');
  expect(calls.commands).toHaveLength(0);
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  calls.answers.push('1\n2', new Error('비공개 원문'));
  await expect(openOliveyoungWindow(true)).rejects.toThrow('권한');
  await expect(openOliveyoungWindow(true)).rejects.toThrow('권한');
  expect(calls.commands.every((s) => !s.includes('make new'))).toBe(true);
});

it('다른 세션의 창 생성 잠금을 지우지 않고 창 한도에서도 중단한다', async () => {
  calls.answers.push('81', 'limit', '81');
  await expect(openOliveyoungWindow(true)).rejects.toThrow('창 한도');
  expect(files()).toEqual([]);
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(home, '.config/daiso/safari/creation.lock'));
  await expect(openOliveyoungWindow(true)).rejects.toThrow('생성 중');
  expect(files()).toEqual(['creation.lock']);
});

it.each([
  ['생성 도중 중단', [new Error('timeout')]],
  ['모호한 창 ID', ['invalid']],
  ['이동 실패', ['998', new Error('원문')]],
] as const)('%s 시에 소유 기록을 보존한다', async (_, replies) => {
  calls.answers.push('81', ...replies);
  await expect(openOliveyoungWindow(true)).rejects.toThrow('전용 창');
  expect(files()).toHaveLength(1);
  expect(calls.commands.join('')).not.toContain('close ownedWindow');
});

it.each([
  ['닫기 거절', [new Error('개인 원문')]],
  ['창이 남음', ['open', '81']],
  ['PID 변경', ['closed', '82']],
] as const)('%s 시에 자동 정리를 반복하지 않는다', async (_, replies) => {
  calls.answers.push('81', '992', '', '', ...replies);
  const page = await openOliveyoungWindow(true);
  expect(page.url).toContain('/store/main/getHotdealList.do#');
  await expect(page.close()).rejects.toThrow('전용 창');
  expect(calls.commands.filter((c) => c.includes('close ownedWindow'))).toHaveLength(1);
  expect(files()).toHaveLength(1);
});

it('즉시 사라지지 않은 빈 창은 이중 확인 뒤에도 ID가 남아 있으면 기록을 보존한다', async () => {
  calls.answers.push('81', '998', '', '', 'empty', 'empty', '81');
  const page = await openOliveyoungWindow(true);
  expect(await page.close()).toBe('empty');
  expect(files()).toHaveLength(1);
  expect(calls.commands.at(-2)).toContain('count of tabs of window id 998');
  expect(calls.commands.at(-2)).not.toContain('close ownedWindow');
  calls.answers.push('81', '997', '', '', 'empty', 'closed', '81');
  const next = await openOliveyoungWindow(true);
  expect(await next.close()).toBeUndefined();
  expect(files()).toHaveLength(1);
});

it('응답이 끊기면 새 창을 열지 않고 표시 페이지로만 소유권을 다시 확인한다', async () => {
  calls.answers.push('81', new Error('응답 중단'), '991', '', '', 'closed', '81');
  const page = await openOliveyoungWindow(false);
  await page.close();
  expect(calls.commands.filter((source) => source.includes('make new document'))).toHaveLength(1);
  expect(calls.commands[2]).toContain('set previousIDs to {}');
  expect(calls.commands[2]).toContain('about:blank#daiso-');
  expect(calls.commands[2]).toContain('if (count of foundIDs) is not 1 then error');
  expect(files()).toHaveLength(0);
});

it('자동화 시간 초과를 권한 오류와 구분한다', async () => {
  calls.answers.push(Object.assign(new Error('원문'), { killed: true }));
  await expect(openOliveyoungWindow(false)).rejects.toThrow('시간이 초과');
});

it('osascript 입력 파이프가 끊기면 출력 성공이 늦게 와도 창 생성 전에 중단한다', async () => {
  calls.brokenPipe = true;
  calls.answers.push('81');
  await expect(openOliveyoungWindow(false)).rejects.toThrow(/^Safari가 실행 중인지.*확인하세요\.$/);
  expect(calls.commands).toHaveLength(1);
});

it.each([
  [{ search: '라벨 &"#' }, 'result?query=' + encodeURIComponent('라벨 &"#')],
  [{ pickup: true as const }, 'pickup/find'],
] as const)('공개 검색 창의 입력을 주소에만 인코딩하고 복구 기록에 넣지 않는다', async (screen, path) => {
  calls.answers.push('81', '999', '', '', 'closed', '81');
  const page = await openOliveyoungWindow(screen);
  expect(page.url.startsWith('https://m.oliveyoung.co.kr/m/mtn/search/' + path + '#daiso-')).toBe(true);
  const evidence = readFileSync(join(home, '.config/daiso/safari', files()[0]), 'utf8');
  expect(JSON.parse(evidence)).toMatchObject({ windowId: '999', processId: '81' });
  expect(evidence).not.toContain('라벨');
  expect(evidence).not.toContain(path);
  await page.close();
  expect(files()).toEqual([]);
});
