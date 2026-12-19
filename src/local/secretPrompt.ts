import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

/** 응답은 화면과 기록에 남기지 않으며 Ctrl-C와 입력 종료도 취소로 처리합니다. */
export async function askSetting(prompt: string): Promise<string> {
  const muted = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const rl = createInterface({
    input: process.stdin,
    output: muted,
    terminal: true,
    historySize: 0,
  });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  rl.once('SIGINT', cancel);
  rl.once('close', cancel);
  try {
    process.stdout.write(prompt);
    return (await rl.question('', { signal: controller.signal })).trim();
  } finally {
    rl.close();
    process.stdout.write('\n');
  }
}
