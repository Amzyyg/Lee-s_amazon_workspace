<script setup lang="ts">
// Selection tray body (AC-ADV-36/38/39/40/48). Keyboard: Delete/Backspace on a focused item removes it
// and moves focus to the next item (or previous when it was last). Clear asks for confirmation.
import { computed, nextTick, ref } from 'vue'
import { ElPopconfirm as epPopconfirm } from 'element-plus/es/components/popconfirm/index'
import CopyButton from '../../../components/value/CopyButton.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import { announce } from '../../../composables/useAnnouncer'
import { t } from '../../../i18n'
import { registerLocalElementPlus } from '../../../plugins/elementPlus'
import { useTermSelectionStore } from '../../../stores/termSelection'
import type { TermKind } from '../../../types/advertising'
import { buildSelectionText, buildSelectionTsv } from '../../../utils/copyFormats'
import 'element-plus/theme-chalk/el-popconfirm.css'

registerLocalElementPlus(epPopconfirm)

const props = defineProps<{ kind: TermKind; viewedGroupKey: string | null; showTitle: boolean; title: string }>()
const emit = defineEmits<{ simulate: [] }>()

const selection = useTermSelectionStore()
const listRef = ref<HTMLUListElement | null>(null)

const items = computed(() => selection.list(props.kind))
const otherGroup = computed(() => selection.otherGroupItems(props.kind, props.viewedGroupKey))
const otherKeys = computed(() => new Set(otherGroup.value.map((item) => item.itemKey)))
const groupCount = computed(() => selection.groupCount(props.kind))
const tsv = computed(() => buildSelectionTsv(items.value))
const text = computed(() => buildSelectionText(items.value))

function removeAt(index: number): void {
  const item = items.value[index]
  if (!item) return
  selection.remove(props.kind, item.itemKey)
  announce(t('terms.selection.removed', { text: item.text }))
  void nextTick(() => {
    const buttons = listRef.value?.querySelectorAll<HTMLElement>('[data-tray-item]')
    if (!buttons || buttons.length === 0) return
    buttons[Math.min(index, buttons.length - 1)]?.focus()
  })
}

function onItemKey(event: KeyboardEvent, index: number): void {
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    removeAt(index)
  }
}

function clearAll(): void {
  selection.clear(props.kind)
  announce(t('terms.selection.cleared'))
}
</script>

<template>
  <div class="tray">
    <h2 v-if="showTitle" class="tray__title">{{ title }}</h2>

    <div v-if="selection.clearedByScope" class="tray__notice" role="status">
      <span>{{ t('terms.selection.clearedScope') }}</span>
      <el-button link size="small" @click="selection.dismissClearedNotice()">{{ t('common.dismiss') }}</el-button>
    </div>
    <div v-if="groupCount > 1" class="tray__info">{{ t('terms.selection.crossGroup', { count: groupCount }) }}</div>
    <div v-if="otherGroup.length > 0" class="tray__warn" role="status">
      {{ t('terms.selection.otherGroupWarning', { count: otherGroup.length }) }}
    </div>

    <p v-if="items.length === 0" class="tray__empty">{{ t('terms.selection.empty') }}</p>
    <ul v-else ref="listRef" class="tray__list" role="list">
      <li v-for="(item, index) in items" :key="item.itemKey" class="tray__item">
        <button
          type="button"
          class="tray__item-main"
          data-tray-item
          :aria-label="t('terms.selection.itemLabel', { text: item.text })"
          @keydown="onItemKey($event, index)"
        >
          <span class="tray__item-text">{{ item.text }}</span>
          <span class="tray__item-badges">
            <TagBadge :label="item.sourceFamily === 'keyword' ? t('family.keyword') : t('family.productTarget')" />
            <TagBadge v-if="otherKeys.has(item.itemKey)" :label="t('terms.selection.otherGroup')" tone="warning" />
            <TagBadge v-if="item.targetId === null" :label="t('terms.noTargetId')" tone="warning" />
          </span>
        </button>
        <button type="button" class="tray__remove" :aria-label="t('terms.selection.remove', { text: item.text })" @click="removeAt(index)">
          x
        </button>
      </li>
    </ul>

    <footer class="tray__actions">
      <CopyButton :text="tsv" :label="t('terms.selection.copyTable')" show-text />
      <CopyButton :text="text" :label="t('terms.selection.copyText')" show-text />
      <el-popconfirm :title="t('terms.selection.clearConfirm')" @confirm="clearAll">
        <template #reference>
          <el-button size="small" :disabled="items.length === 0">{{ t('terms.selection.clear') }}</el-button>
        </template>
      </el-popconfirm>
      <el-button size="small" class="tray__whatif" :disabled="items.length === 0" @click="emit('simulate')">
        {{ t('terms.selection.simulate') }}
      </el-button>
    </footer>
  </div>
</template>

<style scoped>
.tray {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
}

.tray__title {
  font-size: var(--yfn-fs-md);
}

.tray__notice,
.tray__warn,
.tray__info {
  padding: var(--yfn-space-1) var(--yfn-space-2);
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-sm);
}

.tray__notice {
  display: flex;
  justify-content: space-between;
  gap: var(--yfn-space-2);
  background: var(--yfn-info-50);
  color: var(--yfn-info-600);
}

.tray__info {
  background: var(--yfn-surface-sunken);
  color: var(--yfn-text-secondary);
}

.tray__warn {
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
}

.tray__empty {
  margin: 0;
  color: var(--yfn-text-muted);
}

.tray__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.tray__item {
  display: flex;
  align-items: stretch;
  gap: 2px;
}

.tray__item-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 4px var(--yfn-space-2);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font: inherit;
  text-align: left;
}

.tray__item-text {
  overflow-wrap: anywhere;
}

.tray__item-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.tray__remove {
  flex: 0 0 28px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  font: inherit;
  cursor: pointer;
}

.tray__remove:hover {
  border-color: var(--yfn-danger-600);
  color: var(--yfn-danger-600);
}

.tray__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-2);
  padding-top: var(--yfn-space-2);
  border-top: 1px solid var(--yfn-border);
}

.tray__whatif {
  border-color: var(--yfn-whatif-600);
  color: var(--yfn-whatif-600);
}
</style>
