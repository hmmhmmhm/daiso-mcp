/**
 * OpenAPI 페이지 테스트
 */

import { describe, it, expect } from 'vitest';
import {
  generateOpenApiSpec,
  generateFullOpenApiSpec,
  createFullOpenApiJsonResponse,
  createFullOpenApiYamlResponse,
  createOpenApiJsonResponse,
  createOpenApiYamlResponse,
  __testOnlyJsonToYaml,
} from '../../src/pages/openapi.js';
import { ACTION_QUERY_ACTIONS } from '../../src/api/actionsProxy.js';
import { ACTION_QUERY_PARAMETERS } from '../../src/pages/openapiSpecActionParameters.js';

describe('OpenAPI 페이지', () => {
  it('Actions 파라미터 모듈은 필수 action enum 계약을 제공한다', () => {
    const actionParameter = ACTION_QUERY_PARAMETERS.find(
      (parameter) => parameter.name === 'action',
    );

    expect(actionParameter).toMatchObject({
      in: 'query',
      required: true,
    });
    expect(actionParameter?.schema.enum).toEqual(ACTION_QUERY_ACTIONS);
  });

  it('장소 검색의 시작 위치는 전체 스펙과 Actions 모두 1만 허용한다', () => {
    const full = generateFullOpenApiSpec('https://example.com') as {
      paths: Record<string, { get: { parameters: Array<{ name: string }> } }>;
    };
    const places = full.paths['/api/places/search'].get.parameters;
    for (const parameters of [places, ACTION_QUERY_PARAMETERS]) {
      expect(parameters.filter((parameter) => parameter.name === 'start')).toEqual([
        expect.objectContaining({ required: false, schema: { type: 'integer', enum: [1], default: 1 } }),
      ]);
    }
  });

  it('OpenAI Actions용 OpenAPI 스펙 객체를 생성한다', () => {
    const spec = generateOpenApiSpec('https://example.com') as {
      openapi: string;
      servers: Array<{ url: string }>;
      paths: Record<
        string,
        {
          get: {
            parameters: Array<{ name: string; description?: string }>;
          };
        }
      >;
    };

    expect(spec.openapi).toBe('3.1.0');
    expect(spec.servers[0].url).toBe('https://example.com');
    expect(spec.paths['/api/actions/query']).toBeDefined();
    expect(spec.paths['/api/daiso/products']).toBeUndefined();
    expect((spec as { info: { description: string } }).info.description).toContain(
      '브랜드명이 요청 앞부분에 나오면 뒤의 상품/재고 요청까지 같은 브랜드로 해석',
    );
    expect(
      spec.paths['/api/actions/query'].get.parameters.find(
        (parameter) => parameter.name === 'action',
      )?.description?.length,
    ).toBeLessThan(700);
    expect(
      spec.paths['/api/actions/query'].get.parameters.some(
        (parameter) => parameter.name === 'itemCode',
      ),
    ).toBe(true);
    expect(
      spec.paths['/api/actions/query'].get.parameters.find(
        (parameter) => parameter.name === 'productId',
      )?.description,
    ).toContain('상품명만 알면 먼저 daisoSearchProducts');
    expect(
      spec.paths['/api/actions/query'].get.parameters.find(
        (parameter) => parameter.name === 'storeCode',
      )?.description,
    ).toContain('storeInventory.stores[].storeCode');
    expect(
      spec.paths['/api/actions/query'].get.parameters.find(
        (parameter) => parameter.name === 'storeName',
      )?.description,
    ).not.toContain('lottemart');
    expect(
      spec.paths['/api/actions/query'].get.parameters.some(
        (parameter) => parameter.name === 'location',
      ),
    ).toBe(true);
    expect(
      spec.paths['/api/actions/query'].get.parameters.some(
        (parameter) => parameter.name === 'services',
      ),
    ).toBe(true);
    expect(
      spec.paths['/api/actions/query'].get.parameters.find(
        (parameter) => parameter.name === 'action',
      )?.schema.enum,
    ).toContain('submitDeveloperRequest');
    expect(
      spec.paths['/api/actions/query'].get.parameters.some(
        (parameter) => parameter.name === 'description',
      ),
    ).toBe(true);
  });

  it('영화관 6개 경로와 공통 액션은 원본 거절, 한도, 장애, 시간 초과를 명시한다', () => {
    type Spec = { paths: Record<string, { get: { responses: Record<string, unknown> } }> };
    const actions = generateOpenApiSpec('https://example.com') as Spec;
    const full = generateFullOpenApiSpec('https://example.com') as Spec;
    const paths = [actions.paths['/api/actions/query']];
    for (const service of ['megabox', 'lottecinema']) {
      for (const route of ['theaters', 'movies', 'seats']) {
        paths.push(full.paths[`/api/${service}/${route}`]);
      }
    }
    for (const path of paths) {
      for (const status of ['429', '502', '503', '504']) {
        expect(path.get.responses[status]).toMatchObject({
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
        });
      }
    }
  });

  it('전체 OpenAPI 스펙 객체를 생성한다', () => {
    const spec = generateFullOpenApiSpec('https://example.com') as {
      openapi: string;
      servers: Array<{ url: string }>;
      paths: Record<string, unknown>;
    };

    expect(spec.openapi).toBe('3.1.0');
    expect(spec.servers[0].url).toBe('https://example.com');
    expect(spec.paths['/api/daiso/products']).toBeDefined();
    expect(spec.paths['/api/compare/products']).toBeDefined();
    expect(spec.paths['/api/daiso/display-location']).toBeDefined();
    expect(
      (
        spec.paths['/api/daiso/stores'] as {
          get: { description: string };
        }
      ).get.description,
    ).toContain('storeCode는 /api/daiso/inventory 응답에서 확인');
    expect(
      (
        spec.paths['/api/daiso/inventory'] as {
          get: { description: string };
        }
      ).get.description,
    ).toContain('storeCode 없이 productId만으로 호출할 수');
    expect(spec.paths['/api/oliveyoung/stores']).toBeDefined();
    expect(spec.paths['/api/oliveyoung/products']).toBeDefined();
    expect(
      (
        spec.paths['/api/oliveyoung/inventory'] as {
          get: { description: string };
        }
      ).get.description,
    ).toContain('storeInventory');
    expect(
      (
        spec.paths['/api/oliveyoung/inventory'] as {
          get: { parameters: Array<{ name: string }> };
        }
      ).get.parameters.map((parameter) => parameter.name),
    ).toEqual(expect.arrayContaining(['timeoutMs', 'stockCheckLimit']));
    expect(spec.paths['/api/cu/stores']).toBeDefined();
    expect(spec.paths['/api/cu/inventory']).toBeDefined();
    expect(
      (
        spec.paths['/api/cu/inventory'] as {
          get: { parameters: Array<{ name: string }> };
        }
      ).get.parameters.map((parameter) => parameter.name),
    ).toContain('storeCheck');
    expect(spec.paths['/api/emart24/stores']).toBeDefined();
    expect(spec.paths['/api/emart24/products']).toBeDefined();
    expect(spec.paths['/api/emart24/inventory']).toBeDefined();
    expect(spec.paths['/api/lottemart/stores']).toBeUndefined();
    expect(spec.paths['/api/lottemart/products']).toBeUndefined();
    expect(spec.paths['/api/gs25/stores']).toBeDefined();
    expect(spec.paths['/api/gs25/products']).toBeDefined();
    expect(spec.paths['/api/gs25/inventory']).toBeDefined();
    expect(
      (
        spec.paths['/api/emart24/inventory'] as { get: { parameters: Array<{ name: string }> } }
      ).get.parameters.some((parameter) => parameter.name === 'storeKeyword'),
    ).toBe(true);
    expect(
      (
        spec.paths['/api/gs25/inventory'] as { get: { parameters: Array<{ name: string }> } }
      ).get.parameters.some((parameter) => parameter.name === 'itemCode'),
    ).toBe(true);
    expect(spec.paths['/api/seveneleven/products']).toBeDefined();
    expect(spec.paths['/api/seveneleven/stores']).toBeDefined();
    expect(spec.paths['/api/seveneleven/inventory']).toBeDefined();
    expect(spec.paths['/api/seveneleven/popwords']).toBeDefined();
    expect(spec.paths['/api/seveneleven/catalog']).toBeDefined();
    expect(spec.paths['/api/places/search']).toBeDefined();
    expect(spec.paths['/api/opinet/average']).toBeDefined();
    expect(spec.paths['/api/opinet/lowest']).toBeDefined();
    expect(spec.paths['/api/opinet/stations/around']).toBeDefined();
    expect(spec.paths['/api/opinet/station']).toBeDefined();
    expect(spec.paths['/api/feedback/requests']).toBeDefined();
    expect(spec.paths['/api/megabox/theaters']).toBeDefined();
    expect(spec.paths['/api/megabox/movies']).toBeDefined();
    expect(spec.paths['/api/megabox/seats']).toBeDefined();
    expect(
      (
        spec.paths['/api/megabox/theaters'] as { get: { parameters: Array<{ name: string }> } }
      ).get.parameters.some((parameter) => parameter.name === 'keyword'),
    ).toBe(true);
    expect(
      (
        spec.paths['/api/megabox/movies'] as {
          get: { description: string };
        }
      ).get.description,
    ).toContain('가장 가까운 지점');
    expect(spec.paths['/api/lottecinema/theaters']).toBeDefined();
    expect(spec.paths['/api/lottecinema/movies']).toBeDefined();
    expect(spec.paths['/api/lottecinema/seats']).toBeDefined();
    expect(
      (
        spec.paths['/api/lottecinema/theaters'] as {
          get: { parameters: Array<{ name: string }> };
        }
      ).get.parameters.some((parameter) => parameter.name === 'keyword'),
    ).toBe(true);
    expect(
      (
        spec.paths['/api/lottecinema/movies'] as {
          get: { description: string };
        }
      ).get.description,
    ).toContain('최근접 지점');
    expect(spec.paths['/api/cgv/theaters']).toBeDefined();
    expect(spec.paths['/api/cgv/movies']).toBeDefined();
    expect(spec.paths['/api/cgv/timetable']).toBeDefined();
    expect(
      (
        spec.paths['/api/cgv/theaters'] as { get: { parameters: Array<{ name: string }> } }
      ).get.parameters.some((parameter) => parameter.name === 'keyword'),
    ).toBe(true);
    expect(
      (
        spec.paths['/api/cgv/movies'] as {
          get: { description: string };
        }
      ).get.description,
    ).toContain('최근접 극장');
  });

  it('OpenAPI JSON 응답을 생성한다', async () => {
    const response = createOpenApiJsonResponse('https://example.com');

    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');

    const body = await response.json();
    expect(body.openapi).toBe('3.1.0');
  });

  it('OpenAPI YAML 응답을 생성한다', async () => {
    const response = createOpenApiYamlResponse('https://example.com');

    expect(response.headers.get('Content-Type')).toBe('text/yaml; charset=utf-8');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');

    const body = await response.text();
    expect(body).toContain('openapi: 3.1.0');
    expect(body).toContain('servers:');
    expect(body).toContain('paths:');
    expect(body).toContain('description: |');
  });

  it('전체 OpenAPI JSON/YAML 응답을 생성한다', async () => {
    const jsonResponse = createFullOpenApiJsonResponse('https://example.com');
    const yamlResponse = createFullOpenApiYamlResponse('https://example.com');

    const jsonBody = await jsonResponse.json();
    const yamlBody = await yamlResponse.text();

    expect(jsonBody.paths['/api/daiso/products']).toBeDefined();
    expect(yamlBody).toContain('/api/daiso/products');
  });

  it('YAML에서 날짜와 숫자형 코드, null 문자열, 응답 키의 타입을 유지한다', async () => {
    const yaml = await createOpenApiYamlResponse('https://example.com').text();
    expect(yaml).toContain('"200":');
    expect(yaml).toContain('example: "2026-03-10"');
    expect(yaml).toContain('description: |-');
    for (const value of ['00123', '', 'null', '20261226', 'yes', 'false', '30.5', '예시 ', '원문\n']) {
      expect(__testOnlyJsonToYaml(value)).toBe(JSON.stringify(value));
    }
    expect(__testOnlyJsonToYaml({ '123': [], 'a:b': {}, type: ['number', 'null'] })).toBe(
      '\n"123": []\n"a:b": {}\ntype:\n  - number\n  - "null"',
    );
    expect(__testOnlyJsonToYaml('가\n\n나')).toBe('|-\n  가\n\n  나');
  });

  it('jsonToYaml 보조 함수의 예외 분기를 처리한다', () => {
    expect(__testOnlyJsonToYaml(null)).toBe('null');
    expect(__testOnlyJsonToYaml(123n)).toBe('123');
    expect(__testOnlyJsonToYaml([])).toBe('[]');
    expect(__testOnlyJsonToYaml({})).toBe('{}');
    expect(__testOnlyJsonToYaml('a:b')).toBe('"a:b"');
  });
});
