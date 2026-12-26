import { describe, expect, it, vi } from 'vitest';
import { createLocalCliFetch } from '../../src/cli/localFetch.js';
import { runCli } from '../../src/cli.js';

describe('local CLI requests', () => {
  it('returns products from the original Daiso service without contacting the hosted API', async () => {
    const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ resultSet: { result: [{ totalSize: 1, resultDocuments: [{ PD_NO: '1', PDNM: '상자', PD_PRC: '1000' }] }] } }),
        { headers: { 'content-type': 'application/json' } }),
    );
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/daiso/products?q=상자');
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ success: true, data: { products: [{ id: '1', name: '상자', price: 1000 }] } });
      expect(new URL(String(network.mock.calls[0][0])).hostname).toBe('prdm.daisomall.co.kr');
    } finally {
      network.mockRestore();
    }
  });
  it('handles Korean Daiso validation locally without contacting the public service', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    const response = await createLocalCliFetch()('https://daiso.local.invalid/api/daiso/products');
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, error: { code: 'MISSING_QUERY' } });
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
  });

  it('rejects unsupported routes without silently sending requests to the public server', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    const response = await createLocalCliFetch()('https://daiso.local.invalid/api/feedback/request');
    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ error: { code: 'LOCAL_SERVICE_UNAVAILABLE' } });
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
  });

  it('validates Japanese Daiso requests locally', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/daiso-jp/products');
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: 'INVALID_INPUT' } });
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });

  it('validates Megabox requests locally', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/megabox/theaters?lat=invalid');
      expect(response.status).toBe(400);
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });

  it('validates Lotte Cinema requests locally', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/lottecinema/theaters?lat=invalid');
      expect(response.status).toBe(400);
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });

  it('validates emart24 product requests locally', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/emart24/products');
      expect(response.status).toBe(400);
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });

  it.each(['/api/cu/inventory', '/api/seveneleven/products', '/api/oliveyoung/products', '/api/gs25/products', '/api/places/search', '/api/opinet/station', '/api/compare/products', '/api/dtryx/seats?limit=invalid', '/api/cgv/theaters?lat=invalid'])(
    'validates %s without contacting a server',
    async (path) => {
      const network = vi.spyOn(globalThis, 'fetch');
      try {
        const response = await createLocalCliFetch()(`https://daiso.local.invalid${path}`);
        expect(response.status).toBe(400);
        expect(network).not.toHaveBeenCalled();
      } finally {
        network.mockRestore();
      }
    },
  );

  it('rejects arbitrary remote URLs', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    const response = await createLocalCliFetch()('https://example.com/api/daiso/products?q=x');
    expect(response.status).toBe(501);
    expect(network).not.toHaveBeenCalled();
    network.mockRestore();
  });

  it('rejects the former hosted API URL without sending a network request', async () => {
    const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ resultSet: { result: [] } }));
    try {
      const response = await createLocalCliFetch()('https://mcp.aka.page/api/daiso/products?q=상자');
      expect(response.status).toBe(501);
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });

  it.each(['lowest', 'station?stationId=A000001', 'stations/around?x=300000&y=550000'])('skips the keyed Opinet %s API without a key', async (operation) => {
    vi.stubEnv('OPINET_API_KEY', '');
    const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('키 없는 API 요청'));
    try {
      const response = await createLocalCliFetch()(`https://daiso.local.invalid/api/opinet/${operation}`);
      expect(response.ok).toBe(false);
      expect(JSON.stringify(await response.json())).toContain('OPINET_API_KEY');
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('uses a user-provided Opinet key only for the Opinet provider', async () => {
    vi.stubEnv('OPINET_API_KEY', 'local-test-key');
    const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ RESULT: { OIL: [] } }));
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/opinet/average');
      expect(response.status).toBe(200);
      const target = new URL(String(network.mock.calls[0][0]));
      expect(target.hostname).toBe('www.opinet.co.kr');
      expect(target.searchParams.get('certkey')).toBe('local-test-key');
      expect(JSON.stringify(await response.json())).not.toContain('local-test-key');
    } finally {
      network.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('does not treat an inherited GS25 relay session file as local authentication', async () => {
    vi.stubEnv('GS25_AUTH_SESSION_FILE', '/nonexistent/local-test-session.json');
    vi.stubEnv('GS25_API_KEY', '');
    const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('authentication required', { status: 401 }));
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/gs25/inventory?itemCode=123&lat=37.5&lng=127');
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: { code: 'GS25_UPSTREAM_UNAVAILABLE', message: expect.stringContaining('로컬 CLI/MCP는 운영 중계의 GS25_AUTH_SESSION_FILE을 자동으로 사용하지 않습니다') } });
      expect(new URL(String(network.mock.calls[0][0])).hostname).toBe('b2c-bff.woodongs.com');
      const headers = new Headers(network.mock.calls[0][1]?.headers);
      expect(headers.has('authorization')).toBe(false);
      expect(headers.has('api-key')).toBe(false);
    } finally {
      network.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('does not fall back to an API key when the explicit local session is incomplete', async () => {
    vi.stubEnv('GS25_LOCAL_ACCESS_TOKEN', 'local.test.token');
    vi.stubEnv('GS25_LOCAL_DEVICE_ID', '');
    vi.stubEnv('GS25_API_KEY', 'other-key');
    const network = vi.spyOn(globalThis, 'fetch');
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/gs25/inventory?itemCode=123&lat=37.5&lng=127');
      expect(response.ok).toBe(false);
      expect(network).not.toHaveBeenCalled();
      expect(JSON.stringify(await response.json())).not.toContain('local.test.token');
    } finally {
      network.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('preserves the retired Lotte Mart response locally', async () => {
    const network = vi.spyOn(globalThis, 'fetch');
    try {
      const response = await createLocalCliFetch()('https://daiso.local.invalid/api/lottemart/products');
      expect(response.status).toBe(410);
      expect(await response.json()).toMatchObject({ error: { code: 'SERVICE_RETIRED' } });
      expect(network).not.toHaveBeenCalled();
    } finally {
      network.mockRestore();
    }
  });
});

it('starts the local stdio MCP server from the CLI', async () => {
  const startMcp = vi.fn().mockResolvedValue(undefined);
  expect(await runCli(['mcp'], { startMcp })).toBe(0);
  expect(startMcp).toHaveBeenCalledOnce();
});

it('shows MCP help without starting the server', async () => {
  const startMcp = vi.fn();
  const writeOut = vi.fn();
  expect(await runCli(['mcp', '--help'], { startMcp, writeOut })).toBe(0);
  expect(startMcp).not.toHaveBeenCalled();
  expect(writeOut.mock.calls.map((call) => call[0]).join('\n')).toContain('daiso mcp');
});

it('rejects unknown MCP options and reports startup errors', async () => {
  const startMcp = vi.fn().mockRejectedValue(new Error('startup failed'));
  const writeErr = vi.fn();
  expect(await runCli(['mcp', '--bad'], { startMcp, writeErr })).toBe(1);
  expect(startMcp).not.toHaveBeenCalled();
  expect(await runCli(['mcp', '--stdio'], { startMcp, writeErr })).toBe(1);
  expect(writeErr).toHaveBeenCalledWith('로컬 MCP 서버를 시작하지 못했습니다.');
});

it('prints a local Claude MCP installation command', async () => {
  const writeOut = vi.fn();
  expect(await runCli(['claude'], { writeOut, mcpExecutable: { node: '/usr/bin/node', entrypoint: '/opt/daiso/dist/bin.js' } })).toBe(0);
  expect(writeOut).toHaveBeenCalledWith('claude mcp add --transport stdio daiso-local -- /usr/bin/node /opt/daiso/dist/bin.js mcp --stdio');
});

it('does not advertise a remote MCP URL for the local server', async () => {
  const writeOut = vi.fn();
  expect(await runCli(['url'], { writeOut })).toBe(0);
  expect(writeOut.mock.calls[0][0]).not.toContain('mcp.aka.page');
});

it('reports local readiness without claiming an upstream health check', async () => {
  const writeOut = vi.fn();
  expect(await runCli(['health'], { writeOut })).toBe(0);
  const result = JSON.parse(writeOut.mock.calls[0][0]);
  expect(result).toMatchObject({ status: 'ready', mode: 'local', upstreamChecked: false });
  expect(JSON.stringify(result)).not.toContain('mcp.aka.page');
});
