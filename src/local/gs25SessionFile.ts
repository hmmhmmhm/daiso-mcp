import { constants } from 'node:fs';
import { lstat, open, type FileHandle } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { localGs25AccessTokenState } from './gs25AccessToken.js';
import { Gs25LocalSessionExpiredError } from '../services/gs25/errors.js';

/** Read only a private POSIX session. Never modifies, refreshes or prints it. */
export async function readLocalGs25Session(file: string): Promise<{ accessToken: string; deviceId: string }> {
  let handle: FileHandle | undefined;
  try {
    if (!isAbsolute(file) || typeof process.getuid !== 'function' || !constants.O_NOFOLLOW) throw Error();
    handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const before = await handle.stat();
    if (!before.isFile() || before.size > 16384 || (before.mode & 0o077) !== 0 || before.uid !== process.getuid()) throw Error();
    const buffer = Buffer.alloc(16385);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const after = await handle.stat();
    const current = await lstat(file);
    if (bytesRead > 16384 || before.dev !== current.dev || before.ino !== current.ino || before.mtimeMs !== current.mtimeMs || before.mtimeMs !== after.mtimeMs || before.size !== after.size || before.mode !== after.mode || before.uid !== after.uid) throw Error();
    const value: unknown = JSON.parse(buffer.subarray(0, bytesRead).toString('utf8'));
    if (!value || typeof value !== 'object' || !('accessToken' in value) || !('deviceId' in value) || typeof value.accessToken !== 'string' || typeof value.deviceId !== 'string') throw Error();
    const tokenState = localGs25AccessTokenState(value.accessToken);
    if (tokenState === 'expiring') throw new Gs25LocalSessionExpiredError();
    if (tokenState !== 'usable') throw Error();
    return { accessToken: value.accessToken, deviceId: value.deviceId };
  } catch (error) {
    if (error instanceof Gs25LocalSessionExpiredError) throw error;
    throw new Error('로컬 GS25 세션 파일을 사용할 수 없습니다.');
  } finally {
    await handle?.close();
  }
}
