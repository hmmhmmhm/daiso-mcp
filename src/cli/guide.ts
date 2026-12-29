/** 기존 명령 목록을 기준으로만 도움말을 찾습니다. 안내에서 명령을 대신 실행하지 않습니다. */
import { COMMAND_LIST, COMMAND_SUMMARY, type CommandName } from '../cliHelpDefinitions.js';

const retail = ['cu', 'gs25', 'emart24', 'seveneleven'];
const cinemas = ['cgv', 'lottecinema', 'megabox', 'dtryx'];
const prefixes = ['jp', 'oliveyoung', 'opinet', ...retail, ...cinemas];
const sections: Record<string, string[]> = {
  다이소: ['products', 'product', 'stores', 'inventory', 'display-location'],
  편의점: retail,
  영화: cinemas,
  연결: ['setup', 'health', 'mcp', 'claude', 'codex', 'url', 'version'],
};
const names = new Map([
  ['daiso', '다이소'],
  ['일본', 'jp'],
  ['씨유', 'cu'],
  ['이마트24', 'emart24'],
  ['세븐일레븐', 'seveneleven'],
  ['올리브영', 'oliveyoung'],
  ['오피넷', 'opinet'],
  ['영화관', '영화'],
  ['롯데시네마', 'lottecinema'],
  ['메가박스', 'megabox'],
  ['디트릭스', 'dtryx'],
  ['설정', '연결'],
]);

export function helpTopic(key: string): CommandName[] {
  const name = key.toLowerCase();
  const topic = names.get(name) ?? name;
  const match = Object.hasOwn(sections, topic) ? sections[topic] : [topic];
  return COMMAND_LIST.filter((cmd) =>
    match.some((group) => cmd === group || (prefixes.includes(group) && cmd.startsWith(group + '-'))),
  );
}

export function commandLine(command: CommandName): string {
  return '  ' + command.padEnd(25, ' ') + '  ' + COMMAND_SUMMARY[command];
}

export function topicLines(key: string): string[] {
  const commands = helpTopic(key);
  if (!commands.length) return [];
  const lines = [`[${key}] 관련 명령 ${commands.length}개`, ...commands.map(commandLine)];
  if (commands.some((cmd) => cmd.endsWith('-inventory'))) {
    lines.push('  수량 없이 상품과 문의할 지점을 따로 찾으려면 재고 명령의 --inquiry를 확인하세요.');
  }
  lines.push('  옵션과 예시 보기  daiso help ' + commands[0]);
  return lines;
}

// 다른 글자 한 개, 한 글자의 누락·추가, 이웃한 두 글자의 자리 바꿈만 허용합니다.
function oneEdit(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  let i = 0;
  while (i < left.length && left[i] === right[i]) i++;
  if (left.length !== right.length) {
    return left.length > right.length
      ? left.slice(i + 1) === right.slice(i)
      : right.slice(i + 1) === left.slice(i);
  }
  return left.slice(i + 1) === right.slice(i + 1)
    || (left[i] === right[i + 1] && left[i + 1] === right[i] && left.slice(i + 2) === right.slice(i + 2));
}

export function suggestName(raw: string, names: readonly string[] = COMMAND_LIST): string | undefined {
  if (!/^[a-zA-Z][a-zA-Z0-9-]{2,48}$/.test(raw)) return;
  const normalize = (value: string) => value.toLowerCase().replaceAll('-', '');
  const input = normalize(raw);
  const exact = names.find((name) => input === normalize(name));
  if (exact) return exact;
  const matches = names.filter((name) => oneEdit(input, normalize(name)));
  if (matches.length === 1) return matches[0];
}
