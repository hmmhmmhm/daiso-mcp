/** 로컬 조회 한 건이 만든 최소화 창만 관리합니다. 외부 명령, URL, 탭 ID를 받지 않습니다. */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writePrivateText } from './privateFile.js';
import { zyteKeyPath } from './zyteKey.js';
import { OLIVEYOUNG_API } from '../services/oliveyoung/api.js';

const blocked =
  'Safari가 실행 중인지, macOS 자동화 및 Apple 이벤트의 JavaScript 실행 권한이 있는지 확인하세요.';
const uncertain =
  'Safari 전용 창을 확인하지 못했습니다. 다른 창은 닫지 마세요. ~/.config/daiso/safari의 기록을 확인하세요.';

/** 검색어나 응답을 프로세스 인수와 진단 메시지에 남기지 않습니다. */
function apple(source: string, timeout = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    const fail = (error: { killed?: boolean }) =>
      reject(new Error(error.killed ? 'Safari 자동화 응답 시간이 초과됐습니다.' : blocked));
    const child = execFile(
      '/usr/bin/osascript',
      ['-'],
      { timeout, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' },
      (error, output) => (error ? fail(error) : resolve(output.trim())),
    );
    child.stdin!.on('error', () => fail({})).end(source);
  });
}

const pid = 'do shell script "/usr/bin/pgrep -x Safari"';
// 생성 전에 있던 창은 조회 대상에서 제외합니다. 생성 응답이 끊겨도 두 번째 창을 만들지 않습니다.
function locate(marker: string, processId: string, create: boolean) {
  const init = create
    ? `
  set previousIDs to id of every window
  if (count of previousIDs) ≥ 12 then return "limit"
  make new document with properties {URL:"${marker}"}`
    : 'set previousIDs to {}';
  return `
if (${pid}) is not "${processId}" then error
tell application "Safari"
  ${init}
  set foundIDs to {}
  set allIDs to id of every window
  repeat with wid in allIDs
    set candidateID to contents of wid
    if previousIDs does not contain candidateID then
      set candidate to window id candidateID
      if (count of tabs of candidate) is 1 then
        considering case
          if (URL of current tab of candidate) is "${marker}" then set end of foundIDs to candidateID
        end considering
      end if
    end if
  end repeat
  if (count of foundIDs) is not 1 then error
  set ownedID to item 1 of foundIDs
  set targetWindow to window id ownedID
  if (count of tabs of targetWindow) is not 1 then error
  if (URL of current tab of targetWindow) is not "${marker}" then error
  set miniaturized of targetWindow to true
  repeat 25 times
    if miniaturized of targetWindow is true then return ownedID as text
    delay 0.1
  end repeat
  error
end tell`;
}

function owned(processId: string, windowId: string, url: string, command: string): string {
  return `
if (${pid}) is not "${processId}" then error
tell application "Safari"
  set ownedWindow to window id ${windowId}
  if (count of tabs of ownedWindow) is not 1 then error
  if (miniaturized of ownedWindow) is not true then error
  considering case
    if (URL of current tab of ownedWindow) is not "${url}" then error
  end considering
  ${command}
end tell`;
}

// Safari가 문서 종료 후에도 빈 창 ID를 보유하면 종료 확인 실패로 별도 기록합니다.
// 이 경우에도 단일 탭이 닫힌 사실은 새 Apple 이벤트로 한 번 더 검증합니다.
const closeWindow = `close ownedWindow
  repeat 12 times
    if not (exists window id ownedID) then return "closed"
    delay 0.1
  end repeat
  if (count of tabs of ownedWindow) is not 0 then error
  if visible of ownedWindow is not false then error
  return "empty"`;

const confirmEmpty = (id: string) => `tell application "Safari"
  if not (exists window id ${id}) then return "closed"
  if (count of tabs of window id ${id}) is not 0 then error
  if visible of window id ${id} is not false then error
  return "empty"
end tell`;

/** 조회 중에는 전용 창의 고정 주소와 검사된 읽기만 사용합니다. */
export interface SafariWindow {
  readonly url: string;
  evaluate: (expression: string, timeout: number) => Promise<string>;
  close: () => Promise<void | 'empty'>;
}

export type OliveyoungScreen = boolean | { search: string } | { pickup: true };

function screenUrl(screen: OliveyoungScreen) {
  if (typeof screen === 'boolean')
    return OLIVEYOUNG_API.BASE_URL + (screen ? OLIVEYOUNG_API.TODAY_DEALS_PAGE_PATH : '/store/store/getStoreInfoMain.do');
  const root = 'https://m.oliveyoung.co.kr/m/mtn/search/';
  return 'search' in screen ? root + 'result?query=' + encodeURIComponent(screen.search) : root + 'pickup/find';
}

export async function openOliveyoungWindow(screen: OliveyoungScreen): Promise<SafariWindow> {
  if (process.platform !== 'darwin')
    throw new Error('올리브영 Safari 조회는 macOS에서 지원합니다.');
  const folder = join(dirname(zyteKeyPath()), 'safari');
  const token = randomUUID();
  const marker = 'about:blank#daiso-' + token;
  const url = screenUrl(screen) + '#daiso-' + token;
  const record = join(folder, token + '.json');
  const lock = join(folder, 'creation.lock');
  const processId = await apple(pid);
  if (!/^[1-9]\d*$/.test(processId)) throw new Error(blocked);
  // 공개 검색 화면은 주소에 검색어가 있으므로 복구용 파일에는 주소를 기록하지 않습니다.
  const evidence = { processId, marker, url: typeof screen === 'boolean' ? url : undefined, owner: process.pid };
  writePrivateText(record, JSON.stringify(evidence));
  let windowId: string;
  try {
    mkdirSync(lock, { mode: 0o700 });
  } catch {
    unlinkSync(record);
    throw new Error('Safari 창 생성 중입니다. 잠시 후 다시 시도하세요.');
  }
  try {
    try {
      windowId = await apple(locate(marker, processId, true), 20000);
    } catch {
      // 응답 유실 시 잠금 안에서 동일 PID와 단일 표시 탭을 한 번 더 확인합니다.
      windowId = await apple(locate(marker, processId, false)).catch(() => {
        throw new Error(uncertain);
      });
    }
    if (windowId === 'limit') {
      unlinkSync(record);
      throw new Error('Safari 창 한도에 도달했습니다. 사용하지 않는 창을 정리하세요.');
    }
    if (!/^[1-9]\d*$/.test(windowId)) throw new Error(uncertain);
    writePrivateText(record, JSON.stringify({ ...evidence, windowId }));
  } finally {
    rmdirSync(lock);
  }

  const run = (expected: string, action: string, timeout?: number) =>
    apple(owned(processId, windowId, expected, action), timeout);
  const close = async (): Promise<void | 'empty'> => {
    try {
      // 조회 문서를 먼저 내리고 자신의 빈 표시 페이지에서만 창을 닫습니다.
      await run(url, `set URL of current tab of ownedWindow to "${marker}"`);
      const result = await run(marker, `set ownedID to id of ownedWindow\n${closeWindow}`);
      const final = result === 'empty' ? await apple(confirmEmpty(windowId)) : result;
      if ((await apple(pid)) !== processId) throw Error();
      if (final === 'empty') {
        writePrivateText(
          record,
          JSON.stringify({ ...evidence, windowId, state: 'close-unconfirmed', tabs: 0 }),
        );
        return 'empty';
      }
      if (final !== 'closed') throw Error();
      unlinkSync(record);
    } catch {
      // PID, 창, 탭, URL 중 하나라도 불확실하면 재시도하거나 기록을 지우지 않습니다.
      throw new Error(uncertain);
    }
  };
  try {
    await run(marker, `set URL of current tab of ownedWindow to "${url}"`);
  } catch {
    throw new Error(uncertain);
  }
  return {
    url,
    evaluate(expression, timeout) {
      // 대상 페이지로 이동하기 직전/직후의 문서 전환도 페이지 안에서 다시 확인합니다.
      const code = `location.href === "${url}" ? (${expression}) : "waiting"`;
      const literal = JSON.stringify(code.replace(/\r?\n/g, ' '));
      return run(
        url,
        `return do JavaScript ${literal} in current tab of ownedWindow`,
        Math.min(timeout, 15000),
      );
    },
    close,
  };
}
