/**
 * 인터랙티브 CLI 상품/극장 조회 절차
 */

import { safeMessage } from './apiFailure.js';
import { pickFromList } from '../cliPicker.js';
import { isRecord, parseDaisoProducts, toText } from '../utils/cliInteractiveHelpers.js';
import type { InteractiveCliDeps, InteractivePrompt, InteractiveStore, InteractiveTheater, WriteFn } from './interactiveTypes.js';
import { askNonEmpty } from './interactivePrompt.js';
import { fetchEnvelope } from './interactiveFetch.js';
import { cuStoreStock, oliveyoungStoreStock, printCuStock, printOliveyoungStock, quantityText } from './interactiveStoreInventory.js';

interface OliveyoungProductPreview {
  goodsNumber: string;
  goodsName: string;
  priceToPay: number;
  source: Record<string, unknown>;
}

interface CuInventoryPreview {
  itemCode: string;
  itemName: string;
  price: number;
}

interface LotteCinemaMoviePreview {
  movieId: string;
  movieName: string;
}

interface LotteCinemaSeatPreview {
  movieName: string;
  screenName: string;
  startTime: string;
  remainingSeats: string;
  totalSeats: string;
}

export function parseLotteCinemaTheaters(payload: unknown): InteractiveTheater[] {
  if (!isRecord(payload) || payload.success !== true || !isRecord(payload.data)) {
    return [];
  }

  const theaters = payload.data.theaters;
  if (!Array.isArray(theaters)) {
    return [];
  }

  return theaters
    .filter((entry): entry is Record<string, unknown> => isRecord(entry))
    .map((entry) => ({
      theaterId: toText(entry.theaterId),
      name: toText(entry.theaterName),
      address: toText(entry.address),
      distanceKm: toText(entry.distanceKm),
    }))
    .filter((entry) => entry.theaterId.length > 0 && entry.name.length > 0);
}

export function printTheaterDetail(writeOut: WriteFn, theater: InteractiveTheater): void {
  writeOut('');
  writeOut('[선택한 극장 정보]');
  writeOut(`- 극장명: ${theater.name}`);
  writeOut(`- 극장 ID: ${theater.theaterId}`);
  writeOut(`- 주소: ${theater.address || '정보 없음'}`);
  writeOut(`- 거리: ${theater.distanceKm ? `${theater.distanceKm}km` : '정보 없음'}`);
  writeOut('');
}

export async function runLotteCinemaSearch(
  deps: InteractiveCliDeps,
  prompt: InteractivePrompt,
  theater: InteractiveTheater,
): Promise<void> {
  const playDate = await askNonEmpty(prompt, '조회 날짜를 입력하세요 (YYYYMMDD): ');
  const payload = await fetchEnvelope(deps.fetchImpl, '/api/lottecinema/movies', {
    playDate,
    theaterId: theater.theaterId,
  });

  if (!isRecord(payload) || payload.success !== true || !isRecord(payload.data)) {
    deps.writeOut('롯데시네마 응답을 해석하지 못했습니다.');
    return;
  }

  const moviesRaw = payload.data.movies;
  const showtimesRaw = payload.data.showtimes;
  const movies: LotteCinemaMoviePreview[] = Array.isArray(moviesRaw)
    ? moviesRaw
        .filter((entry): entry is Record<string, unknown> => isRecord(entry))
        .map((entry) => ({
          movieId: toText(entry.movieId),
          movieName: toText(entry.movieName),
        }))
        .filter((entry) => entry.movieId.length > 0 && entry.movieName.length > 0)
    : [];
  const seats: LotteCinemaSeatPreview[] = Array.isArray(showtimesRaw)
    ? showtimesRaw
        .filter((entry): entry is Record<string, unknown> => isRecord(entry))
        .map((entry) => ({
          movieName: toText(entry.movieName),
          screenName: toText(entry.screenName),
          startTime: toText(entry.startTime),
          remainingSeats: toText(entry.remainingSeats),
          totalSeats: toText(entry.totalSeats),
        }))
        .filter((entry) => entry.movieName.length > 0)
    : [];

  deps.writeOut('');
  deps.writeOut('[롯데시네마 상영 결과]');
  deps.writeOut(`- 극장: ${theater.name}`);
  deps.writeOut(`- 날짜: ${playDate}`);
  deps.writeOut(`- 상영 영화 수: ${movies.length}`);

  if (movies.length === 0) {
    deps.writeOut('- 상영 중인 영화가 없습니다.');
  } else {
    for (const movie of movies.slice(0, 10)) {
      deps.writeOut(`- 영화: ${movie.movieName} (${movie.movieId})`);
    }
    if (movies.length > 10) {
      deps.writeOut(`- 영화: ...외 ${movies.length - 10}편`);
    }
  }

  if (seats.length === 0) {
    deps.writeOut('- 회차/좌석 정보가 없습니다.');
    return;
  }

  deps.writeOut('- 회차/좌석:');
  for (const seat of seats.slice(0, 15)) {
    deps.writeOut(
      `  ${seat.startTime} | ${seat.movieName} | ${seat.screenName || '상영관 정보 없음'} | ${seat.remainingSeats}/${seat.totalSeats}`,
    );
  }
  if (seats.length > 15) {
    deps.writeOut(`  ...외 ${seats.length - 15}건`);
  }
}

export async function runDaisoItemSearch(
  deps: InteractiveCliDeps,
  prompt: InteractivePrompt,
  store: InteractiveStore,
  initialKeyword?: string,
): Promise<void> {
  const keyword = initialKeyword && initialKeyword.trim().length > 0
    ? initialKeyword.trim()
    : await askNonEmpty(prompt, '찾을 상품 키워드를 입력하세요: ');
  const productsPayload = await fetchEnvelope(deps.fetchImpl, '/api/daiso/products', {
    q: keyword,
    pageSize: '10',
  });

  const products = parseDaisoProducts(productsPayload);
  if (products.length === 0) {
    deps.writeOut('검색된 다이소 상품이 없습니다.');
    return;
  }

  const selectedProduct = await pickFromList({
    prompt,
    writeOut: deps.writeOut,
    title: '[상품 선택]',
    emptyText: '검색된 다이소 상품이 없습니다.',
    cancelText: '상품 선택을 취소했습니다.',
    items: products,
    renderItem: (product, index) =>
      `${index + 1}. ${product.name} (${product.price}원, ID: ${product.id})`,
    filterText: (product) => `${product.name} ${product.id}`,
    indexText: '입력: 번호 선택 | /키워드 필터 | all 전체보기 | 0 취소',
  });
  if (!selectedProduct) {
    return;
  }
  const inventoryPayload = await fetchEnvelope(deps.fetchImpl, '/api/daiso/inventory', {
    productId: selectedProduct.id,
    keyword: store.name,
    pageSize: '50',
  });

  if (!isRecord(inventoryPayload) || inventoryPayload.success !== true || !isRecord(inventoryPayload.data)) {
    deps.writeOut('재고 응답을 해석하지 못했습니다.');
    return;
  }

  const storeInventory = inventoryPayload.data.storeInventory;
  if (!isRecord(storeInventory) || !Array.isArray(storeInventory.stores)) {
    deps.writeOut('매장 재고 데이터가 없습니다.');
    return;
  }

  const match = storeInventory.stores.find((entry) => {
    if (!isRecord(entry)) {
      return false;
    }
    const storeName = toText(entry.storeName);
    return storeName === store.name || storeName.includes(store.name);
  });

  deps.writeOut('');
  deps.writeOut('[재고 결과]');
  deps.writeOut(`- 상품: ${selectedProduct.name}`);
  deps.writeOut(`- 매장: ${store.name}`);

  if (isRecord(match)) {
    const quantity = typeof match.quantity === 'number' && Number.isFinite(match.quantity) && match.quantity >= 0
      ? String(match.quantity) : '확인 불가';
    deps.writeOut(`- 재고 수량: ${quantity}`);
    return;
  }

  deps.writeOut('- 선택 매장에 대한 재고 정보를 찾지 못했습니다.');
}

export async function runOliveyoungItemSearch(
  deps: InteractiveCliDeps,
  prompt: InteractivePrompt,
  store: InteractiveStore,
): Promise<void> {
  const keyword = await askNonEmpty(prompt, '찾을 상품 키워드를 입력하세요: ');
  const payload = await fetchEnvelope(deps.fetchImpl, '/api/oliveyoung/inventory', {
    keyword,
    storeKeyword: store.name,
    size: '10',
  });

  if (!isRecord(payload) || payload.success !== true || !isRecord(payload.data)) {
    deps.writeOut('재고 응답을 해석하지 못했습니다.');
    return;
  }

  const inventory = payload.data.inventory;
  if (!isRecord(inventory) || !Array.isArray(inventory.products)) {
    deps.writeOut('올리브영 상품 데이터가 없습니다.');
    return;
  }

  const products: OliveyoungProductPreview[] = inventory.products
    .filter((entry): entry is Record<string, unknown> => isRecord(entry))
    .map((entry) => ({
      goodsNumber: toText(entry.goodsNumber),
      goodsName: toText(entry.goodsName),
      priceToPay: Number.parseInt(toText(entry.priceToPay), 10) || 0,
      source: entry,
    }))
    .filter((entry) => entry.goodsName.length > 0);

  deps.writeOut('');
  deps.writeOut('[재고 결과]');
  deps.writeOut(`- 매장: ${store.name}`);
  deps.writeOut(`- 검색어: ${keyword}`);

  if (products.length === 0) {
    deps.writeOut('- 검색된 상품이 없습니다.');
    return;
  }

  const selected = await pickFromList({
    prompt,
    writeOut: deps.writeOut,
    title: '[상품 선택]',
    emptyText: '검색된 상품이 없습니다.',
    cancelText: '상품 선택을 취소했습니다.',
    items: products,
    renderItem: (product, index) =>
      `${index + 1}. ${product.goodsName} (${product.priceToPay}원, 남은수량 ${quantityText(oliveyoungStoreStock(product.source, store)?.remainQuantity)})`,
    filterText: (product) => `${product.goodsName} ${product.goodsNumber}`,
    indexText: '입력: 번호 선택 | /키워드 필터 | all 전체보기 | 0 취소',
  });

  if (!selected) {
    return;
  }

  deps.writeOut(`- 상품: ${selected.goodsName}`);
  deps.writeOut(`- 가격: ${selected.priceToPay}원`);
  let match = oliveyoungStoreStock(selected.source, store);
  if (!isRecord(selected.source.storeInventory) && selected.goodsNumber) {
    try {
      const refreshed = await fetchEnvelope(deps.fetchImpl, '/api/oliveyoung/inventory', {
        keyword: selected.goodsName, storeKeyword: store.name, size: '10',
      });
      if (isRecord(refreshed) && refreshed.success === true && isRecord(refreshed.data)
        && isRecord(refreshed.data.inventory) && Array.isArray(refreshed.data.inventory.products)) {
        const product = refreshed.data.inventory.products.find((entry: unknown) =>
          isRecord(entry) && toText(entry.goodsNumber) === selected.goodsNumber);
        match = oliveyoungStoreStock(product, store);
      }
    } catch {
      // 재조회 실패는 품절로 단정하지 않는다.
    }
  }
  printOliveyoungStock(deps.writeOut, match);
}

export async function runCuItemSearch(
  deps: InteractiveCliDeps,
  prompt: InteractivePrompt,
  store: InteractiveStore,
): Promise<void> {
  const keyword = await askNonEmpty(prompt, '찾을 상품 키워드를 입력하세요: ');
  const payload = await fetchEnvelope(deps.fetchImpl, '/api/cu/inventory', {
    keyword,
    storeKeyword: store.name,
    size: '10',
    storeLimit: '10',
  });

  if (!isRecord(payload) || payload.success !== true || !isRecord(payload.data)) {
    deps.writeOut('재고 응답을 해석하지 못했습니다.');
    return;
  }

  const inventory = payload.data.inventory;
  if (!isRecord(inventory) || !Array.isArray(inventory.items)) {
    deps.writeOut('CU 상품 데이터가 없습니다.');
    return;
  }

  if (inventory.available === false) {
    deps.writeOut(`CU 재고를 확인할 수 없습니다. ${safeMessage(toText(inventory.unavailableReason))}`);
    deps.writeOut('포켓CU에서 재고를 확인하세요.');
    return;
  }
  const nearbyStores = payload.data.nearbyStores;
  if (isRecord(nearbyStores) && nearbyStores.available === false)
    deps.writeOut(`매장 수량을 확인하지 못했습니다. ${safeMessage(toText(nearbyStores.unavailableReason))}`);

  const items: CuInventoryPreview[] = inventory.items
    .filter((entry): entry is Record<string, unknown> => isRecord(entry))
    .map((entry) => ({
      itemCode: toText(entry.itemCode),
      itemName: toText(entry.itemName),
      price: Number.parseInt(toText(entry.price), 10) || 0,
    }))
    .filter((entry) => entry.itemName.length > 0);

  deps.writeOut('');
  deps.writeOut('[재고 결과]');
  deps.writeOut(`- 매장: ${store.name}`);
  deps.writeOut(`- 검색어: ${keyword}`);

  if (items.length === 0) {
    deps.writeOut('- 검색된 상품이 없습니다.');
    return;
  }

  const selected = await pickFromList({
    prompt,
    writeOut: deps.writeOut,
    title: '[상품 선택]',
    emptyText: '검색된 상품이 없습니다.',
    cancelText: '상품 선택을 취소했습니다.',
    items,
    renderItem: (item, index) => `${index + 1}. ${item.itemName} (${item.price}원)`,
    filterText: (item) => `${item.itemName} ${item.itemCode}`,
    indexText: '입력: 번호 선택 | /키워드 필터 | all 전체보기 | 0 취소',
  });

  if (!selected) {
    return;
  }

  deps.writeOut(`- 상품: ${selected.itemName}`);
  deps.writeOut(`- 가격: ${selected.price}원`);
  let stockPayload: unknown = payload;
  const nearby = payload.data.nearbyStores;
  if (!isRecord(nearby) || nearby.stockItemCode !== selected.itemCode) {
    try {
      stockPayload = await fetchEnvelope(deps.fetchImpl, '/api/cu/inventory', {
        keyword: selected.itemName, storeKeyword: store.name, size: '10', storeLimit: '10',
      });
    } catch {
      stockPayload = undefined;
    }
  }
  printCuStock(deps.writeOut, cuStoreStock(stockPayload, selected.itemCode, store));
}
