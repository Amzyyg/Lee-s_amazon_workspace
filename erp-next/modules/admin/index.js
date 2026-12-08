// Admin migration group: the seven existing navigation entries 数据浏览 / MCP 接口目录 / 采集记录 / 服务密钥 / 运行与用量 /
// 模型与翻译设置 / 智能体对话. The shared shell owns navigation, URL and layout; this module owns the pages and returns one
// controller per nav id, each with enter() and stop(). stop() aborts every read/stream and clears its timers.
import { createDataPage } from './data.js'
import { createMcpPage } from './mcp.js'
import { createCollectionPage } from './collection.js'
import { createKeysPage } from './keys.js'
import { createUsagePage } from './usage.js'
import { createModelsPage } from './models.js'
import { createAgentPage } from './agent.js'

export function createPages(main, read) {
  return {
    data: createDataPage(main, read),
    mcp: createMcpPage(main, read),
    collection: createCollectionPage(main, read),
    keys: createKeysPage(main, read),
    usage: createUsagePage(main, read),
    models: createModelsPage(main, read),
    agent: createAgentPage(main, read),
  }
}
