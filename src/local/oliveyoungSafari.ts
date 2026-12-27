/** 조회마다 분리된 Safari 창 하나를 쓰고, 같은 창의 읽기는 순서대로 처리합니다. */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { ServiceProvider } from '../core/interfaces.js';
import { createOliveyoungService } from '../services/oliveyoung/index.js';
import { isOliveyoungHtmlPath } from '../services/oliveyoung/htmlRoute.js';
import type { OliveyoungLocalRead } from '../services/oliveyoung/transport.js';
import { withOliveyoungListings } from './oliveyoungListings.js';
import { runInSafari, budgetMs } from './oliveyoungSession.js';
import { readOliveyoungPage } from './oliveyoungPage.js';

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

/** 로컬 stdio 도구만 이 설정을 받습니다. 요청 인수로 브라우저를 켤 수 없습니다. */
export function createLocalOliveyoungService(): ServiceProvider {
  const enabled = process.env.DAISO_OLIVEYOUNG_SAFARI === '1';
  const active = new AsyncLocalStorage<OliveyoungLocalRead>();
  const service = createOliveyoungService(
    enabled
      ? {
          timeout: budgetMs,
          bypassCache: true,
          localRead: (...args) => active.getStore()!(...args),
        }
      : {},
  );
  return {
    metadata: service.metadata,
    getTools: () =>
      service.getTools().map((tool) =>
        withOliveyoungListings(
          enabled
            ? {
                ...tool,
                handler: (args) =>
                  withOliveyoungWindow((read) => active.run(read, tool.handler, args)),
              }
            : tool,
          enabled,
        ),
      ),
  };
}
