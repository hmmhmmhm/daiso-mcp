/**
 * OpenAPI 컴포넌트 스키마 정의
 */

import { OPENAPI_CGV_COMPONENT_SCHEMAS } from './openapiSpecComponentsCgv.js';
import { OPENAPI_CU_COMPONENT_SCHEMAS } from './openapiSpecComponentsCu.js';
import { OPENAPI_DAISO_OLIVEYOUNG_COMPONENT_SCHEMAS } from './openapiSpecComponentsDaisoOliveyoung.js';
import { OPENAPI_EMART24_COMPONENT_SCHEMAS } from './openapiSpecComponentsEmart24.js';
import { OPENAPI_GS25_COMPONENT_SCHEMAS } from './openapiSpecComponentsGs25.js';
import { OPENAPI_LOTTECINEMA_COMPONENT_SCHEMAS } from './openapiSpecComponentsLottecinema.js';
import { OPENAPI_MEGABOX_COMPONENT_SCHEMAS } from './openapiSpecComponentsMegabox.js';
import { OPENAPI_SEVENELEVEN_COMPONENT_SCHEMAS } from './openapiSpecComponentsSeveneleven.js';

const errorContent = {
  'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
};

/** 원본 진단을 제공하는 경로에서만 공통 오류를 표시합니다. */
export const UPSTREAM_ERROR_RESPONSES = {
  '429': { description: '요청 한도 초과', content: errorContent },
  '502': { description: '원본 접근 거절 또는 응답 확인 실패', content: errorContent },
  '503': { description: '원본 서비스 일시 장애', content: errorContent },
  '504': { description: '원본 조회 시간 초과', content: errorContent },
};

export const OPENAPI_COMPONENTS = {
  schemas: {
    ...OPENAPI_DAISO_OLIVEYOUNG_COMPONENT_SCHEMAS,
    ...OPENAPI_MEGABOX_COMPONENT_SCHEMAS,
    ...OPENAPI_CU_COMPONENT_SCHEMAS,
    ...OPENAPI_EMART24_COMPONENT_SCHEMAS,
    ...OPENAPI_GS25_COMPONENT_SCHEMAS,
    ...OPENAPI_SEVENELEVEN_COMPONENT_SCHEMAS,
    ...OPENAPI_LOTTECINEMA_COMPONENT_SCHEMAS,
    ...OPENAPI_CGV_COMPONENT_SCHEMAS,
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            diagnostics: {
              type: 'object',
              description: '확인된 원본 상태와 재시도 가능 여부가 있을 때 제공합니다.',
              properties: {
                upstreamStatus: { type: 'integer', example: 403 },
                retryable: { type: 'boolean', example: false },
                hint: { type: 'string' },
              },
            },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', description: '에러 코드', example: 'MISSING_QUERY' },
                message: {
                  type: 'string',
                  description: '에러 메시지',
                  example: '검색어(q)를 입력해주세요.',
                },
              },
            },
          },
        },
        ActionQueryResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {
              type: 'object',
              additionalProperties: true,
              description: '대상 엔드포인트가 반환한 data 객체',
            },
            meta: {
              type: 'object',
              additionalProperties: true,
              description: '대상 엔드포인트가 반환한 meta 객체',
            },
          },
        },  },
};
