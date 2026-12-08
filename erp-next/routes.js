// Single source of the migrated navigation and its route resolution.
//
// 24 navigation entries: the two shell pages (overview, campaigns) plus the 22 ids owned by the four migrated
// groups (analytics 5, inventory 6, masterdata 4, admin 7). app.js renders the navigation from this table and
// the integration test asserts that the group factories cover exactly these ids.

export const NOT_FOUND = 'not-found'

export const navGroups = [
  ['总览', [['经营总览', 'overview'], ['异常监控', 'anomalies']]],
  ['运营仓', [['运营大盘', 'operations'], ['每日经营复盘', 'daily-review'], ['经营诊断', 'diagnostics'], ['销售分析', 'sales'], ['广告活动', 'campaigns'], ['国内仓库存', 'domestic'], ['FBA 库存', 'fba'], ['库存库龄', 'aging'], ['FBA 运输时效', 'transit'], ['促销日历', 'promotions'], ['产品评论与退货', 'reviews'], ['智能体对话', 'agent']]],
  ['目标管理', [['业绩目标', 'goals']]],
  ['基础资料', [['商品资料', 'listings'], ['店铺资料', 'shops'], ['销售人员分配', 'personnel']]],
  ['设置', [['数据浏览', 'data'], ['MCP 接口目录', 'mcp'], ['采集记录', 'collection'], ['服务密钥', 'keys'], ['运行与用量', 'usage'], ['模型与翻译设置', 'models']]],
]

/** Pages owned by the shared shell, not by a migrated group. */
export const shellRoutes = ['overview', 'campaigns']

const all = navGroups.flatMap(([, links]) => links.map(([, id]) => id))

/** The 22 route ids that must come from the four group factories. */
export const groupRoutes = all.filter(id => !shellRoutes.includes(id))


/** The hash carries only the route id; an empty hash is the overview. */
export function routeId(url) {
  const text = String(url ?? '')
  const hash = text.indexOf('#')
  return (hash === -1 ? '' : text.slice(hash + 1)) || 'overview'
}

/** Navigation label for a route id, used for the page title. */
export const routeTitles = new Map(navGroups.flatMap(([, links]) => links.map(([label, id]) => [id, label])))

/** Resolves a location to a page id that exists in `pages`, or NOT_FOUND. */
export function createResolver(pages) {
  return url => {
    const id = routeId(url)
    return pages[id] ? id : NOT_FOUND
  }
}
