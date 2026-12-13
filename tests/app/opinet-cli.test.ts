import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Opinet local CLI commands', () => {
  it('shows fuel names and distinguishes unknown prices from zero', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { prices: [
      { productName: '휘발유', price: 0, tradeDate: '20261213' },
      { productName: '경유', price: null, tradeDate: '20261213' },
    ] } }));
    const lines: string[] = [];
    expect(await runCli(['opinet-average'], { fetchImpl, writeOut: (line) => lines.push(line) })).toBe(0);
    expect(new URL(String(fetchImpl.mock.calls[0][0])).pathname).toBe('/api/opinet/average');
    expect(lines.join('\n')).toContain('휘발유 / 0원');
    expect(lines.join('\n')).toContain('경유 / 가격 확인 불가');
  });

  it('requests lowest prices with the user filters', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { stations: [{ name: '시험 주유소', stationId: 'A123', price: 1500 }] } }));
    const lines: string[] = [];
    expect(await runCli(['opinet-lowest', '--fuelCode', 'B027', '--areaCode', '01', '--count', '3'], { fetchImpl, writeOut: (line) => lines.push(line) })).toBe(0);
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/opinet/lowest');
    expect(Object.fromEntries(url.searchParams)).toEqual({ fuelCode: 'B027', areaCode: '01', count: '3' });
    expect(lines.join('\n')).toContain('시험 주유소 [A123] / 1500원');
  });

  it('requires one complete and unambiguous position before requesting nearby stations', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { stations: [] } }));
    for (const args of [[], ['--lat', '37'], ['강남', '--lat', '37', '--lng', '127'], ['--lat', 'bad', '--lng', '127']]) {
      expect(await runCli(['opinet-around', ...args], { fetchImpl, writeErr: vi.fn() })).toBe(1);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await runCli(['opinet-around', '--lat', '37.5', '--lng', '127', '--radiusMeters', '1000', '--json'], { fetchImpl, writeOut: vi.fn() })).toBe(0);
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/opinet/stations/around');
    expect(Object.fromEntries(url.searchParams)).toEqual({ lat: '37.5', lng: '127', radiusMeters: '1000' });
  });

  it('uses the configured key through the actual local route', async () => {
    vi.stubEnv('OPINET_API_KEY', 'dummy-key');
    const network = vi.fn().mockResolvedValue(Response.json({ RESULT: { OIL: [{ PRODCD: 'B027', PROD_NM: '휘발유', PRICE: 1500 }] } }));
    vi.stubGlobal('fetch', network);
    const lines: string[] = [];
    expect(await runCli(['opinet-average'], { writeOut: (line) => lines.push(line) })).toBe(0);
    const url = new URL(String(network.mock.calls[0][0]));
    expect(url.hostname).toBe('www.opinet.co.kr');
    expect(url.searchParams.get('certkey')).toBe('dummy-key');
    expect(lines.join(' ')).not.toContain('dummy-key');
  });

  it('rejects ambiguous or incomplete arguments without a request', async () => {
    const fetchImpl = vi.fn();
    for (const args of [
      ['opinet-average', 'ignored'], ['opinet-lowest', 'ignored'],
      ['opinet-around', '--location'], ['opinet-around', 'a', 'b'],
      ['opinet-around', 'a', '--location', 'b'],
      ['opinet-around', '--lat', '37', '--latitude', '37', '--lng', '127'],
      ['opinet-around', '--x', '1'], ['opinet-around', '--x', '1', '--y', '2', '--lat', '37', '--lng', '127'],
      ['opinet-station', 'a', 'b'], ['opinet-station', 'a', '--stationId', 'b'], ['opinet-station', '--stationId'],
    ]) expect(await runCli(args, { fetchImpl, writeErr: vi.fn() })).toBe(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reports a missing station explicitly', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { station: null } }));
    const lines: string[] = [];
    expect(await runCli(['opinet-station', 'A123'], { fetchImpl, writeOut: (line) => lines.push(line) })).toBe(0);
    expect(lines.join(' ')).toContain('해당 주유소 정보를 찾지 못했습니다');
  });

  it('requires an ID for station details and shows its price list', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { station: { stationId: 'A123', name: '시험 주유소', prices: [{ productCode: 'B027', price: 1500 }] } } }));
    expect(await runCli(['opinet-station'], { fetchImpl, writeErr: vi.fn() })).toBe(1);
    expect(fetchImpl).not.toHaveBeenCalled();
    const lines: string[] = [];
    expect(await runCli(['opinet-station', 'A123'], { fetchImpl, writeOut: (line) => lines.push(line) })).toBe(0);
    expect(new URL(String(fetchImpl.mock.calls[0][0])).searchParams.get('stationId')).toBe('A123');
    expect(lines.join('\n')).toContain('시험 주유소 [A123]');
    expect(lines.join('\n')).toContain('B027 / 1500원');
  });
});
