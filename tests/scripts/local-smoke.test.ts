import { afterEach, expect, it, vi } from 'vitest';
import { runCliSmoke, CLI_SMOKE_COMMANDS } from '../../scripts/ops/cli-smoke.js';
import { runMcpSmoke } from '../../scripts/ops/mcp-smoke.js';
import { PUBLIC_TOOL_NAMES } from '../../src/core/compact/catalog.js';
import {
  LOCAL_TOOL_NAMES,
  localSmokeEnvironment,
  describeEndpoint,
} from '../../scripts/ops/localSmoke.js';
import { smokeOptions, smokeErrorWriter } from '../../scripts/ops/smokeOptions.js';

afterEach(() => vi.unstubAllEnvs());

function environment(names: readonly string[]) {
  const callTool = vi.fn();
  const close = vi.fn();
  const writeOut = vi.fn();
  const writeErr = vi.fn();
  const createClient = vi.fn(async () => ({
    listTools: async () => ({ tools: names.map((name) => ({ name })) }),
    callTool,
    close,
  }));
  return { writeOut, writeErr, createClient, close, callTool };
}

it('도구 목록만 검사하면 외부 주소가 설정되어 있어도 로컬 stdio에서 목록만 읽는다', async () => {
  vi.stubEnv('MCP_SMOKE_URL', 'https://public.example/mcp');
  const deps = environment(LOCAL_TOOL_NAMES);
  expect(LOCAL_TOOL_NAMES).toHaveLength(9);
  expect(LOCAL_TOOL_NAMES).not.toContain('submit_request');
  expect(await runMcpSmoke({ ...deps, toolsOnly: true })).toBe(0);
  expect(deps.createClient).toHaveBeenCalledWith('stdio');
  expect(deps.callTool).not.toHaveBeenCalled();
  expect(deps.close).toHaveBeenCalledOnce();
  expect(deps.writeOut).toHaveBeenCalledWith(expect.stringContaining('도구 9개'));
});

it.each([
  { names: PUBLIC_TOOL_NAMES },
  { names: LOCAL_TOOL_NAMES.slice(1) },
  { names: [...LOCAL_TOOL_NAMES.slice(1), LOCAL_TOOL_NAMES[1]] },
  { names: [...LOCAL_TOOL_NAMES.slice(1), 'submit_request'] },
])('로컬 도구의 중복·누락·추가를 거절한다 %#', async ({ names }) => {
  vi.stubEnv('MCP_SMOKE_URL', undefined);
  const deps = environment(names);
  expect(await runMcpSmoke(deps)).toBe(1);
  expect(deps.createClient).toHaveBeenCalledWith('stdio');
  expect(deps.close).toHaveBeenCalledOnce();
  expect(deps.callTool).not.toHaveBeenCalled();
});

it('명시적인 HTTP 서버에는 기존 공개 도구 10개 계약을 적용한다', async () => {
  const deps = environment(LOCAL_TOOL_NAMES);
  const endpoint = 'https://public.example/api/mcp?key=test';
  expect(await runMcpSmoke({ ...deps, endpoint })).toBe(1);
  expect(deps.writeErr).toHaveBeenCalledWith(expect.stringContaining('공개 도구는 정확히 10개'));
  expect(describeEndpoint(endpoint)).toBe('https://public.example');
  expect(JSON.stringify(deps.writeOut.mock.calls)).not.toContain('key=test');
});

it('표준 입출력에 필요한 인증 설정만 복사하고 오류에 키와 전체 주소를 남기지 않는다', () => {
  const env = { ZYTE_API_KEY: 'dummy-only', RANDOM_SECRET: 'unused' };
  expect(localSmokeEnvironment(env)).toEqual({ ZYTE_API_KEY: env.ZYTE_API_KEY });
  vi.stubEnv('ZYTE_API_KEY', env.ZYTE_API_KEY);
  const log = vi.fn();
  smokeErrorWriter(log)('dummy-only https://example.org/private?code=sample');
  expect(log).toHaveBeenCalledWith('[숨김] https://[숨김]');
});

it('로컬 준비 상태는 원본 검사를 생략했다는 표시까지 확인한다', () => {
  const validate = CLI_SMOKE_COMMANDS.find((cmd) => cmd.scenario === 'health')!.validate;
  const local = { status: 'ready', mode: 'local', upstreamChecked: false };
  expect(validate(JSON.stringify(local), '')).toBeNull();
  expect(validate(JSON.stringify({ ...local, upstreamChecked: true }), '')).toBeTruthy();
  expect(validate(JSON.stringify({ ...local, status: 'ok' }), '')).toBeTruthy();
  expect(validate('{"status":"ok"}', '')).toBeNull();
  expect(validate('{"status":"ready"}', '')).toBeTruthy();
});

it('거절되어야 할 잘못된 재고 옵션이 통과하면 검사도 실패한다', async () => {
  const runCommand = vi.fn(async (_node: string, args: string[]) => ({
    exitCode: 0,
    stdout: args.includes('health') ? '{"status":"ok"}' : '{"success":true,"data":{}}',
    stderr: '',
  }));
  expect(
    await runCliSmoke({ runCommand, service: 'daiso', writeErr: vi.fn(), writeOut: vi.fn() }),
  ).toBe(1);
  expect(runCommand.mock.calls.at(-1)?.[1]).toContain('--store');
});

it('오타나 누락된 서비스명을 전체 실조회로 처리하지 않는다', async () => {
  expect(smokeOptions(['--service', 'cu'], 'cli')).toEqual({ service: 'cu' });
  expect(smokeOptions(['--service=daiso_jp'], 'mcp')).toEqual({ service: 'daiso_jp' });
  expect(smokeOptions(['--tools-only'], 'mcp')).toEqual({ toolsOnly: true });
  for (const args of [['--service'], ['--tools-only'], ['--servce', 'cu'], ['--service=']])
    expect(() => smokeOptions(args, 'cli')).toThrow('사용법');
  const runCommand = vi.fn();
  expect(await runCliSmoke({ service: 'no_such_service', runCommand, writeErr: vi.fn() })).toBe(1);
  expect(runCommand).not.toHaveBeenCalled();
  const deps = environment(LOCAL_TOOL_NAMES);
  expect(await runMcpSmoke({ service: 'no_such_service', ...deps })).toBe(1);
  expect(deps.createClient).not.toHaveBeenCalled();
});
