// Collection parity messages, split out of zh-CN.parity.ts so only a route that needs them loads them.
import type { enParity } from './en.parity'

export const zhCNParityCollection: Partial<Record<keyof typeof enParity, string>> = {
  'collection.block.backfillActive': "\u8865\u91c7\u671f\u95f4\u6682\u4e0d\u53ef\u7528",
  'collection.block.sourceIncomplete': "\u6765\u6e90\u6570\u636e\u672a\u91c7\u9f50",
  'collection.block.timezoneUnverified': "\u91c7\u96c6\u7a97\u53e3\u672a\u786e\u8ba4",
  'collection.block.schedulerUnreachable': "\u65e0\u6cd5\u8fde\u63a5\u8c03\u5ea6\u5668",
  'collection.block.notConfigured': "\u5c1a\u672a\u914d\u7f6e",
  'collection.block.activeRun': "\u4efb\u52a1\u8fd0\u884c\u4e2d",
  'collection.block.other': "\u6682\u4e0d\u53ef\u7528",
  'collection.backfill.initial60Day': "\u8fd1 60 \u5929\u9996\u91c7\u8fdb\u884c\u4e2d",
  'collection.backfill.sixMonthBackfill': "\u534a\u5e74\u8865\u91c7\u8fdb\u884c\u4e2d",
  'collection.runWindow': "\u6267\u884c\u65e5\u671f\u8303\u56f4\uff08\u4e0a\u6d77\u65f6\u533a\uff09",
  'collection.runWindowUnknown': "\u670d\u52a1\u7aef\u672a\u63d0\u4f9b",
}
