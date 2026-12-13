import { describe, expect, it, vi } from 'vitest';
import { parseCliArgs } from '../../src/cli/args.js';
import { runCli } from '../../src/cli.js';

describe('CLI boolean options and positional arguments', () => {
  it('keeps the next positional argument after --json and --help', () => {
    expect(parseCliArgs(['--json', '수납박스'])).toEqual({ positionals: ['수납박스'], options: { json: 'true' } });
    expect(parseCliArgs(['--help', '수납박스'])).toEqual({ positionals: ['수납박스'], options: { help: 'true' } });
    expect(parseCliArgs(['--json=false', 'false', '--page', '2'])).toEqual({ positionals: ['false'], options: { json: 'false', page: '2' } });
  });

  it('searches and returns JSON regardless of the flag position', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { products: [] } }));
    const lines: string[] = [];
    expect(await runCli(['products', '--json', '수납박스'], { fetchImpl, writeOut: (line) => lines.push(line) })).toBe(0);
    expect(new URL(String(fetchImpl.mock.calls[0][0])).searchParams.get('q')).toBe('수납박스');
    expect(JSON.parse(lines.join('\n'))).toMatchObject({ success: true });
  });

  it('accepts --json before a get path without forwarding the flag', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: {} }));
    expect(await runCli(['get', '--json', '/api/daiso/products', '--q', '상자'], { fetchImpl, writeOut: vi.fn() })).toBe(0);
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/daiso/products');
    expect(url.searchParams.get('q')).toBe('상자');
    expect(url.searchParams.has('json')).toBe(false);
  });

  it('prints help without making a request even when text follows --help', async () => {
    const fetchImpl = vi.fn();
    const writeOut = vi.fn();
    expect(await runCli(['opinet-around', '--help', '강남'], { fetchImpl, writeOut })).toBe(0);
    expect(writeOut).toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
