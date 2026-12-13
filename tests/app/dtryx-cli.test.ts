import { describe, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli.js';

describe('Dtryx local CLI commands', () => {
  it('lists cinema names and codes for a keyword', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { cinemas: [{ cinemaName: '모모', cinemaCode: '000067', address: '서울' }] } }));
    const output: string[] = [];
    expect(await runCli(['dtryx-cinemas', '모모'], { fetchImpl, writeOut: (line) => output.push(line) })).toBe(0);
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/api/dtryx/cinemas?keyword=');
    expect(output.join('\n')).toContain('모모');
    expect(output.join('\n')).toContain('000067');
  });

  it('requests movies by cinema code', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { movies: [{ movieName: '영화' }] } }));
    expect(await runCli(['dtryx-movies', '--cinemaCode', '000067', '--json'], { fetchImpl, writeOut: vi.fn() })).toBe(0);
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/api/dtryx/movies?cinemaCode=000067');
  });

  it('requires one cinema code before looking up seats', async () => {
    const fetchImpl = vi.fn();
    const writeErr = vi.fn();
    expect(await runCli(['dtryx-seats'], { fetchImpl, writeErr })).toBe(1);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(writeErr.mock.calls.flat().join(' ')).toContain('--cinemaCode');
  });

  it('shows showtimes, unknown seats and partial failures without claiming full success', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json({ success: true, data: { failedCinemas: ['극장B'], showtimes: [{ movieName: '영화', startTime: '14:00', remainingSeats: null }] } }));
    const output: string[] = [];
    expect(await runCli(['dtryx-seats', '--cinemaCode', '000067'], { fetchImpl, writeOut: (line) => output.push(line) })).toBe(0);
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/api/dtryx/seats?cinemaCode=000067');
    expect(output.join('\n')).toContain('14:00');
    expect(output.join('\n')).toContain('잔여 좌석 확인 불가');
    expect(output.join('\n')).toContain('일부 극장 조회 실패');
    expect(output.join('\n')).toContain('극장B');
  });
});
