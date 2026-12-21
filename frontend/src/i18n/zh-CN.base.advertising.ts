// Advertising base messages, split out of zh-CN.ts so only a route that needs them loads them.
import type { en } from './en'

export const zhCNBaseAdvertising: Partial<Record<keyof typeof en, string>> = {
  "filter.adType": "广告类型",
  "filter.campaignState": "活动状态",
  "filter.targeting": "投放方式",
  "filter.campaignText": "活动名称或ID",
  "filter.campaignTextPlaceholder": "包含的文字",
  "filter.portfolio": "广告组合",
  "filter.compare": "对比上一周期",
  "targeting.manual": "手动",
  "targeting.automatic": "自动",
  "campaigns.title": "广告活动",
  "campaigns.results": "活动查询结果",
  "campaigns.viewFlat": "全部活动",
  "campaigns.empty": "没有符合条件的活动",
  "detail.back": "返回",
  "detail.notFound": "此站点和ID下未找到活动",
}
