#!/usr/bin/env node

/**
 * npm bin 엔트리 포인트
 */

import { runCli } from './cli.js';
import { setLocalSearchKeyLoader } from './services/daiso/client.js';
import { loadZyteKey } from './local/zyteKey.js';
import { loadProviders, setupProvider } from './local/providers.js';
import { loadOliveyoungMode, setupOliveyoungMode } from './local/oliveyoungMode.js';

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'setup') {
    if (args[1] === 'help' || args.includes('-h') || args.includes('--help')) {
      return runCli(['help', 'setup']);
    }
    if (args.length === 3 && args[1] === 'status' && args[2] === '--json') return setupProvider('status', true);
    if (args[1] === 'oliveyoung') return setupOliveyoungMode(args.slice(2));
    if (args.length === 1 || (args.length === 2 && args[1] === 'zyte')) {
      const { runSetup } = await import('./local/setup.js');
      return runSetup();
    }
    if (args.length === 2) return setupProvider(args[1]);
    console.error('사용법: daiso setup [status|zyte|kakao|naver|opinet|gs25|oliveyoung]');
    return 1;
  }
  const infoOnly = ['codex', 'claude', 'help', 'version', '--version', '-v', 'health', 'url'].includes(args[0])
    || args.includes('--help') || args.includes('-h');
  if (!infoOnly) {
    if (args.length) {
      loadProviders();
      loadOliveyoungMode();
    }
    setLocalSearchKeyLoader(loadZyteKey);
  }
  if (args.length === 0 && process.stdin.isTTY && process.stdout.isTTY) {
    const { createInteractiveCliFetch } = await import('./cli/localFetch.js');
    console.log('처음이라면 5번에서 설정 상태를 확인하세요. Zyte 키 없이도 시작할 수 있습니다.');
    return runCli(args, { fetchImpl: createInteractiveCliFetch() });
  }
  return runCli(args);
}

// head 등 파이프의 수신자가 먼저 정상 종료해도 스택 추적을 출력하지 않습니다.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EPIPE') throw error;
});

main().then((exitCode) => {
  process.exitCode = exitCode;
});
