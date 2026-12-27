import { responseTitle } from './cli/responseTitle.js';
import { oliveyoungProducts } from './cli/oliveyoungRenderer.js';
/** CLI 응답 렌더러 */

interface ApiEnvelope {
  success?: boolean;
  data?: unknown;
  meta?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toText(value: unknown): string {
  if (value === null || value === undefined) {
    return '-';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
}

/** 미확인 재고를 실제 0개와 구분합니다. */
function inventoryText(value: unknown): string {
  return value === null || value === undefined || (typeof value === 'number' && (!Number.isFinite(value) || value < 0))
    ? '확인 불가' : toText(value);
}

function formatMeta(meta: unknown): string[] {
  if (!isRecord(meta)) {
    return [];
  }

  const pairs = Object.entries(meta)
    .filter(([, value]) => typeof value === 'string' || typeof value === 'number')
    .map(([key, value]) => `${key}=${value}`);

  if (pairs.length === 0) {
    return [];
  }

  return [`메타: ${pairs.join(', ')}`];
}

function detectName(item: Record<string, unknown>): string {
  const keys = [
    'name',
    'productName',
    'productCode',
    'goodsNm',
    'goodsName',
    'itemName',
    'searchItemName',
    'storeName',
    'theaterName',
    'cinemaName',
    'movieName',
    'exhibitionName',
  ];
  for (const key of keys) {
    if (typeof item[key] === 'string' && item[key].trim().length > 0) {
      return item[key] as string;
    }
  }

  return '이름 없음';
}

function formatCollection(title: string, items: unknown): string[] {
  if (!Array.isArray(items)) {
    return [];
  }

  const lines = [`${title}: ${items.length}건`];

  const preview = items.slice(0, 5);
  for (const entry of preview) {
    if (!isRecord(entry)) {
      lines.push(`- ${toText(entry)}`);
      continue;
    }

    const name = detectName(entry);
    const id =
      entry.id ??
      entry.productId ??
      entry.PD_NO ??
      entry.itemCode ??
      entry.pluCd ??
      entry.goodsNumber ??
      entry.goodsNo ??
      entry.productNo ??
      entry.stationId ??
      entry.storeCode ??
      entry.bizNo ??
      entry.theaterId ??
      entry.cinemaCode ??
      entry.movieId ??
      entry.link;
    const price =
      entry.price ??
      entry.prc ??
      entry.PD_PRC ??
      entry.viewPrice ??
      entry.salePrice ??
      entry.priceToPay ??
      entry.searchItemSellPrice;

    let detail = `- ${name}`;
    if (id !== undefined && id !== '') {
      detail += ` [${toText(id)}]`;
    }
    if (
      entry.price === null &&
      ['재고 항목', '유가 목록', '주유소 목록', '주유소'].includes(title) &&
      !(title === '주유소' && Array.isArray(entry.prices) && entry.prices.length)
    ) {
      detail += ' / 가격 확인 불가';
    } else if (price !== undefined) {
      detail += ` / ${toText(price)}${entry.currency === 'JPY' ? ' JPY' : '원'}`;
    }

    const detailParts = [
      entry.priceFrom ? '옵션별 최저가' : undefined,
      entry.soldOut ? '일시품절' : undefined,
      entry.startTime !== undefined ? `시작 ${toText(entry.startTime)}` : undefined,
      entry.remainingSeats === null ? '잔여 좌석 확인 불가' : entry.remainingSeats !== undefined ? `잔여 좌석 ${toText(entry.remainingSeats)}` : undefined,
      entry.brand,
      Array.isArray(entry.services) && entry.services.length ? entry.services.join(' · ') : undefined,
      typeof entry.phone === 'string' && /^(?:0(?:2|[3-6]\d|70|50\d)-?\d{3,4}-?\d{4}|1\d{3}-?\d{4})$/.test(entry.phone)
        ? `전화 ${entry.phone}` : undefined,
      entry.hours,
      entry.address || entry.roadAddress || entry.storeAddress,
      entry.distance !== undefined && entry.distance !== null ? `${toText(entry.distance)}km` : undefined,
      entry.distanceKm !== undefined && entry.distanceKm !== null ? `${toText(entry.distanceKm)}km` : undefined,
      entry.distanceMeters !== undefined && entry.distanceMeters !== null ? `${toText(entry.distanceMeters)}m` : undefined,
      entry.tradeDate ? `기준일 ${toText(entry.tradeDate)}` : undefined,
      entry.tradeTime ? `보고 시각 ${toText(entry.tradeTime)}` : undefined,
      entry.distanceM !== undefined && entry.distanceM !== null ? `${toText(entry.distanceM)}m` : undefined,
      entry.quantity !== undefined ? `수량 ${inventoryText(entry.quantity)}` : undefined,
      entry.stock !== undefined ? `수량 ${inventoryText(entry.stock)}` : undefined,
      entry.stockQuantity !== undefined ? `수량 ${inventoryText(entry.stockQuantity)}` : undefined,
      entry.realStockQuantity !== undefined ? `수량 ${inventoryText(entry.realStockQuantity)}` : undefined,
      entry.bizQty !== undefined ? `수량 ${inventoryText(entry.bizQty)}` : undefined,
      entry.remainQuantity !== undefined ? `수량 ${inventoryText(entry.remainQuantity)}` : undefined,
      entry.o2oRemainQuantity !== undefined ? `수량 ${inventoryText(entry.o2oRemainQuantity)}` : undefined,
      entry.stockLabel,
      title === '상품 후보' && entry.storeAvailabilityUrl ? '구매 가능 매장 확인 ' + toText(entry.storeAvailabilityUrl) : undefined,
    ].filter((value): value is string | number | boolean => value !== undefined);
    if (detailParts.length > 0) {
      detail += ` / ${detailParts.map(toText).join(' / ')}`;
    }
    lines.push(detail);
  }

  if (items.length > preview.length) {
    lines.push(`...외 ${items.length - preview.length}건`);
  }

  return lines;
}

function formatNestedInventory(data: Record<string, unknown>): string[] {
  const lines: string[] = [];

  if (isRecord(data.nearbyStores)) {
    lines.push(...formatCollection('주변 매장', data.nearbyStores.stores));
  }

  if (isRecord(data.inventory)) {
    lines.push(...formatCollection('재고 매장', data.inventory.stores));
    lines.push(...formatCollection('재고 항목', data.inventory.items));
    lines.push(...formatCollection('재고 상품', data.inventory.products));

    if (Array.isArray(data.inventory.products)) {
      for (const product of data.inventory.products.slice(0, 3)) {
        if (!isRecord(product) || !isRecord(product.storeInventory)) {
          continue;
        }
        lines.push(...formatCollection('상품별 매장 재고', product.storeInventory.stores));
      }
    }
  }

  return lines;
}

function formatDisplayLocation(data: Record<string, unknown>): string[] {
  const state = data.hasLocation === true ? '있음' : data.hasLocation === false ? '없음' : '확인 불가';
  const lines = [`진열 위치: ${state}`];
  if (!Array.isArray(data.locations) || data.locations.length === 0) {
    return lines;
  }

  lines.push(`위치 목록: ${data.locations.length}건`);
  for (const location of data.locations.slice(0, 5)) {
    if (!isRecord(location)) {
      lines.push(`- ${toText(location)}`);
      continue;
    }

    const zoneNo = toText(location.zoneNo);
    const stairNo = toText(location.stairNo);
    const storeErp =
      location.storeErp !== undefined ? ` / storeErp ${toText(location.storeErp)}` : '';
    lines.push(`- 구역 ${zoneNo} / 층 ${stairNo}${storeErp}`);
  }

  if (data.locations.length > 5) {
    lines.push(`...외 ${data.locations.length - 5}건`);
  }

  return lines;
}

function formatProductDetail(data: Record<string, unknown>): string[] {
  const id = data.id ?? data.productId ?? '-';
  const name = data.name ?? data.productName ?? '-';
  const price = data.price ?? '-';
  const soldOut = data.soldOut;

  const lines = [`제품 상세: ${toText(name)} (${toText(id)})`, `가격: ${toText(price)}원`];
  if (typeof soldOut === 'boolean') {
    lines.push(`품절 여부: ${soldOut ? '품절' : '재고 있음'}`);
  }
  return lines;
}

function formatInventory(data: Record<string, unknown>): string[] {
  const lines: string[] = [];

  if (data.selectedProduct === null) {
    return ['상품 후보가 없어 재고 조회를 생략했습니다. 상품명을 확인하세요.'];
  }
  const product = data.selectedProduct ?? data.product;
  if (isRecord(product)) lines.push(`조회 상품: ${toText(product.name)} [${toText(product.id)}]`);
  if (Array.isArray(data.productCandidates) && data.productCandidates.length > 1)
    lines.push(`후보 ${data.productCandidates.length}개 중 위 상품만 조회했습니다. 다른 상품은 ID로 지정하세요.`);
  if (isRecord(data.location) && data.location.source === 'default')
    lines.push('서울 기본 위치를 사용했습니다. --keyword로 매장을 지정하세요.');

  const onlineStock = data.onlineStock;
  if (onlineStock !== undefined) {
    lines.push(`온라인 재고: ${inventoryText(onlineStock)}`);
  }

  const storeInventory = data.storeInventory;
  if (isRecord(storeInventory)) {
    const total = storeInventory.totalStores;
    const inStock = storeInventory.inStockCount;
    const shown = Array.isArray(storeInventory.stores) ? storeInventory.stores.length : undefined;
    lines.push(`검색 매장: ${toText(total)}곳`);
    lines.push(`현재 페이지: 조회 ${toText(shown)}곳 / 재고보유 ${toText(inStock)}곳 / 수량 미확인 ${toText(storeInventory.unknownStockCount)}곳`);
    lines.push(...formatCollection('매장 목록', storeInventory.stores));
  }

  return lines;
}

function formatCompare(data: Record<string, unknown>): string[] {
  const lines: string[] = [];
  if (isRecord(data.bestPrice)) {
    lines.push(
      `최저가 후보: ${toText(data.bestPrice.serviceName)} / ${toText(data.bestPrice.name)} / ${toText(data.bestPrice.price)}원`,
    );
  }
  lines.push(...formatCollection('가격 후보', data.results));
  if (Array.isArray(data.errors) && data.errors.length > 0) {
    lines.push(`서비스 조회 실패: ${data.errors.length}건`);
    for (const error of data.errors) {
      lines.push(isRecord(error)
        ? `- ${toText(error.service)}: ${toText(error.message)}`
        : `- ${toText(error)}`);
    }
  }
  if (typeof data.note === 'string') {
    lines.push(`참고: ${data.note}`);
  }
  return lines;
}

export function renderApiEnvelope(command: string, url: URL, payload: unknown): string {
  if (!isRecord(payload)) {
    return `요청 성공: ${url.pathname}\n${toText(payload)}\n\n원본 JSON은 --json 옵션으로 확인하세요.`;
  }

  const envelope = payload as ApiEnvelope;
  if (envelope.success !== true) {
    return JSON.stringify(payload, null, 2);
  }

  const lines = [`${responseTitle(command, url.pathname, envelope.data)}: ${url.pathname}`];
  lines.push(...formatMeta(envelope.meta));

  if (!isRecord(envelope.data)) {
    lines.push(`응답 데이터: ${toText(envelope.data)}`);
    lines.push('', '원본 JSON은 --json 옵션으로 확인하세요.');
    return lines.join('\n');
  }

  const data = envelope.data;
  if (data.mode === 'inventory_inquiry')
    return [toText(data.notice), ...formatCollection('상품 후보', data.products), ...formatCollection('문의할 지점 후보', data.stores)].join('\n');
  const oy = url.pathname.startsWith('/api/oliveyoung/');
  if (data.provider === 'seoulOpenData') lines.push(toText(data.notice));
  if (data.sourceType === 'official_website')
    lines.push(typeof data.notice === 'string' ? `한국석유공사 오피넷 (원/L) · ${data.notice}` : '한국석유공사 오피넷 전국 평균판매가격 공시 기준 (원/L)');
  if (data.storeSource === 'official_website' || data.storeSource === 'seoul_oa_16070') lines.push(toText(data.storeNotice));
  const theater = Array.isArray(data.theaters) ? data.theaters[0] : data.resolvedTheater;
  if (isRecord(theater) && typeof theater.coordinateSource === 'string')
    lines.push('거리 계산에 ' + theater.coordinateSource + '를 사용했습니다.');

  if (oy && (url.pathname.endsWith('/products') || url.pathname.endsWith('/inventory'))) {
    lines.push(...oliveyoungProducts(data));
  } else if (oy && url.pathname.endsWith('/today-deals')) {
    lines.push(`${toText(data.date)} 오특`);
    if (data.truncated) lines.push('목록을 끝까지 확인하지 못했습니다.');
    lines.push(...formatCollection('브랜드 특가', data.brandDeals));
    lines.push(...formatCollection('오늘의 특가', data.todayDeals));
    if (data.upcomingDeals === null) lines.push('다음 특가 예고를 확인하지 못했습니다.');
    else lines.push(...formatCollection('다음 특가 예고', data.upcomingDeals));
  } else if (url.pathname === '/api/seveneleven/popwords') {
    if (data.available === false) lines.push(toText(data.note));
    else lines.push(...formatCollection('인기 검색어', data.keywords));
  } else if (url.pathname === '/api/seveneleven/catalog') {
    for (const [key, label] of Object.entries({ pages: '카탈로그 상품', issues: '이슈 상품', exhibitions: '기획전' })) {
      const section = data[key];
      if (!isRecord(section) || section.requested === false) continue;
      if (isRecord(section.error)) lines.push(`${label} 조회 불가. ${toText(section.error.message)}`);
      else lines.push(...formatCollection(label, section.items));
    }
  } else if (command === 'jp-product') {
    lines.push(`제품 상세: ${toText(data.name)}`, `가격: ${toText(data.price)} JPY`, `온라인 판매 가능: ${toText(data.onlineAvailable)}`, '매장 재고 미지원');
  } else if (command === 'product') {
    lines.push(...formatProductDetail(data));
  } else if (command === 'inventory') {
    lines.push(...formatInventory(data));
  } else if (command === 'display-location') {
    lines.push(...formatDisplayLocation(data));
  } else if (command === 'compare') {
    lines.push(...formatCompare(data));
  } else if (command === 'emart24-inventory') {
    const candidates = Array.isArray(data.productCandidates) ? data.productCandidates : [];
    const chosen = candidates.find((item) => isRecord(item) && item.pluCd === data.pluCd);
    const name = (isRecord(data.goodsInfo) && data.goodsInfo.goodsNm) ||
      (isRecord(chosen) && chosen.goodsName) || data.keyword || '상품';
    lines.push(`선택 상품: ${toText(name)} [${toText(data.pluCd)}]`);
    if (data.selectionReason === 'first_candidate') {
      lines.push('일치하는 상품명이 없어 첫 번째 후보를 선택했습니다. 상품 코드를 확인하세요.');
    }
    if (isRecord(data.summary)) {
      const { requestedStoreCount, confirmedStoreCount, inStockCount, outOfStockCount, unknownStockCount, unknownStoreCodes } = data.summary;
      lines.push(`요청 ${toText(requestedStoreCount)}곳 중 수량 확인 ${toText(confirmedStoreCount)}곳 (재고 있음 ${toText(inStockCount)}곳, 0개 ${toText(outOfStockCount)}곳), 미확인 ${toText(unknownStockCount)}곳`);
      if (Array.isArray(unknownStoreCodes) && unknownStoreCodes.length > 0)
        lines.push(`미확인 매장 코드: ${unknownStoreCodes.map(toText).join(', ')}`);
    }
    lines.push(...formatCollection('매장별 재고', data.stores));
    if (Array.isArray(data.missingStores) && data.missingStores.length)
      lines.push(...formatCollection('수량 응답이 없는 매장', data.missingStores));
  } else if (command === 'cu-inventory') {
    const cuStores = isRecord(data.nearbyStores) ? data.nearbyStores : undefined;
    if (isRecord(data.inventory) && data.inventory.available === false)
      lines.push(`재고 조회 불가: ${toText(data.inventory.unavailableReason)} 포켓CU에서 확인하세요.`);
    if (cuStores?.available === false)
      lines.push(`매장 조회 불가: ${toText(cuStores.unavailableReason)}`);
    if (cuStores?.stockItemCode) {
      lines.push(`선택 상품: ${toText(cuStores.stockItemName)} [${toText(cuStores.stockItemCode)}]`);
      if (cuStores.selectionReason === 'first_candidate')
        lines.push('일치하는 상품명이 없어 첫 번째 후보를 선택했습니다. 상품 코드를 확인하세요.');
    }
    if (data.locationSource === 'default_seoul')
      lines.push('지정한 위치가 없어 서울 기본 위치를 사용했습니다. --storeKeyword로 매장을 지정하세요.');
    if (data.locationSource === 'store_keyword' && Number(cuStores?.count) > 0)
      lines.push('매장 주소를 좌표로 확인하지 못해 매장 정보만 표시합니다. --lat과 --lng로 위치를 지정하세요.');
    if (data.locationSource === 'skipped' && cuStores?.available !== false)
      lines.push('매장 조회를 생략했습니다. 지점별 재고 수량은 확인하지 않았습니다.');
    if (isRecord(cuStores?.summary) && Number(cuStores.count) > 0) {
      const { inStockCount, outOfStockCount, unknownStockCount } = cuStores.summary;
      lines.push(`재고 있음 ${toText(inStockCount)}곳, 0개 ${toText(outOfStockCount)}곳, 미확인 ${toText(unknownStockCount)}곳`);
    }
    lines.push(
      ...formatCollection(
        '매장 목록',
        isRecord(data.nearbyStores) ? data.nearbyStores.stores : undefined,
      ),
    );
    lines.push(
      ...formatCollection('재고 항목', isRecord(data.inventory) ? data.inventory.items : undefined),
    );
  } else if (command.endsWith('-inventory')) {
    lines.push(...formatNestedInventory(data));
    if (command === 'gs25-inventory' && typeof data.note === 'string') lines.push(`안내: ${data.note}`);
    if (command === 'seveneleven-inventory') {
      if (isRecord(data.inventory) && typeof data.inventory.confirmedStoreCount === 'number')
        lines.push(`수량 확인 ${data.inventory.confirmedStoreCount}곳, 미확인 ${toText(data.inventory.unknownStoreCount)}곳`);
      if (typeof data.note === 'string') lines.push(`안내: ${data.note}`);
      if (isRecord(data.stockError) && typeof data.stockError.message === 'string')
        lines.push(`재고 조회 오류: ${data.stockError.message}`);
    }
  } else {
    if (command === 'products' && data.totalCount === null && typeof data.note === 'string') lines.push(`안내: ${data.note}`);
    if (command === 'cu-stores' && data.locationSource === 'default_seoul')
      lines.push('서울 기본 위치에서 찾았습니다. 다른 지역은 매장명이나 --lat과 --lng를 함께 입력하세요.');
    lines.push(...formatCollection('유가 목록', data.prices));
    lines.push(...formatCollection('주유소 목록', data.stations));
    if (isRecord(data.station)) {
      lines.push(...formatCollection('주유소', [data.station]));
      lines.push(...formatCollection('유가 목록', data.station.prices));
    } else if (command === 'opinet-station' && data.station === null) {
      lines.push('해당 주유소 정보를 찾지 못했습니다.');
    }
    lines.push(...formatCollection('제품 목록', data.products));
    lines.push(...formatCollection('매장 목록', data.stores));
    lines.push(...formatCollection('극장 목록', data.theaters));
    lines.push(...formatCollection('극장 목록', data.cinemas));
    lines.push(...formatCollection('장소 목록', data.places));
    lines.push(...formatCollection('영화 목록', data.movies));
    lines.push(...formatCollection('시간표', data.timetable));
    lines.push(...formatCollection('좌석 목록', data.seats));
    lines.push(...formatCollection('상영 목록', data.showtimes));
    if (Array.isArray(data.failedCinemas) && data.failedCinemas.length > 0) {
      lines.push(`일부 극장 조회 실패: ${data.failedCinemas.map(toText).join(', ')}`);
    }

    if (lines.length <= 2) {
      const summaryEntries = Object.entries(data)
        .filter(
          ([, value]) =>
            typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean',
        )
        .slice(0, 8);

      for (const [key, value] of summaryEntries) {
        lines.push(`${key}: ${toText(value)}`);
      }
    }
  }

  if (command.startsWith('jp-')) {
    lines.push('일본 매장 재고 미지원', `page: ${toText(data.page)} / hasNext: ${toText(data.hasNext)}`, toText(data.note));
  }

  lines.push('', '원본 JSON은 --json 옵션으로 확인하세요.');
  return lines.join('\n');
}
