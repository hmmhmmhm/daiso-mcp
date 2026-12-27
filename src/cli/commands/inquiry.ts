/** 원래 재고 요청에 포함되는 상품 코드·좌표·인증 관련 인수를 문의 모드로 넘기지 않습니다. */
import { printCommandHelp } from '../../cliHelp.js';
import { parseCliArgs, toUrl, toQueryOptions, applyOptionsToQuery } from '../args.js';
import { requestAndPrintResponse } from '../http.js';
import type { CliDeps } from '../types.js';

export function inquiryCommand(command: string) {
  return /^(cu|gs25|emart24|seveneleven|oliveyoung)-inventory$/.test(command);
}

export async function handleInquiry(command: string, argv: string[], deps: CliDeps) {
  const { positionals, options } = parseCliArgs(argv);
  if (options.help === 'true') return printCommandHelp(command, deps.writeOut, deps.writeErr);
  const flags = argv.filter((arg) => arg.startsWith('--')).map((arg) => arg.split('=')[0]);
  if (
    new Set(flags).size !== flags.length ||
    options.inquiry !== 'true' ||
    Object.keys(options).some(
      (key) => !['inquiry', 'json', 'storeKeyword', 'storeLimit', 'category'].includes(key),
    ) ||
    positionals.length !== 1 ||
    !options.storeKeyword ||
    options.storeKeyword === 'true'
  ) {
    deps.writeErr(
      '문의용 조회는 상품명 하나와 --storeKeyword를 입력하세요. CU는 --category도 지정하세요. daiso help ' +
        command,
    );
    return 1;
  }
  const url = toUrl('/api/' + command.split('-')[0] + '/inventory');
  url.searchParams.set('keyword', positionals[0]);
  applyOptionsToQuery(url, toQueryOptions(options));
  return requestAndPrintResponse(
    deps.fetchImpl,
    deps.writeOut,
    deps.writeErr,
    url,
    command,
    options.json === 'true',
  );
}
