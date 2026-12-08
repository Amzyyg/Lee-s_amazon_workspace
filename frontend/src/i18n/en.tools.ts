// Tools group (local utilities). Keys must stay identical in zh-CN.tools.ts; `{name}` placeholders are interpolated by t().
export const enTools = {
  'nav.group.tools': 'Tools',

  'tools.wordRepeater.title': 'Word Repeater',
  'tools.wordRepeater.subtitle': 'Build every unique repeated-word variant of each keyword line, one independent group per line',

  'tools.wordRepeater.input.title': 'Words',
  'tools.wordRepeater.input.label': 'Words to repeat (one group per line)',
  'tools.wordRepeater.input.placeholder': 'One phrase per line, e.g. wireless phone charger',
  'tools.wordRepeater.input.help': 'Each line is its own group; lines are never combined. Separate words with spaces. No word-count limit; blank lines are ignored. Enter adds a line; Ctrl+Enter (⌘+Enter on Mac) generates.',
  'tools.wordRepeater.input.count': '{count} words',
  'tools.wordRepeater.input.lines': '{count} groups',
  'tools.wordRepeater.input.preview': 'Detected words per line (one group each)',
  'tools.wordRepeater.input.lineLabel': 'Line {line}',

  'tools.wordRepeater.action.generate': 'Generate',
  'tools.wordRepeater.action.example': 'Fill example',
  'tools.wordRepeater.action.clear': 'Clear',
  'tools.wordRepeater.example.value': 'wireless phone charger\nphone stand holder',

  'tools.wordRepeater.error.empty': 'Enter at least one word on a line to generate combinations (blank lines are ignored).',
  'tools.wordRepeater.error.lineFailed': 'Line {line} “{text}” could not be generated: {reason}',
  'tools.wordRepeater.error.locate': 'Go to line {line}',

  'tools.wordRepeater.partial.title': 'Some lines could not be generated',
  'tools.wordRepeater.partial.detail': '{ok} groups generated; {failed} lines failed. Those lines have no results and are not included in “Copy all”.',

  'tools.wordRepeater.privacy': 'Runs entirely in this browser. Words and results are never uploaded or saved.',

  'tools.wordRepeater.results.title': 'Combinations',
  'tools.wordRepeater.results.count': '{count} results',
  'tools.wordRepeater.results.groups': '{count} groups',
  'tools.wordRepeater.results.listLabel': 'Generated combinations, grouped by input line',
  'tools.wordRepeater.results.announce': '{groups} groups, {count} combinations generated.',

  'tools.wordRepeater.group.title': 'Line {line}',
  'tools.wordRepeater.group.count': '{count} results',
  'tools.wordRepeater.group.copy': 'Copy group',
  'tools.wordRepeater.group.copyLabel': 'Copy all {count} results of line {line} “{text}”, one per line',
  'tools.wordRepeater.group.listLabel': 'Combinations of line {line}',

  'tools.wordRepeater.sort.label': 'Sort results within each group',
  'tools.wordRepeater.sort.original': 'Original',
  'tools.wordRepeater.sort.length': 'Length',
  'tools.wordRepeater.sort.alphabet': 'A–Z',

  'tools.wordRepeater.copy.one': 'Copy',
  'tools.wordRepeater.copy.oneLabel': 'Copy “{text}”',
  'tools.wordRepeater.copy.all': 'Copy all',
  'tools.wordRepeater.copy.allLabel': 'Copy all {count} results, groups in input order and each group in its displayed order, one per line',
  'tools.wordRepeater.copy.done': 'Copied',
  'tools.wordRepeater.copy.failed': 'Failed',
  'tools.wordRepeater.copy.successOne': 'Copied 1 result to the clipboard.',
  'tools.wordRepeater.copy.successGroup': 'Copied {count} results of line {line}, one per line.',
  'tools.wordRepeater.copy.successAll': 'Copied all {count} results ({groups} groups), one per line.',
  'tools.wordRepeater.copy.success': 'Copied to the clipboard.',
  'tools.wordRepeater.copy.error': 'Clipboard access failed. Select the text below and press Ctrl+C (⌘C on Mac).',
  'tools.wordRepeater.copy.manualLabel': 'Text to copy manually',

  'tools.wordRepeater.empty.title': 'No combinations yet',
  'tools.wordRepeater.empty.detail': 'Enter one phrase per line and choose Generate. Each unique variant repeats one or more of the words of its line, for example “red shoes” → “red red shoes”.',
  'tools.wordRepeater.ready.title': 'Ready to generate',
  'tools.wordRepeater.ready.detail': 'Detected {groups} groups and {count} words. Press Ctrl+Enter or choose Generate.',
  'tools.wordRepeater.invalid.title': 'Fix the input to generate',
} as const
