import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it('첫 설정에서 키 입력을 표시하지 않고 비공개 파일에 저장한다', async () => {
  const root = await mkdtemp(join(tmpdir(), 'daiso-setup-tty-'));
  try {
    const preload = join(root, 'mock-fetch.mjs');
    await writeFile(preload, `globalThis.fetch = async () => Response.json({statusCode:200,httpResponseBody:Buffer.from(JSON.stringify({resultSet:{result:[{totalSize:1,resultDocuments:[{PD_NO:'1',PDNM:'test',PD_PRC:'1000'}]}]}})).toString('base64')});`);
    const script = `import os,pty,select,sys,pathlib\nhome,node,entry,preload=sys.argv[1:]\nchild,fd=pty.fork()\nif child==0:\n os.environ['HOME']=home;os.environ.pop('ZYTE_API_KEY',None);os.execv(node,[node,'--import','tsx','--import',preload,entry,'setup'])\nout=b'';stage=0;secret=b'fake-setup-secret'\nwhile True:\n ready,_,_=select.select([fd],[],[],15)\n if not ready: raise RuntimeError('timeout')\n try: data=os.read(fd,4096)\n except OSError: break\n if not data: break\n out+=data\n if stage==0 and b'(y/N)' in out: os.write(fd,b'y\\n');stage=1\n if stage==1 and '표시되지 않음'.encode() in out: os.write(fd,secret+b'\\n');stage=2\n_,result=os.waitpid(child,0)\nf=pathlib.Path(home,'.config/daiso/zyte-api-key')\nassert os.waitstatus_to_exitcode(result)==0\nassert secret not in out\nassert f.read_bytes()==secret\nassert (f.stat().st_mode & 0o777)==0o600\nprint('ok')\n`;
    const { stdout } = await promisify(execFile)('python3', ['-c', script, root, process.execPath, join(process.cwd(), 'src/bin.ts'), preload], { timeout: 25000 });
    expect(stdout.trim()).toBe('ok');
  } finally { await rm(root, { recursive: true, force: true }); }
});
