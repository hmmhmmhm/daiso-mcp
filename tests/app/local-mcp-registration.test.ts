import { describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../../src/cli.js';

const executable = { node: '/opt/node 24/bin/node', entrypoint: "/tmp/user's project/dist/bin.js" };

describe('separate local MCP registration', () => {
  it.each([
    ['claude', "claude mcp add --transport stdio daiso-local -- '/opt/node 24/bin/node' '/tmp/user'\\''s project/dist/bin.js' mcp --stdio"],
    ['codex', "codex mcp add daiso-local -- '/opt/node 24/bin/node' '/tmp/user'\\''s project/dist/bin.js' mcp --stdio"],
  ])('prints a shell-safe %s command without changing configuration', async (command, expected) => {
    const output: string[] = [];
    const runCommand = vi.fn();
    expect(await runCli([command], { mcpExecutable: executable, writeOut: (line) => output.push(line), runCommand })).toBe(0);
    expect(output).toEqual([expected]);
    expect(runCommand).not.toHaveBeenCalled();
  });

  it.each(['claude', 'codex'])('the printed %s command preserves special path characters in a POSIX shell', async (command) => {
    const dir = mkdtempSync(join(tmpdir(), 'daiso-registration-test-'));
    try {
      writeFileSync(join(dir, command), `#!/bin/sh\nprintf '%s\\n' "$@"\n`, { mode: 0o700 });
      const output: string[] = [];
      expect(await runCli([command], { mcpExecutable: executable, writeOut: (line) => output.push(line) })).toBe(0);
      const args = execFileSync('/bin/sh', ['-c', output[0]], { env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` }, encoding: 'utf8' }).trimEnd().split('\n');
      expect(args).toContain('daiso-local');
      expect(args.slice(-4)).toEqual([executable.node, executable.entrypoint, 'mcp', '--stdio']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('passes Codex registration arguments without invoking a shell', async () => {
    const runCommand = vi.fn().mockResolvedValue(0);
    expect(await runCli(['codex', '--exec'], { mcpExecutable: executable, runCommand })).toBe(0);
    expect(runCommand).toHaveBeenCalledWith('codex', ['mcp', 'add', 'daiso-local', '--', executable.node, executable.entrypoint, 'mcp', '--stdio']);
  });

  it('returns a failure if the client cannot register the local server', async () => {
    const writeErr = vi.fn();
    const runCommand = vi.fn().mockRejectedValue(new Error('registration failed'));
    expect(await runCli(['codex', '--exec'], { mcpExecutable: executable, runCommand, writeErr })).toBe(1);
    expect(writeErr.mock.calls.flat().join(' ')).toContain('registration failed');
  });
});
