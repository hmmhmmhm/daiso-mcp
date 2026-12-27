/** 공개 서버에는 추가하지 않는 로컬 CLI 및 stdio MCP 문의 모드입니다. */
import * as z from 'zod';
import type { ToolRegistration } from '../core/types.js';
import { cuCategory, InquiryError, inquiryUsage, inventoryInquiry } from './inventoryInquiry.js';

const help =
  '상품과 문의할 지점 후보만 검색합니다. 매장 재고는 조회하지 않습니다. 편의점 4사 또는 올리브영(설정한 Safari의 오특·서울시 자료)만 지원합니다.';

export function withInquiry(tool: ToolRegistration): ToolRegistration {
  if (tool.name !== 'check_inventory') return tool;
  return {
    ...tool,
    metadata: {
      ...tool.metadata,
      description: tool.metadata.description + ' inquiry=true이면 ' + help,
      inputSchema: {
        ...tool.metadata.inputSchema,
        inquiry: z
          .literal(true)
          .optional()
          .describe(help + ' keyword, storeKeyword 필수. storeLimit 1~5.'),
        category: cuCategory
          .optional()
          .describe('CU 문의용 상품 분류. service=cu, inquiry=true일 때만 필수.'),
      },
      outputSchema: {
        ...tool.metadata.outputSchema,
        mode: z.string().optional(),
        stockChecked: z.boolean().optional(),
        partial: z.boolean().optional(),
        productSource: z.string().optional(),
        storeSource: z.string().nullable().optional(),
        products: z.array(z.unknown()).optional(),
        stores: z.array(z.unknown()).optional(),
        notice: z.string().optional(),
      },
    },
    handler: async (raw) => {
      if (!raw || typeof raw !== 'object' || !('inquiry' in raw || 'category' in raw))
        return tool.handler(raw);
      const data = await inventoryInquiry(raw, process.env.DAISO_OLIVEYOUNG_SAFARI === '1');
      return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] };
    },
  };
}

export async function inquiryResponse(request: Request, url: URL, safari: boolean) {
  const path = /^\/api\/([a-z0-9]+)\/inventory$/.exec(url.pathname);
  const params = url.searchParams;
  try {
    if (
      !path ||
      request.method !== 'GET' ||
      params.get('inquiry') !== 'true' ||
      params.has('service') ||
      new Set(params.keys()).size !== params.size
    )
      throw new InquiryError(inquiryUsage);
    const raw: Record<string, unknown> = {
      ...Object.fromEntries(params),
      service: path[1],
      inquiry: true,
    };
    if (typeof raw.storeLimit === 'string' && /^[1-5]$/.test(raw.storeLimit))
      raw.storeLimit = Number(raw.storeLimit);
    const data = await inventoryInquiry(raw, safari, request.signal);
    return Response.json({ success: true, data });
  } catch (error) {
    if (!(error instanceof InquiryError)) throw error;
    const code = error.status === 400 ? 'INVALID_INQUIRY' : 'INQUIRY_UNAVAILABLE';
    return Response.json(
      { success: false, error: { code, message: error.message } },
      { status: error.status },
    );
  }
}
