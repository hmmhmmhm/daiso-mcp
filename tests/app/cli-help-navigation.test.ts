/** 사용자 입력이 조회·등록·설정으로 잘못 연결되지 않도록 도움말과 오타 처리를 확인합니다. */
import { expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';
import { COMMAND_LIST } from '../../src/cliHelpDefinitions.js';
import { helpTopic, suggestName } from '../../src/cli/guide.js';

async function read(args: string[], status = 0) {
  const out: string[] = [];
  const errors: string[] = [];
  const action = vi.fn();
  expect(await runCli(args, {
    writeOut: (line) => out.push(line),
    writeErr: (line) => errors.push(line),
    fetchImpl: action,
    startMcp: action,
    runCommand: action,
    runInteractive: action,
  })).toBe(status);
  expect(action).not.toHaveBeenCalled();
  if (!status) expect(errors).toEqual([]);
  else expect(out).toEqual([]);
  return (status ? errors : out).join('\n');
}

it('전체 명령의 -h와 --help가 항상 같은 도움말을 표시한다', async () => {
  for (const key of COMMAND_LIST) {
    const out = await read([key, '-h']);
    expect(out, key).toBe(await read([key, '--help']));
    expect(out, key).toContain('daiso');
    if (key !== 'help') expect(out, key).toBe(await read(['help', key]));
  }
  for (const key of ['claude', 'codex']) {
    expect(await read([key, '--exec', '-h'])).toContain('등록');
  }
  expect(await read(['seveneleven-stores', '강남', '--source', 'zyte', '-h'])).toContain('--source');
  expect(await read(['setup', 'zyte', '-h'])).toContain('선택 사항');
  expect(await read(['cu-inventory', '--inquiry', '-h'])).toContain('--category');
  expect(await read(['cu-inventory', '--inquiry', '--help=true'])).toBe(
    await read(['help', 'cu-inventory']),
  );
  expect(await read(['help', '--help'])).toContain('키 없이');
});

it('서비스별로 관련 명령만 찾고 문의용 조회 한계를 안내한다', async () => {
  const out = await read(['help', 'CU']);
  expect(out).toContain('cu-stores');
  expect(out).toContain('cu-inventory');
  expect(out).toContain('--inquiry');
  expect(out).not.toContain('gs25');
  expect(await read(['help', '영화관'])).toContain('dtryx-seats');
  expect(await read(['help', '다이소'])).toContain('display-location');
  expect(await read(['help', '연결'])).toContain('codex');
  expect(helpTopic('세븐일레븐')).toEqual(helpTopic('seveneleven'));
  expect(helpTopic('편의점')).toContain('emart24-inventory');
  expect(helpTopic('일본')).toEqual(['jp-products', 'jp-product', 'jp-stores']);
  expect(helpTopic('__proto__')).toEqual([]);
});

it('한 글자 오타는 후보가 한 개일 때만 제안하고 자동 실행하지 않는다', async () => {
  for (const key of ['inventroy', 'invetory', 'inventorry', 'inventorg', 'Inventory']) {
    expect(suggestName(key)).toBe('inventory');
    expect(await read([key, '선크림'], 1)).toContain('daiso help inventory');
  }
  expect(suggestName('cat', ['bat', 'cab'])).toBeUndefined();
  expect(suggestName('x')).toBeUndefined();
  expect(suggestName('totally-different')).toBeUndefined();
  expect(suggestName('something-long-that-must-not-be-compared-'.repeat(3))).toBeUndefined();
  expect(await read(['help', 'inventroy'], 1)).toContain('daiso help inventory');
  expect(await read(['help', '없는명령'], 1)).toContain('전체 목록');
  expect(await read(['help', '없는명령'], 1)).not.toContain('emart24-products');
});

it('옵션 오타와 JSON 오류에는 값 대신 수정할 이름을 제시한다', async () => {
  const error = JSON.parse(await read(['products', '우산', '--page-size', '2', '--json'], 1));
  expect(error.error.code).toBe('INVALID_ARGUMENT');
  expect(error.hints.join(' ')).toContain('--pageSize');
  expect(await read(['inventory', '1049516', '--keywrod', '강남'], 1)).toContain('--keyword');
  expect(await read(['search', '문구 ; echo example'], 1)).not.toContain('echo');
  expect(await read(['search', '노트'], 1)).toContain('daiso products 노트');
});

it('종료된 롯데마트 명령은 도움말 옵션에도 기존 종료 코드와 JSON 오류를 유지한다', async () => {
  for (const key of ['lottemart-stores', 'lottemart-products']) {
    for (const option of ['-h', '--help']) {
      const error = JSON.parse(await read([key, option, '--json'], 1));
      expect(error.error.code).toBe('SERVICE_RETIRED');
      expect(error.error.message).toContain('롯데마트 서비스 지원이 종료');
    }
  }
});
