// Parent-owned localization; keys and interpolation parameters match en.tools.ts.
import type { enTools } from './en.tools'

export const zhCNTools: Record<keyof typeof enTools, string> = {
  'nav.group.tools': '小工具',

  'tools.wordRepeater.title': '叠词生成器',
  'tools.wordRepeater.subtitle': '每行一组生成短语的叠词组合，组内自动去重',

  'tools.wordRepeater.input.title': '输入词语',
  'tools.wordRepeater.input.label': '需要组合的词语（每行一组）',
  'tools.wordRepeater.input.placeholder': '每行一组，例如：wireless phone charger',
  'tools.wordRepeater.input.help': '每行一组，空格分词（词数不限），Ctrl+Enter 生成。',
  'tools.wordRepeater.input.count': '{count} 个词',
  'tools.wordRepeater.input.lines': '{count} 组',
  'tools.wordRepeater.input.preview': '按行识别的词语（每行一组）',
  'tools.wordRepeater.input.lineLabel': '第 {line} 行',

  'tools.wordRepeater.action.generate': '生成叠词',
  'tools.wordRepeater.action.example': '填入示例',
  'tools.wordRepeater.action.clear': '清空',
  'tools.wordRepeater.example.value': 'wireless phone charger\nphone stand holder',

  'tools.wordRepeater.error.empty': '请至少在一行输入 1 个词后再生成（空行会被忽略）。',
  'tools.wordRepeater.error.lineFailed': '第 {line} 行“{text}”生成失败：{reason}',
  'tools.wordRepeater.error.locate': '定位第 {line} 行',

  'tools.wordRepeater.partial.title': '部分行未能生成',
  'tools.wordRepeater.partial.detail': '已生成 {ok} 组；{failed} 行生成失败，这些行没有结果，也不包含在“复制全部”中。',

  'tools.wordRepeater.privacy': '仅在当前浏览器内处理，输入与结果不会上传或持久保存。',

  'tools.wordRepeater.results.title': '生成结果',
  'tools.wordRepeater.results.count': '{count} 个组合',
  'tools.wordRepeater.results.groups': '{count} 组',
  'tools.wordRepeater.results.listLabel': '按输入行分组的叠词组合',
  'tools.wordRepeater.results.announce': '已生成 {groups} 组、共 {count} 个组合。',

  'tools.wordRepeater.group.title': '第 {line} 行',
  'tools.wordRepeater.group.count': '{count} 个结果',
  'tools.wordRepeater.group.copy': '复制本组',
  'tools.wordRepeater.group.copyLabel': '复制第 {line} 行“{text}”的全部 {count} 个结果，每行一个',
  'tools.wordRepeater.group.listLabel': '第 {line} 行的叠词组合',

  'tools.wordRepeater.sort.label': '组内结果排序',
  'tools.wordRepeater.sort.original': '默认顺序',
  'tools.wordRepeater.sort.length': '按长度',
  'tools.wordRepeater.sort.alphabet': '按字母',

  'tools.wordRepeater.copy.one': '复制',
  'tools.wordRepeater.copy.oneLabel': '复制“{text}”',
  'tools.wordRepeater.copy.all': '复制全部',
  'tools.wordRepeater.copy.allLabel': '按输入行顺序、组内当前显示顺序复制全部 {count} 个结果，每行一个',
  'tools.wordRepeater.copy.done': '已复制',
  'tools.wordRepeater.copy.failed': '复制失败',
  'tools.wordRepeater.copy.successOne': '已复制 1 个结果。',
  'tools.wordRepeater.copy.successGroup': '已复制第 {line} 行的 {count} 个结果，每行一个。',
  'tools.wordRepeater.copy.successAll': '已复制全部 {count} 个结果（{groups} 组），每行一个。',
  'tools.wordRepeater.copy.success': '已复制到剪贴板。',
  'tools.wordRepeater.copy.error': '无法自动复制，请选中下方文本后按 Ctrl+C（Mac 使用 ⌘C）。',
  'tools.wordRepeater.copy.manualLabel': '手动复制文本',

  'tools.wordRepeater.empty.title': '还没有生成结果',
  'tools.wordRepeater.empty.detail': '每行输入一组词语后点击“生成叠词”。例如 red shoes 可生成 red red shoes 等组合，每组内重复结果会自动去除。',
  'tools.wordRepeater.ready.title': '可以开始生成了',
  'tools.wordRepeater.ready.detail': '已识别 {groups} 组、{count} 个词，按 Ctrl+Enter 或点击“生成叠词”。',
  'tools.wordRepeater.invalid.title': '请先调整输入内容',
}
