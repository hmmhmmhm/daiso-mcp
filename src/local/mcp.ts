/** Local stdio MCP server. It calls the Daiso service directly without the hosted API. */
import { packageVersion } from './packageVersion.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ServiceRegistry } from '../core/registry.js';
import { createDaisoService } from '../services/daiso/index.js';
import { createDaisoJpService } from '../services/daisoJp/index.js';
import { createMegaboxService } from '../services/megabox/index.js';
import { createLotteCinemaService } from '../services/lottecinema/index.js';
import { createEmart24Service } from '../services/emart24/index.js';
import { searchSeoulPlaces } from './seoulPlaces.js';
import { localOpinetStations } from './opinetRegion.js';
import { readOpinetAverage } from './opinetAverage.js';
import { localCuDirectory } from './cuStoreDirectory.js';
import { createCuService } from '../services/cu/index.js';
import { createSevenElevenService } from '../services/seveneleven/index.js';
import { createLocalOliveyoungService } from './oliveyoungSafari.js';
import { createGs25Service } from '../services/gs25/index.js';
import { createCgvService } from '../services/cgv/index.js';
import { createDtryxService } from '../services/dtryx/index.js';
import { createPlacesService } from '../services/places/index.js';
import { createOpinetService } from '../services/opinet/index.js';
import { createCompareService } from '../services/compare/index.js';
import { COMPACT_CATALOG } from '../core/compact/catalog.js';
import { createCompactToolsForGroups } from '../core/compact/tools.js';
import { localGs25SessionFromEnvironment, prepareLocalGs25Inventory } from './gs25SessionFetch.js';
import { localSevenDirectory } from './sevenStoreDirectory.js';
import { createLocalRequestCoalescer } from './coalesce.js';

export function createLocalMcpServer(): McpServer {
  const registry = new ServiceRegistry();
  registry.register(createDaisoService);
  registry.register(createDaisoJpService);
  registry.register(createMegaboxService);
  registry.register(createLotteCinemaService);
  registry.register(createEmart24Service);
  registry.register(() => createCuService({
    localCuDirectory: localCuDirectory(process.env.DAISO_CU_STORE_SOURCE === 'website'),
  }));
  registry.register(() => createSevenElevenService({
    localStoreDirectory: localSevenDirectory(process.env.DAISO_SEVEN_STORE_SOURCE === 'website'),
  }));
  registry.register(createLocalOliveyoungService);
  registry.register(() => createGs25Service({
    apiKey: process.env.GS25_API_KEY,
    gs25StockFetch: localGs25SessionFromEnvironment(),
    prepareInventory: prepareLocalGs25Inventory(),
  }));
  registry.register(createCgvService);
  registry.register(createDtryxService);
  registry.register(() => createPlacesService({ localPlaces: searchSeoulPlaces }));
  registry.register(() => createOpinetService({ localAverage: readOpinetAverage, localStations: localOpinetStations }));
  registry.register(createCompareService);
  const tools = registry.getAllTools();
  const supported = new Set(tools.map((tool) => tool.name));
  const server = new McpServer({ name: 'daiso-local', version: packageVersion() });
  const groups = COMPACT_CATALOG.map((group) => ({
    ...group,
    description: `${group.description} 로컬에서 실행하며 원본 접근과 인증 상태에 따라 실패할 수 있습니다.`,
    routes: group.routes.filter((route) => supported.has(route.legacy)),
  })).filter((group) => group.routes.length > 0);
  const coalesce = createLocalRequestCoalescer();
  const compact = createCompactToolsForGroups(tools, groups).map((tool) => ({
    ...tool,
    handler: coalesce(tool.name, tool.handler),
    metadata: {
      ...tool.metadata,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
  }));
  registry.applyToServer(server, compact);
  return server;
}

export async function runLocalMcp(): Promise<void> {
  const server = createLocalMcpServer();
  await server.connect(new StdioServerTransport());
}
