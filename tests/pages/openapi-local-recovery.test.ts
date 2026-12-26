import { expect, it } from 'vitest';
import { generateFullOpenApiSpec } from '../../src/pages/openapi.js';

const spec = generateFullOpenApiSpec('https://daiso.local.invalid');

it.each([
  ['products', 'ProductSearch', 'products'],
  ['stores', 'StoreSearch', 'stores'],
  ['inventory', 'Inventory', 'stockAvailable'],
  ['popwords', 'Popwords', 'keywords'],
  ['catalog', 'Catalog', 'exhibitions'],
])('세븐일레븐 %s의 성공 응답이 같은 서비스의 실제 필드로 연결된다', (path, name, key) => {
  const schema = 'SevenEleven' + name + 'Response';
  expect(spec).toHaveProperty(
    [
      'paths',
      '/api/seveneleven/' + path,
      'get',
      'responses',
      '200',
      'content',
      'application/json',
      'schema',
      '$ref',
    ],
    '#/components/schemas/' + schema,
  );
  expect(spec).toHaveProperty([
    'components',
    'schemas',
    schema,
    'properties',
    'data',
    'properties',
    key,
  ]);
});

it('부분 조회, 수량 미확인, 공시 기준과 좌표 출처를 구분한다', () => {
  const fields = (name: string) => [
    'components',
    'schemas',
    name + 'Response',
    'properties',
    'data',
    'properties',
  ];
  expect(spec).toHaveProperty(
    [
      ...fields('SevenElevenStoreSearch'),
      'stores',
      'items',
      'properties',
      'deliveryEnabled',
      'nullable',
    ],
    true,
  );
  expect(spec).toHaveProperty(
    [...fields('SevenElevenPopwords'), 'reason', 'enum'],
    ['upstream_empty'],
  );
  expect(spec).toHaveProperty([...fields('CuStoreSearch'), 'partial', 'type'], 'boolean');
  expect(spec).toHaveProperty(
    [...fields('Emart24Inventory'), 'missingStores', 'items', 'properties', 'bizQty', 'nullable'],
    true,
  );
  expect(spec).toHaveProperty('components.schemas.CgvTheater.properties.coordinateSource');
  expect(spec).toHaveProperty([
    'paths',
    '/api/opinet/average',
    'get',
    'responses',
    '200',
    'content',
    'application/json',
    'schema',
    'properties',
    'data',
    'properties',
    'prices',
    'items',
    'properties',
    'tradeDate',
  ]);
});

it('CU 좌표와 수량, 가격, 서비스 여부의 미확인 값을 스키마에 명시한다', () => {
  for (const [schema, fields] of [
    ['CuStore', ['latitude', 'longitude', 'stock', 'distanceM', 'pickupYn', 'reserveYn', 'deliveryYn']],
    ['CuInventoryItem', ['price', 'pickupYn', 'reserveYn', 'deliveryYn']],
  ] as const) {
    for (const field of fields) {
      expect(spec).toHaveProperty(
        ['components', 'schemas', schema, 'properties', field, 'type'],
        expect.arrayContaining(['null']),
      );
    }
  }
});
