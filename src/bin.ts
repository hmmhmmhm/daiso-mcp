#!/usr/bin/env node

/**
 * npm bin 엔트리 포인트
 */

import { runCli } from './cli.js';
import { loadZyteKey } from './local/zyteKey.js';
import { loadProviders, setupProvider } from './local/providers.js';
import { runSetup } from './local/setup.js';

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'setup') {
    if (args.length === 2 && args[1] === '--help') return runCli(['help', 'setup']);
    if (args.length === 2) return setupProvider(args[1]);
    if (args.length > 1) {
      console.error('사용법: daiso setup');
      return 1;
    }
    return runSetup();
  }
  try {
    if (!['codex', 'claude', 'help', 'version', 'health', 'url'].includes(args[0])) loadProviders();
    const key = loadZyteKey();
    if (key) process.env.ZYTE_API_KEY = key;
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Zyte 키를 읽지 못했습니다.');
    return 1;
  }
  if (args.length === 0 && process.stdin.isTTY) {
    console.log('첫 설정 및 Zyte 연결 확인: daiso setup');
  }
  return runCli(args);
}

main().then((exitCode) => {
  process.exitCode = exitCode;
});
