<script setup lang="ts">
// Keywords of exactly one project + site (DESIGN.md 7.1). Literal text is sent as typed (the server trims the ends
// only); removal is soft and keeps history. There is no copy-from-another-scope feature.
import { loadMessageBox } from '../../plugins/elementPlus'
import { computed, ref } from 'vue'
import { addKeywords, removeKeyword } from '../../api/operations'
import { t, type MessageKey } from '../../i18n'
import type { KeywordAddResult, ScopeRef, TrafficKeyword } from '../../types/operations'
import { useWriteAction } from './useWriteAction'

const props = defineProps<{ scope: ScopeRef; keywords: TrafficKeyword[]; maxActive: number; disabled: boolean }>()
const emit = defineEmits<{ changed: []; unavailable: [reason: string] }>()

const draft = ref('')
const lastResult = ref<KeywordAddResult | null>(null)
const writer = useWriteAction((reason) => emit('unavailable', reason))

const active = computed(() => props.keywords.filter((keyword) => keyword.removedAt === null))
const removed = computed(() => props.keywords.filter((keyword) => keyword.removedAt !== null))

async function submit(): Promise<void> {
  const lines = draft.value.split(/\r?\n/).filter((line) => line.trim() !== '')
  if (lines.length === 0) return
  const scope = { projectId: props.scope.projectId, siteCode: props.scope.siteCode }
  const result = await writer.run((signal) => addKeywords(scope, lines, signal))
  if (result) {
    lastResult.value = result
    draft.value = ''
    emit('changed')
  }
}

async function remove(keyword: TrafficKeyword): Promise<void> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('ops.kw.removeConfirm', { keyword: keyword.keyword }), t('ops.kw.remove'), {
      confirmButtonText: t('ops.confirm'),
      cancelButtonText: t('ops.cancel'),
      type: 'warning',
    })
  } catch {
    return
  }
  const result = await writer.run((signal) => removeKeyword(keyword.keywordId, signal))
  if (result) emit('changed')
}

const reasonLabel = (reason: string): string => t(`ops.kw.reason.${reason}` as MessageKey)
</script>

<template>
  <section class="okw" :aria-label="t('ops.kw.title')">
    <header class="okw__head">
      <h3 class="okw__title">{{ t('ops.kw.title') }}</h3>
      <span class="od-pill yfn-num">{{ t('ops.kw.count', { n: active.length, max: maxActive }) }}</span>
    </header>
    <el-input v-model="draft" type="textarea" :rows="3" :placeholder="t('ops.kw.placeholder')" :disabled="disabled || writer.busy.value" />
    <div class="okw__bar">
      <el-button size="small" type="primary" :loading="writer.busy.value" :disabled="disabled || draft.trim() === ''" @click="submit">
        {{ t('ops.kw.add') }}
      </el-button>
      <div v-if="lastResult" class="od-note">
        {{ t('ops.kw.added', { n: lastResult.created.length }) }}
        <template v-if="lastResult.rejected.length > 0">
          · {{ t('ops.kw.rejected') }}：
          <span v-for="(item, index) in lastResult.rejected" :key="index" class="okw__rejected">
            <span class="od-keyword">「{{ item.keyword }}」</span>{{ reasonLabel(item.reason) }}
          </span>
        </template>
      </div>
    </div>
    <p v-if="writer.error.value" class="okw__error" role="alert">{{ writer.error.value }}</p>
    <p v-if="active.length === 0" class="od-note">{{ t('ops.kw.empty') }}</p>
    <ul v-else class="okw__list">
      <li v-for="keyword in active" :key="keyword.keywordId" class="okw__item">
        <span class="od-keyword">{{ keyword.keyword }}</span>
        <el-button size="small" link type="danger" :disabled="disabled || writer.busy.value" @click="remove(keyword)">{{ t('ops.kw.remove') }}</el-button>
      </li>
    </ul>
    <details v-if="removed.length > 0" class="okw__removed">
      <summary>{{ t('ops.kw.removed', { n: removed.length }) }}</summary>
      <ul class="od-list">
        <li v-for="keyword in removed" :key="keyword.keywordId" class="od-keyword">{{ keyword.keyword }}</li>
      </ul>
    </details>
  </section>
</template>

<style scoped>
.okw {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.okw__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.okw__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
}

.okw__title::before {
  content: '';
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
}

.okw__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.okw__error {
  margin: 0;
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

.okw__rejected {
  margin-right: 6px;
}

.okw__list {
  display: flex;
  flex-direction: column;
  max-height: 240px;
  overflow-y: auto;
  margin: 0;
  padding: 0;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  list-style: none;
}

.okw__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-sm);
}

.okw__item:last-child {
  border-bottom: 0;
}

.okw__item:hover {
  background: var(--yfn-table-row-hover);
}

.okw__removed summary {
  cursor: pointer;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}
</style>
