import { createRelayLogger } from './logging.js';
import { observeRelay } from './observed.js';
/** 브라우저 없이 별도 프로세스로 디트릭스 중계를 실행합니다. */
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createFileQuota,
  assertSeparateQuotaDirectories,
  CONVENIENCE_QUOTA_LIMITS,
} from './quota.js';
import { createSevenSafariTransport } from './seven-safari.js';
import { createSevenSessionTransport } from './seven-session.js';
import { prepareSevenBrowserSession } from './seven-browser-session.js';
import { createConvenienceRelay } from './convenience.js';
import { createEmart24SessionTransport } from './emart24-session.js';
import { createGs25SessionTransport } from './gs25-session.js';
import { createJapanProductRelay } from './daiso-jp.js';
import { createCgvRelay } from './cgv.js';
import { createDtryxRelay } from './dtryx.js';
import { createRelayDrain } from './dtryx-drain.js';

// Allow 15 seconds for an admitted request and 45 for its Safari helper, with callback margin.
// The Dtryx LaunchAgent allows 80 seconds so unresolved work can be recorded before termination.
const shutdownDeadlineMs = 65000;

let logger: ReturnType<typeof createRelayLogger> | undefined;
async function main() {
  const token = process.env.DTRYX_RELAY_TOKEN;
  const stateDir = process.env.DTRYX_RELAY_STATE_DIR;
  const port = Number(process.env.DTRYX_RELAY_PORT || 4320);
  if (!token?.trim() || !stateDir || !Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Invalid relay configuration');
  }
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  logger = createRelayLogger(join(stateDir, 'logs'), { service: 'dtryx' });
  const log = logger;
  log.append({ stage: 'process', outcome: 'starting' });
  const takeQuota = await createFileQuota(join(stateDir, 'quota.json'));
  log.append({ stage: 'quota', outcome: 'snapshot', ...takeQuota.status() });
  const drain = createRelayDrain();
  let stopping = false;
  let sevenCleanupUncertain = false;
  let maintainAuthentication = async () => {};
  const heartbeat = setInterval(() => {
    log.append({ stage: 'process', outcome: 'heartbeat', ...takeQuota.status() });
    void drain.run(maintainAuthentication);
  }, 60000);
  heartbeat.unref();
  let convenience: ((request: Request) => Promise<Response>) | undefined;
  let convenienceLog: ReturnType<typeof createRelayLogger> | undefined;
  if (
    process.env.CONVENIENCE_RELAY_TOKEN !== undefined ||
    process.env.CONVENIENCE_RELAY_STATE_DIR !== undefined
  ) {
    const convenienceToken = process.env.CONVENIENCE_RELAY_TOKEN;
    const convenienceDir = process.env.CONVENIENCE_RELAY_STATE_DIR;
    if (!convenienceToken?.trim() || !convenienceDir)
      throw Error('Invalid convenience configuration');
    await mkdir(convenienceDir, { recursive: true, mode: 0o700 });
    await assertSeparateQuotaDirectories(stateDir, convenienceDir);
    convenienceLog = createRelayLogger(join(convenienceDir, 'logs'), { service: 'convenience' });
    const quota = await createFileQuota(
      join(convenienceDir, 'quota.json'),
      Date.now,
      CONVENIENCE_QUOTA_LIMITS,
    );
    const sessionFile = process.env.GS25_AUTH_SESSION_FILE?.trim();
    const session = sessionFile ? createGs25SessionTransport(sessionFile) : undefined;
    if (session) {
      maintainAuthentication = async () => {
        try {
          await session.prepare();
        } catch {
          convenienceLog!.append({
            stage: 'authentication',
            operation: 'gs25',
            outcome: session.status().loginRequired ? 'login-required' : 'refresh-failed',
          });
        }
      };
    }
    const sevenExecutable = process.env.SEVEN_BROWSER_EXECUTABLE?.trim();
    const sevenSession =
      process.env.SEVEN_RELAY_TRANSPORT === 'safari'
        ? createSevenSafariTransport(convenienceDir, {
            takeQuota: quota,
            onEvent: (outcome) =>
              convenienceLog!.append({ stage: 'session', operation: 'seven', outcome }),
            onCleanupUncertain: () => { sevenCleanupUncertain = true; },
          })
        : sevenExecutable
          ? createSevenSessionTransport({
              takeQuota: quota,
              prepare: () =>
                prepareSevenBrowserSession(
                  join(convenienceDir, 'seven-browser-owner.json'),
                  sevenExecutable,
                ),
              onEvent: (outcome) =>
                convenienceLog!.append({ stage: 'session', operation: 'seven', outcome }),
            })
          : undefined;
    const convenienceHandler = createConvenienceRelay(convenienceToken, {
      takeQuota: quota,
      onEvent: convenienceLog.append,
      gs25ApiKey: process.env.GS25_API_KEY,
      gs25Session: session,
      fetcher: createEmart24SessionTransport({ fetcher: sevenSession?.fetch, takeQuota: quota })
        .fetch,
    });
    convenience = observeRelay(async (request) => {
      const response = await convenienceHandler(request);
      if (response.ok && new URL(request.url).pathname === '/v1/convenience/health')
        return Response.json({
          ...(await response.json()),
          quota: quota.status(),
          logging: convenienceLog!.status(),
          authentication: session?.status(),
          sevenSession: sevenSession?.status(),
        });
      return response;
    }, convenienceLog.append);
  }
  const relay = createDtryxRelay(token, { takeQuota, onEvent: log.append });
  const dtryxHandler = observeRelay(async (request) => {
    const response = await relay(request);
    if (response.ok && new URL(request.url).pathname === '/v1/dtryx/health') {
      return Response.json({
        ...(await response.json()),
        quota: takeQuota.status(),
        logging: log.status(),
      });
    }
    return response;
  }, log.append);
  const cgvRelay = createCgvRelay(token, { takeQuota, onEvent: log.append });
  const cgvHandler = observeRelay(async (request) => {
    const response = await cgvRelay(request);
    if (response.ok && new URL(request.url).pathname === '/v1/cgv/health') {
      return Response.json({
        ...(await response.json()),
        quota: takeQuota.status(),
        logging: log.status(),
      });
    }
    return response;
  }, log.append);
  const japanRelay = createJapanProductRelay(token, { takeQuota, onEvent: log.append });
  const japanHandler = observeRelay(japanRelay, log.append);
  const handler = (request: Request) =>
    new URL(request.url).pathname.startsWith('/v1/convenience/')
      ? convenience
        ? convenience(request)
        : Promise.resolve(Response.json({ error: 'Not found' }, { status: 404 }))
      : ['/v1/dtryx/daiso-jp-product', '/v1/dtryx/daiso-jp-search'].includes(
            new URL(request.url).pathname,
          )
        ? japanHandler(request)
        : new URL(request.url).pathname.startsWith('/v1/cgv/')
          ? cgvHandler(request)
          : dtryxHandler(request);
  const server = createServer(async (req, res) => {
    if (stopping) {
      res.writeHead(503, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        Connection: 'close',
      });
      res.end('{"error":"Relay unavailable"}');
      return;
    }
    await drain.run(async () => {
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      try {
        const response = await handler(
          new Request(`http://127.0.0.1:${port}${req.url}`, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            signal: controller.signal,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req),
            duplex: 'half',
          } as RequestInit & { duplex: 'half' }),
        );
        const body = await response.text();
        if (res.destroyed) return;
        res.writeHead(response.status, {
          ...Object.fromEntries(response.headers),
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          Connection: 'close',
        });
        res.end(body);
      } catch {
        log.append({ stage: 'server', outcome: 'error', status: 500 });
        if (res.destroyed) return;
        res.writeHead(500, { Connection: 'close' });
        res.end('{"error":"Relay failure"}');
      }
    });
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.setTimeout(15000, (socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  console.log(`Dtryx relay ready on 127.0.0.1:${port}`);
  const close = async () => {
    if (stopping) return;
    stopping = true;
    clearInterval(heartbeat);
    log.append({ stage: 'process', outcome: 'stopping' });
    const closed = new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), shutdownDeadlineMs);
      });
      const drained = await Promise.race([
        Promise.all([closed, drain.wait()]).then(() => true),
        deadline,
      ]);
      if (!drained || sevenCleanupUncertain) {
        log.append({ stage: 'process', outcome: 'shutdown-uncertain' });
        process.exitCode = 1;
      } else {
        log.append({ stage: 'process', outcome: 'shutdown-drained' });
      }
    } catch {
      log.append({ stage: 'process', outcome: 'shutdown-uncertain' });
      process.exitCode = 1;
    } finally {
      clearTimeout(timer);
      await Promise.allSettled([log.flush(), convenienceLog?.flush()]);
    }
  };
  process.on('SIGTERM', close);
  process.on('SIGINT', close);
  void drain.run(maintainAuthentication);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(async () => {
    logger?.append({ stage: 'process', outcome: 'startup-failed' });
    await logger?.flush();
    console.error('디트릭스 릴레이 시작 실패: 토큰, 포트 및 상태 경로를 확인하세요.');
    process.exitCode = 1;
  });
}
