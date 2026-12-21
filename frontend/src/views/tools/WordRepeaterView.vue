<script setup lang="ts">
// Word Repeater page (Tools group). Presentation only: line parsing, validation, generation, sorting, invalidation and
// clipboard handling all live in useWordRepeater / wordRepeater.ts. The page never stores, uploads or fetches anything.
// Every nonempty input line is one independent group; groups are never mixed, merged or de-duplicated against each other.
import { computed, nextTick, ref } from 'vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import { t, type MessageKey } from '../../i18n'
import { useWordRepeater } from './useWordRepeater'
import { SORT_MODES, parseLines, type InputLine, type WordRepeaterSortMode } from './wordRepeater'

const {
  input, wordCount, lines, lineCount, error, hasGenerated, sortMode, groups, failures, results, copyStatus, copiedText, copyTarget,
  generate, clear, useExample, copyOne, copyGroup, copyAll,
} = useWordRepeater()

const inputEl = ref<HTMLTextAreaElement | null>(null)

const SORT_LABELS: Record<WordRepeaterSortMode, MessageKey> = {
  original: 'tools.wordRepeater.sort.original',
  length: 'tools.wordRepeater.sort.length',
  alphabet: 'tools.wordRepeater.sort.alphabet',
}

const errorText = computed(() => {
  if (error.value === 'empty') return t('tools.wordRepeater.error.empty')
  return ''
})
const describedBy = computed(() => (errorText.value ? 'wr-help wr-count wr-error' : 'wr-help wr-count'))
const partialText = computed(() => t('tools.wordRepeater.partial.detail', { ok: groups.value.length, failed: failures.value.length }))

type BodyState = 'results' | 'invalid' | 'ready' | 'empty'
const bodyState = computed<BodyState>(() => {
  if (groups.value.length > 0) return 'results'
  if (error.value || failures.value.length > 0) return 'invalid'
  if (lineCount.value > 0) return 'ready'
  return 'empty'
})

// Copy feedback follows the composable's explicit target, so identical strings in another row or an identical group never
// light up as copied. A row is identified by its group and its text (unique within a group), which survives re-sorting.
type CopyState = 'idle' | 'success' | 'error'
const allCopyState = computed<CopyState>(() => (copyTarget.value?.kind === 'all' ? copyStatus.value : 'idle'))
function groupCopyState(index: number): CopyState {
  const target = copyTarget.value
  return target?.kind === 'group' && target.group === index ? copyStatus.value : 'idle'
}
function rowCopyState(group: number, item: string): CopyState {
  const target = copyTarget.value
  return target?.kind === 'one' && target.group === group && copiedText.value === item ? copyStatus.value : 'idle'
}
function copyLabel(state: CopyState, idleKey: MessageKey): string {
  if (state === 'success') return t('tools.wordRepeater.copy.done')
  if (state === 'error') return t('tools.wordRepeater.copy.failed')
  return t(idleKey)
}

const feedback = computed(() => {
  if (copyStatus.value === 'error') return t('tools.wordRepeater.copy.error')
  if (copyStatus.value !== 'success') return ''
  const target = copyTarget.value
  if (target?.kind === 'all') return t('tools.wordRepeater.copy.successAll', { count: copiedText.value.split('\n').length, groups: groups.value.length })
  if (target?.kind === 'group') {
    const group = groups.value[target.group]
    if (group) return t('tools.wordRepeater.copy.successGroup', { line: group.line, count: group.results.length })
  }
  if (target?.kind === 'one') return t('tools.wordRepeater.copy.successOne')
  return t('tools.wordRepeater.copy.success')
})
const announcement = computed(() => {
  if (feedback.value) return feedback.value
  if (failures.value.length > 0) return partialText.value
  return hasGenerated.value ? t('tools.wordRepeater.results.announce', { groups: groups.value.length, count: results.value.length }) : ''
})
const manualRows = computed(() => Math.min(8, Math.max(2, copiedText.value.split('\n').length)))

function focusInput(caretToEnd = false): void {
  const el = inputEl.value
  if (!el) return
  el.focus()
  if (caretToEnd) el.setSelectionRange(el.value.length, el.value.length)
}

/** Focuses the textarea and selects the text of one original input line. */
function locate(row: InputLine): void {
  const el = inputEl.value
  if (!el) return
  // A textarea's DOM value normalizes CRLF / CR to LF; line numbers are unchanged, so the offsets are re-derived from it.
  const target = parseLines(el.value).find((item) => item.line === row.line) ?? row
  el.focus()
  el.setSelectionRange(target.start, target.end)
}

function onSubmit(): void {
  if (generate()) return
  if (error.value) focusInput()
  else if (failures.value[0]) locate(failures.value[0])
}

function onKeydown(event: KeyboardEvent): void {
  // Enter keeps the native line break (one group per line); Ctrl/⌘+Enter generates. Never act while an IME composition is
  // being confirmed.
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  onSubmit()
}

function fillExample(): void {
  useExample(t('tools.wordRepeater.example.value'))
  void nextTick(() => focusInput(true))
}

function onClear(): void {
  clear()
  void nextTick(() => focusInput())
}

function isSortMode(value: unknown): value is WordRepeaterSortMode {
  return typeof value === 'string' && (SORT_MODES as readonly string[]).includes(value)
}
function onSort(value: string | number | boolean | undefined): void {
  if (isSortMode(value)) sortMode.value = value
}

function selectAll(event: FocusEvent): void {
  const target = event.target
  if (target instanceof HTMLTextAreaElement) target.select()
}
</script>

<template>
  <PageFrame layout="editor" dense :title="t('tools.wordRepeater.title')" :subtitle="t('tools.wordRepeater.subtitle')">
    <div class="wr">
      <section class="wr-panel wr-compose" aria-labelledby="wr-compose-title">
        <header class="wr-panel__head">
          <h2 id="wr-compose-title" class="wr-panel__title">{{ t('tools.wordRepeater.input.title') }}</h2>
          <span id="wr-count" class="wr-count yfn-num">
            {{ t('tools.wordRepeater.input.lines', { count: lineCount }) }} · {{ t('tools.wordRepeater.input.count', { count: wordCount }) }}
          </span>
        </header>

        <form class="wr-form" novalidate @submit.prevent="onSubmit">
          <label for="wr-input" class="wr-label">{{ t('tools.wordRepeater.input.label') }}</label>
          <textarea
            id="wr-input"
            ref="inputEl"
            v-model="input"
            class="wr-input wr-input--source"
            :class="{ 'wr-input--invalid': !!error || failures.length > 0 }"
            rows="7"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :placeholder="t('tools.wordRepeater.input.placeholder')"
            :aria-invalid="error || failures.length > 0 ? 'true' : undefined"
            :aria-describedby="describedBy"
            @keydown="onKeydown"
          />
          <p id="wr-help" class="wr-help">{{ t('tools.wordRepeater.input.help') }}</p>
          <p v-if="errorText" id="wr-error" class="wr-error" role="alert">{{ errorText }}</p>

          <ol v-if="lines.length > 0" class="wr-lines" :aria-label="t('tools.wordRepeater.input.preview')">
            <li v-for="row in lines" :key="row.line" class="wr-line">
              <span class="wr-line__no yfn-num">{{ t('tools.wordRepeater.input.lineLabel', { line: row.line }) }}</span>
              <ol class="wr-chips">
                <li v-for="(word, index) in row.words" :key="index" class="wr-chip">{{ word }}</li>
              </ol>
            </li>
          </ol>

          <div class="wr-actions">
            <el-button type="primary" size="small" native-type="submit">{{ t('tools.wordRepeater.action.generate') }}</el-button>
            <el-button size="small" @click="fillExample">{{ t('tools.wordRepeater.action.example') }}</el-button>
            <el-button size="small" class="wr-actions__clear" text :disabled="input === '' && !hasGenerated" @click="onClear">
              {{ t('tools.wordRepeater.action.clear') }}
            </el-button>
          </div>
        </form>
      </section>

      <section class="wr-panel wr-results" aria-labelledby="wr-results-title">
        <header class="wr-panel__head wr-results__head">
          <div class="wr-results__heading">
            <h2 id="wr-results-title" class="wr-panel__title">{{ t('tools.wordRepeater.results.title') }}</h2>
            <span v-if="results.length > 0" class="wr-badge yfn-num">
              {{ t('tools.wordRepeater.results.groups', { count: groups.length }) }} · {{ t('tools.wordRepeater.results.count', { count: results.length }) }}
            </span>
          </div>
          <div class="wr-toolbar">
            <el-radio-group
              :model-value="sortMode"
              size="small"
              class="yfn-seg yfn-seg--sm"
              :disabled="results.length === 0"
              :aria-label="t('tools.wordRepeater.sort.label')"
              @update:model-value="onSort"
            >
              <el-radio-button v-for="mode in SORT_MODES" :key="mode" :value="mode">{{ t(SORT_LABELS[mode]) }}</el-radio-button>
            </el-radio-group>
            <el-button
              size="small"
              class="wr-copy-all"
              :class="`wr-copy-all--${allCopyState}`"
              :disabled="results.length === 0"
              :aria-label="t('tools.wordRepeater.copy.allLabel', { count: results.length })"
              @click="copyAll"
            >
              {{ copyLabel(allCopyState, 'tools.wordRepeater.copy.all') }}
            </el-button>
          </div>
        </header>

        <div class="yfn-sr-only" role="status" aria-live="polite" aria-atomic="true">{{ announcement }}</div>

        <div v-if="failures.length > 0" class="wr-feedback wr-feedback--error wr-failures" role="alert">
          <p class="wr-feedback__text">{{ t('tools.wordRepeater.partial.title') }}</p>
          <p class="wr-failures__detail">{{ partialText }}</p>
          <ul class="wr-failures__list">
            <li v-for="row in failures" :key="row.line" class="wr-failures__item">
              <span>{{ t('tools.wordRepeater.error.lineFailed', { line: row.line, text: row.text, reason: row.reason }) }}</span>
              <button type="button" class="wr-copy" @click="locate(row)">{{ t('tools.wordRepeater.error.locate', { line: row.line }) }}</button>
            </li>
          </ul>
        </div>

        <div v-if="feedback" class="wr-feedback" :class="`wr-feedback--${copyStatus}`">
          <p class="wr-feedback__text">{{ feedback }}</p>
          <template v-if="copyStatus === 'error' && copiedText !== ''">
            <label for="wr-manual" class="wr-label">{{ t('tools.wordRepeater.copy.manualLabel') }}</label>
            <textarea id="wr-manual" class="wr-input wr-manual" :value="copiedText" :rows="manualRows" readonly @focus="selectAll" />
          </template>
        </div>

        <div v-if="bodyState === 'results'" class="wr-groups" role="group" :aria-label="t('tools.wordRepeater.results.listLabel')">
          <article v-for="group in groups" :key="group.index" class="wr-group" :data-line="group.line">
            <header class="wr-group__head">
              <span class="wr-group__line yfn-num">{{ t('tools.wordRepeater.group.title', { line: group.line }) }}</span>
              <span class="wr-group__text">{{ group.text }}</span>
              <span class="wr-group__count yfn-num">{{ t('tools.wordRepeater.group.count', { count: group.results.length }) }}</span>
              <button
                type="button"
                class="wr-copy wr-copy-group"
                :class="`wr-copy--${groupCopyState(group.index)}`"
                :aria-label="t('tools.wordRepeater.group.copyLabel', { line: group.line, text: group.text, count: group.results.length })"
                @click="copyGroup(group.index)"
              >
                {{ copyLabel(groupCopyState(group.index), 'tools.wordRepeater.group.copy') }}
              </button>
            </header>
            <ol class="wr-list" :aria-label="t('tools.wordRepeater.group.listLabel', { line: group.line })">
              <li
                v-for="(item, index) in group.results"
                :key="item"
                class="wr-row"
                :class="{ 'wr-row--copied': rowCopyState(group.index, item) === 'success' }"
              >
                <span class="wr-row__index yfn-num" aria-hidden="true">{{ index + 1 }}</span>
                <span class="wr-row__text">{{ item }}</span>
                <button
                  type="button"
                  class="wr-copy"
                  :class="`wr-copy--${rowCopyState(group.index, item)}`"
                  :aria-label="t('tools.wordRepeater.copy.oneLabel', { text: item })"
                  @click="copyOne(item, group.index)"
                >
                  {{ copyLabel(rowCopyState(group.index, item), 'tools.wordRepeater.copy.one') }}
                </button>
              </li>
            </ol>
          </article>
        </div>

        <div v-else class="wr-empty" :class="`wr-empty--${bodyState}`">
          <span class="wr-empty__glyph" aria-hidden="true">{{ bodyState === 'invalid' ? '!' : bodyState === 'ready' ? '↵' : '—' }}</span>
          <div class="wr-empty__body">
            <template v-if="bodyState === 'invalid'">
              <p class="wr-empty__title">{{ t('tools.wordRepeater.invalid.title') }}</p>
              <p class="wr-empty__detail">{{ errorText || partialText }}</p>
            </template>
            <template v-else-if="bodyState === 'ready'">
              <p class="wr-empty__title">{{ t('tools.wordRepeater.ready.title') }}</p>
              <p class="wr-empty__detail">{{ t('tools.wordRepeater.ready.detail', { groups: lineCount, count: wordCount }) }}</p>
            </template>
            <template v-else>
              <p class="wr-empty__title">{{ t('tools.wordRepeater.empty.title') }}</p>
              <p class="wr-empty__detail">{{ t('tools.wordRepeater.empty.detail') }}</p>
            </template>
          </div>
        </div>
      </section>
    </div>
  </PageFrame>
</template>

<style scoped>
.wr {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  min-width: 0;
}

.wr-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.wr-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border);
}

.wr-panel__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  line-height: 20px;
}

.wr-panel__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-600);
  flex: none;
}

.wr-count {
  display: inline-flex;
  align-items: center;
  min-height: 20px;
  padding: 0 7px;
  border: 1px solid var(--yfn-border);
  border-left: 3px solid var(--yfn-brand-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

/* Compose panel */
.wr-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: var(--yfn-panel-pad);
}

.wr-label {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.wr-input {
  display: block;
  width: 100%;
  min-height: 64px;
  padding: 7px 9px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-primary);
  font-family: var(--yfn-font-table);
  font-size: var(--yfn-fs-base);
  line-height: var(--yfn-lh-base);
  resize: vertical;
  overflow-wrap: anywhere;
  transition: var(--yfn-transition-colors);
}

.wr-input--source {
  min-height: 144px;
}

.wr-input::placeholder {
  color: var(--yfn-gray-400);
}

.wr-input:hover {
  border-color: var(--yfn-gray-400);
}

.wr-input:focus,
.wr-input:focus-visible {
  outline: none;
  background: var(--yfn-surface-panel);
  border-color: var(--yfn-brand-600);
  box-shadow: var(--yfn-brand-focus-glow);
}

.wr-input--invalid,
.wr-input--invalid:hover {
  border-color: var(--yfn-danger-600);
}

.wr-input--invalid:focus,
.wr-input--invalid:focus-visible {
  background: var(--yfn-surface-panel);
  border-color: var(--yfn-danger-600);
  box-shadow: 0 0 0 2px var(--yfn-danger-50);
}

.wr-help {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
  line-height: 1.45;
}

.wr-error {
  margin: 0;
  padding: 5px 8px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-danger-600);
  font-weight: var(--yfn-fw-medium);
}

.wr-lines {
  display: flex;
  flex-direction: column;
  max-height: 184px;
  margin: 0;
  padding: 2px 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  overflow: auto;
  list-style: none;
}

.wr-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  padding: 5px 0;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.wr-line:last-child {
  border-bottom: 0;
}

.wr-line__no {
  flex: none;
  padding: 0 5px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-xs);
  line-height: 18px;
  color: var(--yfn-text-muted);
}

.wr-line .wr-chips {
  margin: 0;
  min-width: 0;
}

.wr-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 2px 0 0;
  padding: 0;
  list-style: none;
}

.wr-chip {
  max-width: 100%;
  padding: 1px 6px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-brand-700);
  font-family: var(--yfn-font-table);
  font-size: var(--yfn-fs-sm);
  line-height: 18px;
  overflow-wrap: anywhere;
}

.wr-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 2px;
}

.wr-actions .el-button + .el-button {
  margin-left: 0;
}

.wr-actions .el-button.wr-actions__clear {
  margin-left: auto;
}

.wr-privacy {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 7px var(--yfn-bar-px);
  border-top: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-head);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
  line-height: 1.45;
}

.wr-privacy__icon {
  flex: none;
  margin-top: 2px;
  color: var(--yfn-success-600);
}

/* Results panel */
.wr-results__heading {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.wr-badge {
  display: inline-flex;
  align-items: center;
  min-height: 20px;
  padding: 0 7px;
  border: 1px solid var(--yfn-brand-200);
  border-left: 3px solid var(--yfn-brand-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-xs);
}

.wr-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.wr-toolbar .el-button {
  margin-left: 0;
}

.wr-copy-all--success {
  --el-button-text-color: var(--yfn-success-600);
  --el-button-border-color: var(--yfn-success-600);
  --el-button-hover-text-color: var(--yfn-success-600);
  --el-button-hover-border-color: var(--yfn-success-600);
}

.wr-copy-all--error {
  --el-button-text-color: var(--yfn-danger-600);
  --el-button-border-color: var(--yfn-danger-600);
  --el-button-hover-text-color: var(--yfn-danger-600);
  --el-button-hover-border-color: var(--yfn-danger-600);
}

.wr-feedback {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 8px var(--yfn-bar-px) 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-border);
  border-left-width: 3px;
  border-radius: var(--yfn-radius-md);
  font-size: var(--yfn-fs-sm);
}

.wr-feedback--success {
  border-color: var(--yfn-success-border);
  border-left-color: var(--yfn-success-600);
  background: var(--yfn-success-50);
  color: var(--yfn-success-600);
}

.wr-feedback--error {
  border-color: var(--yfn-danger-border);
  border-left-color: var(--yfn-danger-600);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.wr-feedback__text {
  margin: 0;
  font-weight: var(--yfn-fw-medium);
}

.wr-manual {
  min-height: 0;
  background: var(--yfn-surface-panel);
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-base);
  white-space: pre;
  overflow-wrap: normal;
  overflow: auto;
}

/* Groups: one per nonempty input line, in input order; the group container scrolls, each group header stays visible. */
.wr-groups {
  max-height: clamp(280px, calc(100vh - 230px), 1400px);
  overflow: auto;
}

.wr-group + .wr-group {
  border-top: 1px solid var(--yfn-border);
}

.wr-group__head {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-table-row-group);
  border-left: 3px solid var(--yfn-brand-600);
  border-bottom: 1px solid var(--yfn-border);
  font-size: var(--yfn-fs-sm);
}

.wr-group__line {
  flex: none;
  padding: 0 5px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-xs);
  line-height: 18px;
  color: var(--yfn-text-secondary);
}

.wr-group__text {
  flex: 1 1 160px;
  min-width: 0;
  font-family: var(--yfn-font-table);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.wr-group__count {
  flex: none;
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.wr-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.wr-failures__detail {
  margin: 0;
}

.wr-failures__list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.wr-failures__item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  overflow-wrap: anywhere;
}

.wr-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-height: var(--yfn-row-h);
  padding: 4px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-table-border);
  transition: var(--yfn-transition-colors);
}

.wr-row:last-child {
  border-bottom: 0;
}

.wr-row:hover,
.wr-row:focus-within {
  background: var(--yfn-table-row-hover);
}

.wr-row--copied,
.wr-row--copied:hover,
.wr-row--copied:focus-within {
  background: var(--yfn-table-row-selected);
}

.wr-row__index {
  flex: 0 0 26px;
  padding-top: 1px;
  text-align: right;
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-xs);
  line-height: 20px;
  color: var(--yfn-text-muted);
}

.wr-row__text {
  flex: 1 1 auto;
  min-width: 0;
  padding-top: 1px;
  font-family: var(--yfn-font-table);
  font-size: var(--yfn-fs-base);
  line-height: 20px;
  color: var(--yfn-text-body);
  overflow-wrap: anywhere;
  user-select: text;
}

.wr-copy {
  flex: none;
  height: 22px;
  min-width: 52px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
  white-space: nowrap;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.wr-copy:hover {
  border-color: var(--yfn-brand-500);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
}

.wr-copy:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.wr-copy--success,
.wr-copy--success:hover {
  border-color: var(--yfn-success-600);
  background: var(--yfn-success-50);
  color: var(--yfn-success-600);
}

.wr-copy--error,
.wr-copy--error:hover {
  border-color: var(--yfn-danger-600);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.wr-empty {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: var(--yfn-space-3);
  padding: 14px;
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-subtle);
}

.wr-empty--ready {
  border-style: solid;
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
}

.wr-empty--invalid {
  border-style: solid;
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
}

.wr-empty__glyph {
  display: inline-flex;
  flex: 0 0 24px;
  align-items: center;
  justify-content: center;
  height: 24px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
}

.wr-empty--ready .wr-empty__glyph {
  border-color: var(--yfn-brand-600);
  background: var(--yfn-brand-600);
  color: var(--yfn-text-inverse);
}

.wr-empty--invalid .wr-empty__glyph {
  border-color: var(--yfn-danger-600);
  background: var(--yfn-danger-600);
  color: var(--yfn-text-inverse);
}

.wr-empty__body {
  min-width: 0;
}

.wr-empty__title {
  margin: 0;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.wr-empty__detail {
  margin: 2px 0 0;
  max-width: 64ch;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
  overflow-wrap: anywhere;
}

@media (min-width: 1024px) {
  .wr {
    grid-template-columns: minmax(310px, 384px) minmax(0, 1fr);
  }

  .wr-compose {
    position: sticky;
    top: 8px;
  }
}

@media (max-width: 767px) {
  .wr-results__head {
    align-items: flex-start;
  }

  .wr-toolbar {
    width: 100%;
    justify-content: space-between;
  }

  .wr-groups {
    max-height: none;
  }

  .wr-row {
    align-items: center;
  }

  .wr-copy {
    height: 30px;
  }

  .wr-empty {
    margin: 8px;
    padding: 12px;
  }
}
</style>
