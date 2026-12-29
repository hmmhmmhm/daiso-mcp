#!/usr/bin/env node

/**
 * daiso CLI 엔트리
 *
 * 로컬 CLI 명령과 선택형 stdio MCP 서버를 실행합니다.
 */

import path from 'node:path';
import { handleJapanSearch, handleJapanProduct } from './cli/commands/daisoJp.js';
import { fileURLToPath } from 'node:url';
import { printHelp, printCommandHelp } from './cliHelp.js';
import { suggestName } from './cli/guide.js';
import { createDefaultDeps } from './cli/deps.js';
import type { CliDeps } from './cli/types.js';
import { DEFAULT_BASE_URL, DEFAULT_MCP_URL } from './cli/constants.js';
import { handleInquiry, inquiryCommand } from './cli/commands/inquiry.js';
import { parseCliArgs } from './cli/args.js';
import { jsonCommandError, safeMessage } from './cli/apiFailure.js';
import { validateCommandOptions, type CliOptionCommand } from './cli/commandOptions.js';
import {
  handleGet,
  handleProducts,
  handleProduct,
  handleStores,
  handleInventory,
  handleDisplayLocation,
} from './cli/commands/daiso.js';
import {
  handleCuStores,
  handleCuInventory,
  handleEmart24Stores,
  handleEmart24Products,
  handleEmart24Inventory,
  handleCompareProducts,
  handlePlaces,
  handleGs25Stores,
  handleGs25Products,
  handleGs25Inventory,
  handleSevenElevenProducts,
  handleSevenElevenStores,
  handleSevenElevenInventory,
  handleSevenElevenPopwords,
  handleSevenElevenCatalog,
} from './cli/commands/convenience.js';
import {
  handleDtryxCinemas,
  handleDtryxMovies,
  handleDtryxSeats,
  handleCgvTheaters,
  handleCgvMovies,
  handleCgvTimetable,
  handleLottecinemaTheaters,
  handleLottecinemaMovies,
  handleLottecinemaSeats,
  handleMegaboxTheaters,
  handleMegaboxMovies,
  handleMegaboxSeats,
} from './cli/commands/cinema.js';

import { handleOliveyoung, isOliveyoungCommand } from './cli/commands/oliveyoung.js';
import { handleOpinetAverage, handleOpinetLowest, handleOpinetAround, handleOpinetStation } from './cli/commands/opinet.js';

export type { CliDeps } from './cli/types.js';
export type { InteractiveCliDeps } from './cliInteractive.js';

/** Quote a command argument for POSIX shells without interpreting its contents. */
function quotePosixArgument(value: string): string {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

function rejectTopLevelUnknownOptions(
  options: string[],
  command: CliOptionCommand,
  deps: CliDeps,
): boolean {
  const parsed = parseCliArgs(options);
  return validateCommandOptions(command, parsed.options, deps.writeErr);
}

export async function runCli(argv: string[], deps?: Partial<CliDeps>): Promise<number> {
  const resolvedDeps = {
    ...createDefaultDeps(),
    ...deps,
  } satisfies CliDeps;

  if (parseCliArgs(argv).options.json !== 'true') return dispatchCli(argv, resolvedDeps);
  const errors: string[] = [];
  const code = await dispatchCli(argv, { ...resolvedDeps, writeErr: (line) => errors.push(line) });
  if (errors.length) resolvedDeps.writeErr(jsonCommandError(errors));
  return code;
}

async function dispatchCli(argv: string[], resolvedDeps: CliDeps): Promise<number> {
  const nonInteractive = argv.includes('--non-interactive');
  const normalizedArgv = argv.filter((arg) => arg !== '--non-interactive');
  const [command, ...options] = normalizedArgv;

  // 지원이 종료된 명령은 도움말 옵션에도 기존 오류와 종료 코드를 유지합니다.
  if (command === 'lottemart-stores' || command === 'lottemart-products') {
    resolvedDeps.writeErr('롯데마트 서비스 지원이 종료되었습니다.');
    return 1;
  }

  // 안내 요청이 상품 검색이나 --exec 등 부수 효과가 있는 동작보다 우선합니다.
  if (command && !['help', '-h', '--help'].includes(command) &&
      (options.includes('-h') || options.includes('--help'))) {
    return printCommandHelp(command, resolvedDeps.writeOut, resolvedDeps.writeErr);
  }

  if (command === 'mcp') {
    if (options.length > 0 && (options.length !== 1 || options[0] !== '--stdio')) {
      resolvedDeps.writeErr('사용법: daiso mcp [--stdio]');
      return 1;
    }
    try {
      await resolvedDeps.startMcp();
      return 0;
    } catch {
      resolvedDeps.writeErr('로컬 MCP 서버를 시작하지 못했습니다.');
      return 1;
    }
  }

  if (!command) {
    if (!nonInteractive && resolvedDeps.isInteractiveTerminal()) {
      return await resolvedDeps.runInteractive({
        fetchImpl: resolvedDeps.fetchImpl,
        writeOut: resolvedDeps.writeOut,
        writeErr: resolvedDeps.writeErr,
      });
    }

    printHelp(resolvedDeps.writeOut);
    return 0;
  }

  if (command === 'help' || command === '--help' || command === '-h') {
    const maybeCommand = options.find((value) => value !== '--help' && value !== '-h');
    if (maybeCommand) {
      return printCommandHelp(maybeCommand, resolvedDeps.writeOut, resolvedDeps.writeErr);
    }

    printHelp(resolvedDeps.writeOut);
    return 0;
  }

  if (command === 'version' || command === '--version' || command === '-v') {
    if (rejectTopLevelUnknownOptions(options, 'version', resolvedDeps)) {
      return 1;
    }
    resolvedDeps.writeOut(resolvedDeps.getVersion());
    return 0;
  }

  if (command === 'url') {
    if (rejectTopLevelUnknownOptions(options, 'url', resolvedDeps)) {
      return 1;
    }
    resolvedDeps.writeOut('로컬 MCP: daiso mcp --stdio (서버 URL 없음)');
    return 0;
  }

  if (command === 'health') {
    if (rejectTopLevelUnknownOptions(options, 'health', resolvedDeps)) {
      return 1;
    }
    try {
      const response = await resolvedDeps.fetchImpl(`${DEFAULT_BASE_URL}/health`);
      if (!response.ok) {
        resolvedDeps.writeErr(`서버 상태 확인 실패: HTTP ${response.status}`);
        return 1;
      }

      const payload = (await response.json()) as { status?: string; mode?: string; upstreamChecked?: boolean };
      resolvedDeps.writeOut(
        JSON.stringify(
          {
            status: payload.status ?? 'unknown',
            ...(payload.mode === 'local'
              ? { mode: 'local', upstreamChecked: false }
              : { endpoint: DEFAULT_MCP_URL }),
            checkedAt: resolvedDeps.nowIso(),
          },
          null,
          2,
        ),
      );
      return 0;
    } catch (error) {
      const message = safeMessage(error instanceof Error ? error.message : String(error));
      resolvedDeps.writeErr(`서버 상태 확인 중 오류 발생: ${message}`);
      return 1;
    }
  }

  if (command === 'claude' || command === 'codex') {
    if (rejectTopLevelUnknownOptions(options, command, resolvedDeps)) {
      return 1;
    }
    if (options.length && (options.length !== 1 || options[0] !== '--exec')) {
      resolvedDeps.writeErr(`사용법: daiso ${command} [--exec]`);
      return 1;
    }
    const cliArgs = ['mcp', 'add', ...(command === 'claude' ? ['--transport', 'stdio'] : []), 'daiso-local', '--', resolvedDeps.mcpExecutable.node, resolvedDeps.mcpExecutable.entrypoint, 'mcp', '--stdio'];

    if (options.includes('--exec')) {
      try {
        return await resolvedDeps.runCommand(command, cliArgs);
      } catch (error) {
        const message = safeMessage(error instanceof Error ? error.message : String(error));
        resolvedDeps.writeErr(`${command === 'claude' ? 'Claude' : 'Codex'} CLI 실행 실패: ${message}`);
        return 1;
      }
    }

    resolvedDeps.writeOut([command, ...cliArgs].map(quotePosixArgument).join(' '));
    return 0;
  }

  if (inquiryCommand(command) && options.some((arg) => arg === '--inquiry' || arg.startsWith('--inquiry=')))
    return handleInquiry(command, options, resolvedDeps);
  if (command === 'jp-products' || command === 'jp-stores') return await handleJapanSearch(command, options, resolvedDeps);
  if (command === 'jp-product') return await handleJapanProduct(options, resolvedDeps);
  if (command === 'get') return await handleGet(options, resolvedDeps);
  if (command === 'products') return await handleProducts(options, resolvedDeps);
  if (command === 'product') return await handleProduct(options, resolvedDeps);
  if (command === 'stores') return await handleStores(options, resolvedDeps);
  if (command === 'inventory') return await handleInventory(options, resolvedDeps);
  if (command === 'display-location') return await handleDisplayLocation(options, resolvedDeps);
  if (command === 'compare') return await handleCompareProducts(options, resolvedDeps);
  if (isOliveyoungCommand(command)) return await handleOliveyoung(command, options, resolvedDeps);
  if (command === 'opinet-average') return await handleOpinetAverage(options, resolvedDeps);
  if (command === 'opinet-lowest') return await handleOpinetLowest(options, resolvedDeps);
  if (command === 'opinet-around') return await handleOpinetAround(options, resolvedDeps);
  if (command === 'opinet-station') return await handleOpinetStation(options, resolvedDeps);
  if (command === 'places') return await handlePlaces(options, resolvedDeps);
  if (command === 'cu-stores') return await handleCuStores(options, resolvedDeps);
  if (command === 'cu-inventory') return await handleCuInventory(options, resolvedDeps);
  if (command === 'dtryx-cinemas') return await handleDtryxCinemas(options, resolvedDeps);
  if (command === 'dtryx-movies') return await handleDtryxMovies(options, resolvedDeps);
  if (command === 'dtryx-seats') return await handleDtryxSeats(options, resolvedDeps);
  if (command === 'cgv-theaters') return await handleCgvTheaters(options, resolvedDeps);
  if (command === 'cgv-movies') return await handleCgvMovies(options, resolvedDeps);
  if (command === 'cgv-timetable') return await handleCgvTimetable(options, resolvedDeps);
  if (command === 'lottecinema-theaters')
    return await handleLottecinemaTheaters(options, resolvedDeps);
  if (command === 'lottecinema-movies') return await handleLottecinemaMovies(options, resolvedDeps);
  if (command === 'lottecinema-seats') return await handleLottecinemaSeats(options, resolvedDeps);
  if (command === 'megabox-theaters')
    return await handleMegaboxTheaters(options, resolvedDeps);
  if (command === 'megabox-movies') return await handleMegaboxMovies(options, resolvedDeps);
  if (command === 'megabox-seats') return await handleMegaboxSeats(options, resolvedDeps);
  if (command === 'emart24-stores') return await handleEmart24Stores(options, resolvedDeps);
  if (command === 'emart24-products') return await handleEmart24Products(options, resolvedDeps);
  if (command === 'emart24-inventory') return await handleEmart24Inventory(options, resolvedDeps);
  if (command === 'gs25-stores') return await handleGs25Stores(options, resolvedDeps);
  if (command === 'gs25-products') return await handleGs25Products(options, resolvedDeps);
  if (command === 'gs25-inventory') return await handleGs25Inventory(options, resolvedDeps);
  if (command === 'seveneleven-products')
    return await handleSevenElevenProducts(options, resolvedDeps);
  if (command === 'seveneleven-stores') return await handleSevenElevenStores(options, resolvedDeps);
  if (command === 'seveneleven-inventory')
    return await handleSevenElevenInventory(options, resolvedDeps);
  if (command === 'seveneleven-popwords')
    return await handleSevenElevenPopwords(options, resolvedDeps);
  if (command === 'seveneleven-catalog')
    return await handleSevenElevenCatalog(options, resolvedDeps);

  resolvedDeps.writeErr(`알 수 없는 명령어: ${safeMessage(command)}`);
  const suggestion = suggestName(command);
  if (command === 'search') {
    const query = options[0] && /^[가-힣a-zA-Z0-9]{1,30}$/.test(options[0]) ? safeMessage(options[0]) : '<검색어>';
    resolvedDeps.writeErr(`혹시 찾으신 명령: daiso products ${query}`);
  } else if (suggestion) {
    resolvedDeps.writeErr(`혹시 찾으신 명령: daiso ${suggestion}`);
  }
  resolvedDeps.writeErr('도움말: daiso help' + (suggestion ? ' ' + suggestion : ''));
  return 1;
}

export function isDirectExecution(
  entryPath: string | undefined = process.argv[1],
  moduleUrl: string = import.meta.url,
): boolean {
  if (!entryPath) {
    return false;
  }

  return path.resolve(entryPath) === fileURLToPath(moduleUrl);
}

/* c8 ignore start */
if (isDirectExecution()) {
  runCli(process.argv.slice(2)).then((exitCode) => {
    process.exitCode = exitCode;
  });
}
/* c8 ignore stop */
