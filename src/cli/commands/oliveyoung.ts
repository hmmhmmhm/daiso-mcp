/** 매장·상품·재고·오특을 기존 로컬 API와 동일한 입력으로 호출합니다. */
import { validKoreanCoordinates } from '../../utils/geocode.js';
import type { CliDeps } from '../types.js';
import { runApiCommand, type ParsedApiCommand } from './apiCommand.js';

const commands = {
  'oliveyoung-products': 'products',
  'oliveyoung-stores': 'stores',
  'oliveyoung-inventory': 'inventory',
  'oliveyoung-today-deals': 'today-deals',
} as const;

type Command = keyof typeof commands;
export function isOliveyoungCommand(command: string): command is Command {
  return Object.hasOwn(commands, command);
}

function configure(command: Command, { positionals, options }: ParsedApiCommand): string | null {
  const text = positionals.join(' ').trim();
  if (text && options.keyword !== undefined) return '검색어를 한 번만 입력하세요.';
  if (text && command === 'oliveyoung-today-deals')
    return '오특 조회에는 검색어를 입력하지 마세요.';
  if (text) options.keyword = text;
  if (
    ['oliveyoung-products', 'oliveyoung-inventory'].includes(command) &&
    !options.keyword?.trim()
  ) {
    return `상품 검색어를 입력하세요. 예) daiso ${command} 선크림`;
  }
  for (const field of ['keyword', 'storeKeyword', 'sort']) {
    if (options[field] === 'true' && !(field === 'keyword' && text))
      return `--${field} 값을 입력하세요.`;
  }
  if (options.lat !== undefined || options.lng !== undefined) {
    if (
      ![options.lat, options.lng].every((v) => /^\d+(?:\.\d+)?$/.test(v)) ||
      !validKoreanCoordinates(Number(options.lat), Number(options.lng))
    )
      return '국내 위도와 경도를 함께 입력하세요. 예) --lat 37.4979 --lng 127.0276';
  }
  for (const field of [
    'limit',
    'page',
    'pageIdx',
    'size',
    'storeLimit',
    'stockCheckLimit',
    'timeoutMs',
  ]) {
    const raw = options[field];
    if (raw === undefined) continue;
    const min = field === 'stockCheckLimit' || field === 'storeLimit' ? 0 : 1;
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < min)
      return `--${field} 값은 ${min} 이상의 정수로 입력하세요.`;
    if (field === 'stockCheckLimit' && Number(raw) > 5)
      return '매장 재고는 한 번에 최대 5개 상품까지 확인합니다.';
  }
  if (options.includeSoldOut !== undefined && !['true', 'false'].includes(options.includeSoldOut))
    return '--includeSoldOut 값은 true 또는 false로 입력하세요.';
  return null;
}

export function handleOliveyoung(command: Command, options: string[], deps: CliDeps) {
  return runApiCommand({
    command,
    options,
    deps,
    path: '/api/oliveyoung/' + commands[command],
    configure: (args) => configure(command, args),
  });
}
