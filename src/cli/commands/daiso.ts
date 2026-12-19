/**
 * 다이소 관련 CLI 명령 핸들러
 */

import { printCommandHelp } from '../../cliHelp.js';
import type { CliDeps } from '../types.js';
import { parseCliArgs, toUrl, applyOptionsToQuery, toQueryOptions } from '../args.js';
import { validateCommandOptions } from '../commandOptions.js';
import { requestAndPrintResponse, requestAndPrintStoresWithKeywordFallback } from '../http.js';

export async function handleGet(options: string[], deps: CliDeps): Promise<number> {
  const parsed = parseCliArgs(options);
  if (parsed.options.help === 'true') {
    return printCommandHelp('get', deps.writeOut, deps.writeErr);
  }

  const targetPath = parsed.positionals[0];
  if (!targetPath) {
    deps.writeErr('get 명령은 경로가 필요합니다. 예: daiso get /api/daiso/products --q 수납박스');
    return 1;
  }

  let targetUrl: URL;
  try {
    targetUrl = toUrl(targetPath);
    if (targetUrl.username || targetUrl.password) throw new Error();
  } catch {
    deps.writeErr('get 경로를 확인하세요. 사용자 이름이나 비밀번호가 포함된 주소는 사용할 수 없습니다.');
    return 1;
  }
  applyOptionsToQuery(targetUrl, toQueryOptions(parsed.options));
  return await requestAndPrintResponse(
    deps.fetchImpl,
    deps.writeOut,
    deps.writeErr,
    targetUrl,
    'get',
    parsed.options.json === 'true',
  );
}

export async function handleProducts(options: string[], deps: CliDeps): Promise<number> {
  const parsed = parseCliArgs(options);
  if (parsed.options.help === 'true') {
    return printCommandHelp('products', deps.writeOut, deps.writeErr);
  }
  if (validateCommandOptions('products', parsed.options, deps.writeErr)) {
    return 1;
  }

  const query = parsed.positionals[0];
  if (!query) {
    deps.writeErr('products 명령은 검색어가 필요합니다. 예: daiso products 수납박스');
    return 1;
  }

  const targetUrl = toUrl('/api/daiso/products');
  targetUrl.searchParams.set('q', query);
  applyOptionsToQuery(targetUrl, toQueryOptions(parsed.options));
  return await requestAndPrintResponse(
    deps.fetchImpl,
    deps.writeOut,
    deps.writeErr,
    targetUrl,
    'products',
    parsed.options.json === 'true',
  );
}

export async function handleProduct(options: string[], deps: CliDeps): Promise<number> {
  const parsed = parseCliArgs(options);
  if (parsed.options.help === 'true') {
    return printCommandHelp('product', deps.writeOut, deps.writeErr);
  }
  if (validateCommandOptions('product', parsed.options, deps.writeErr)) {
    return 1;
  }

  const productId = parsed.positionals[0];
  if (!productId) {
    deps.writeErr('product 명령은 제품 ID가 필요합니다. 예: daiso product 1034604');
    return 1;
  }

  const targetUrl = toUrl(`/api/daiso/products/${productId}`);
  applyOptionsToQuery(targetUrl, toQueryOptions(parsed.options));
  return await requestAndPrintResponse(
    deps.fetchImpl,
    deps.writeOut,
    deps.writeErr,
    targetUrl,
    'product',
    parsed.options.json === 'true',
  );
}

export async function handleStores(options: string[], deps: CliDeps): Promise<number> {
  const parsed = parseCliArgs(options);
  if (parsed.options.help === 'true') {
    return printCommandHelp('stores', deps.writeOut, deps.writeErr);
  }

  const keyword = parsed.positionals[0];
  if (keyword) {
    parsed.options.keyword = keyword;
  }
  if (
    validateCommandOptions('stores', parsed.options, deps.writeErr)
  ) {
    return 1;
  }

  if (!parsed.options.keyword && !parsed.options.sido) {
    deps.writeErr(
      'stores 명령은 keyword 또는 --sido가 필요합니다. 예: daiso stores 강남역 / daiso stores --sido 서울',
    );
    return 1;
  }

  return await requestAndPrintStoresWithKeywordFallback(
    deps.fetchImpl,
    deps.writeOut,
    deps.writeErr,
    toQueryOptions(parsed.options),
    parsed.options.json === 'true',
  );
}

export async function handleInventory(options: string[], deps: CliDeps): Promise<number> {
  const parsed = parseCliArgs(options);
  if (parsed.options.help === 'true') {
    return printCommandHelp('inventory', deps.writeOut, deps.writeErr);
  }

  if (validateCommandOptions('inventory', parsed.options, deps.writeErr)) {
    return 1;
  }

  const productId = parsed.positionals[0];
  const { name, productLimit } = parsed.options;
  if (parsed.positionals.length > 1 || (name !== undefined && productId !== undefined)) {
    deps.writeErr('제품 ID와 --name 상품명 중 하나만 지정하세요. 공백이 있는 상품명은 따옴표로 묶어주세요.');
    return 1;
  }
  if (name !== undefined && (!name.trim() || name === 'true')) {
    deps.writeErr('--name 다음에 상품명을 입력하세요. 예: daiso inventory --name 수납박스 --keyword 강남역');
    return 1;
  }
  if (productLimit !== undefined && !name) {
    deps.writeErr('--productLimit은 --name으로 상품명을 검색할 때만 사용할 수 있습니다.');
    return 1;
  }
  if (!productId && !name) {
    deps.writeErr(
      'inventory 명령은 제품 ID가 필요합니다. 제품명만 알면 먼저 daiso products 수납박스로 ID를 찾거나 daiso inventory --name 수납박스 --keyword 강남역을 실행하세요.',
    );
    return 1;
  }

  const targetUrl = toUrl(name ? '/api/daiso/inventory-by-name' : '/api/daiso/inventory');
  if (productId) targetUrl.searchParams.set('productId', productId);
  applyOptionsToQuery(targetUrl, toQueryOptions(parsed.options));
  return await requestAndPrintResponse(
    deps.fetchImpl,
    deps.writeOut,
    deps.writeErr,
    targetUrl,
    'inventory',
    parsed.options.json === 'true',
  );
}

export async function handleDisplayLocation(options: string[], deps: CliDeps): Promise<number> {
  const parsed = parseCliArgs(options);
  if (parsed.options.help === 'true') {
    return printCommandHelp('display-location', deps.writeOut, deps.writeErr);
  }
  if (validateCommandOptions('display-location', parsed.options, deps.writeErr)) {
    return 1;
  }

  const productId = parsed.positionals[0];
  const storeCode = parsed.positionals[1];

  if (!productId || !storeCode) {
    deps.writeErr(
      'display-location 명령은 productId와 storeCode가 필요합니다. storeCode를 모르면 먼저 daiso inventory 1034604 --keyword 매장명 결과의 storeInventory.stores[].storeCode를 확인하세요. 예: daiso display-location 1034604 04515',
    );
    return 1;
  }

  const targetUrl = toUrl('/api/daiso/display-location');
  targetUrl.searchParams.set('productId', productId);
  targetUrl.searchParams.set('storeCode', storeCode);
  applyOptionsToQuery(targetUrl, toQueryOptions(parsed.options));
  return await requestAndPrintResponse(
    deps.fetchImpl,
    deps.writeOut,
    deps.writeErr,
    targetUrl,
    'display-location',
    parsed.options.json === 'true',
  );
}
