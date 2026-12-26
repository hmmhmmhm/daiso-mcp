/** 조회마다 분리된 Safari 창 하나를 쓰고, 같은 창의 읽기는 순서대로 처리합니다. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ServiceProvider } from '../core/interfaces.js';
import { createOliveyoungService } from '../services/oliveyoung/index.js';
import { isOliveyoungHtmlPath } from '../services/oliveyoung/htmlRoute.js';
import type { OliveyoungLocalRead } from '../services/oliveyoung/transport.js';
import { openOliveyoungWindow, type SafariWindow } from './safariWindow.js';
import { readOliveyoungPage, remaining } from './oliveyoungPage.js';

const budgetMs = 60000;

export async function withOliveyoungWindow<T>(
  run: (read: OliveyoungLocalRead) => T | Promise<T>,
): Promise<T> {
  let page: SafariWindow | undefined;
  let tail = Promise.resolve();
  const deadline = Date.now() + budgetMs;
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  let failure = '';
  const read: OliveyoungLocalRead = (path, body, timeout, signal) => {
    const end = Math.min(deadline, Date.now() + timeout);
    const abort = signal ? AbortSignal.any([signal, cancel.signal]) : cancel.signal;
    const pending = tail.then(async () => {
      remaining(end, abort);
      page ??= await openOliveyoungWindow(isOliveyoungHtmlPath(path));
      return readOliveyoungPage(page, path, body, end, abort);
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

/** 로컬 stdio 도구만 이 설정을 받습니다. 요청 인수로 브라우저를 켤 수 없습니다. */
export function createLocalOliveyoungService(): ServiceProvider {
  if (process.env.DAISO_OLIVEYOUNG_SAFARI !== '1') return createOliveyoungService();
  const active = new AsyncLocalStorage<OliveyoungLocalRead>();
  const service = createOliveyoungService({
    timeout: budgetMs,
    bypassCache: true,
    localRead: (...args) => active.getStore()!(...args),
  });
  return {
    metadata: service.metadata,
    getTools: () =>
      service.getTools().map((tool) => ({
        ...tool,
        handler: (args) => withOliveyoungWindow((read) => active.run(read, tool.handler, args)),
      })),
  };
}
