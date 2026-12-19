/**
 * CLI 기본 의존성 생성
 */

import { packageVersion } from '../local/packageVersion.js';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { runInteractiveCli } from '../cliInteractive.js';
import type { CliDeps } from './types.js';
import { createLocalCliFetch } from './localFetch.js';
import { runLocalMcp } from '../local/mcp.js';

async function execCommand(command: string, args: string[]): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: false,
    });

    child.on('error', (error) => {
      reject(error);
    });

    child.on('close', (code) => {
      resolve(code ?? 1);
    });
  });
}

export function createDefaultDeps(): CliDeps {
  return {
    fetchImpl: createLocalCliFetch(),
    startMcp: runLocalMcp,
    mcpExecutable: { node: process.execPath, entrypoint: fileURLToPath(new URL('../bin.js', import.meta.url).href) },
    writeOut: (message: string) => {
      process.stdout.write(`${message}\n`);
    },
    writeErr: (message: string) => {
      process.stderr.write(`${message}\n`);
    },
    getVersion: packageVersion,
    nowIso: () => new Date().toISOString(),
    runCommand: execCommand,
    isInteractiveTerminal: () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
    runInteractive: runInteractiveCli,
  };
}
