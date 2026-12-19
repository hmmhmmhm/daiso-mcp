/** 로컬 MCP의 실제 표준 입출력 연결과 공개 MCP의 HTTP 계약을 구분합니다. */
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { PUBLIC_TOOL_NAMES } from '../../src/core/compact/catalog.js';

export const LOCAL_TOOL_NAMES = PUBLIC_TOOL_NAMES.filter((name) => name !== 'submit_request');

// SDK 기본 환경 외에 로컬 서버가 사용하는 인증 설정만 전달합니다.
const keys = [
  'ZYTE_API_KEY',
  'KAKAO_REST_API_KEY',
  'NAVER_CLIENT_ID',
  'NAVER_CLIENT_SECRET',
  'OPINET_API_KEY',
  'GS25_API_KEY',
  'GS25_LOCAL_ACCESS_TOKEN',
  'GS25_LOCAL_DEVICE_ID',
  'GS25_LOCAL_SESSION_FILE',
];

export function localSmokeEnvironment(env: NodeJS.ProcessEnv) {
  const selected: Record<string, string> = {};
  for (const key of keys) {
    const value = env[key];
    if (value !== undefined) selected[key] = value;
  }
  return selected;
}

export async function connectSmokeClient(endpoint: string) {
  const client = new Client({ name: 'daiso-mcp-smoke', version: '1.0.0' });
  const transport =
    endpoint === 'stdio'
      ? new StdioClientTransport({
          command: process.execPath,
          args: [resolve('dist/bin.js'), 'mcp', '--stdio'],
          env: localSmokeEnvironment(process.env),
        })
      : new StreamableHTTPClientTransport(new URL(endpoint));
  try {
    await client.connect(transport);
    return client;
  } catch (error) {
    await transport.close().catch(() => undefined);
    throw error;
  }
}

/** 인증 정보가 포함된 URL은 로그에 쓰지 않습니다. */
export function describeEndpoint(endpoint: string) {
  return endpoint === 'stdio' ? '로컬 stdio' : new URL(endpoint).origin;
}
