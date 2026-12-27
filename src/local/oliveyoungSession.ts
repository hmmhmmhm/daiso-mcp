/** 창은 첫 읽기에만 열고, 실패·중단 시에도 대기 중인 읽기가 끝나면 회수합니다. */
import { openOliveyoungWindow, type SafariWindow, type OliveyoungScreen } from './safariWindow.js';
import { isOliveyoungHtmlPath } from '../services/oliveyoung/htmlRoute.js';
import type { OliveyoungLocalRead } from '../services/oliveyoung/transport.js';
import { readOliveyoungPage, remaining } from './oliveyoungPage.js';

export const budgetMs = 60000;

type ScreenReader = <T>(
  screen: OliveyoungScreen,
  timeout: number,
  signal: AbortSignal | undefined,
  action: (page: SafariWindow, deadline: number, signal: AbortSignal) => Promise<T>,
) => Promise<T>;

export async function runInSafari<T>(run: (read: ScreenReader) => T | Promise<T>): Promise<T> {
  let page: SafariWindow | undefined;
  let tail = Promise.resolve();
  const deadline = Date.now() + budgetMs;
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  let failure = '';
  const read: ScreenReader = (screen, timeout, signal, action) => {
    const end = Math.min(deadline, Date.now() + timeout);
    const abort = signal ? AbortSignal.any([signal, cancel.signal]) : cancel.signal;
    const pending = tail.then(async () => {
      remaining(end, abort);
      page ??= await openOliveyoungWindow(screen);
      return action(page, end, abort);
    });
    // 한 요청이 실패하면 나머지 요청을 중단하고 실행 중인 창 작업을 기다립니다.
    tail = pending.then(
      () => undefined,
      (error) => {
        if (error instanceof Error && !failure) failure = error.message;
        stop();
      },
    );
    return pending;
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    // Hono는 조회 실패를 응답 객체로 반환하고, MCP는 예외로 전달할 수 있습니다.
    const [result] = await Promise.allSettled([Promise.resolve().then(() => run(read))]);
    stop();
    await tail;
    try {
      if ((await page?.close()) === 'empty') {
        const warning =
          'Safari 창 종료 확인 실패. 전용 탭 0개를 확인했고 창 기록은 ~/.config/daiso/safari에 보존했습니다.';
        if (failure) throw new Error(warning);
        console.error(warning);
      }
    } catch (error) {
      if (!failure || !(error instanceof Error)) throw error;
      throw new Error(failure + ' ' + error.message, { cause: error });
    }
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

export function withOliveyoungWindow<T>(
  run: (read: OliveyoungLocalRead) => T | Promise<T>,
): Promise<T> {
  return runInSafari((read) =>
    run((path, body, timeout, signal) =>
      read(isOliveyoungHtmlPath(path), timeout, signal, (page, deadline, abort) =>
        readOliveyoungPage(page, path, body, deadline, abort),
      ),
    ),
  );
}
