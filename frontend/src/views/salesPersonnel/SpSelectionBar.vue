<script setup lang="ts">
// Batch controls over the exact selection of row ids: select every row matching the filters (all pages), select a whole
// site across the filtered view, clear, assign the selection to one selected operator, or delete it. The counts always say
// how many selected rows are currently hidden by filters, because a bulk action changes them as well.
import { ref, watch } from 'vue'
import { t } from '../../i18n'

const props = defineProps<{
  selectedCount: number
  hiddenCount: number
  matchingCount: number
  sites: string[]
  operators: string[]
  locked: boolean
  writesBlocked: boolean
}>()
const emit = defineEmits<{ selectMatching: []; selectSite: [site: string]; clear: []; assign: [operatorName: string]; remove: [] }>()

const operator = ref('')
const site = ref('')

watch(
  () => props.operators,
  (names) => {
    if (!names.includes(operator.value)) operator.value = ''
  },
)
watch(
  () => props.sites,
  (names) => {
    if (!names.includes(site.value)) site.value = ''
  },
)
</script>

<template>
  <div class="ssb" :class="{ 'ssb--active': selectedCount > 0 }" role="toolbar" :aria-label="t('sp.selection.label')">
    <div class="ssb__group">
      <span class="ssb__count yfn-num" aria-live="polite">
        <span class="ssb__pill" :class="{ 'is-selected': selectedCount > 0 }">{{ t('sp.selection.selected', { count: selectedCount }) }}</span>
        <span v-if="hiddenCount > 0" class="ssb__hidden">{{ t('sp.selection.hidden', { count: hiddenCount }) }}</span>
      </span>
      <el-button size="small" :disabled="locked || matchingCount === 0" @click="emit('selectMatching')">{{ t('sp.selection.selectMatching', { count: matchingCount }) }}</el-button>
      <span class="ssb__site">
        <el-select v-model="site" class="ssb__site-sel" size="small" clearable :disabled="locked || sites.length === 0" :placeholder="t('sp.selection.sitePlaceholder')" :aria-label="t('sp.selection.sitePlaceholder')">
          <el-option v-for="s in sites" :key="s" :value="s" :label="s" />
        </el-select>
        <el-button size="small" :disabled="locked || site === ''" @click="emit('selectSite', site)">{{ t('sp.selection.selectSite') }}</el-button>
      </span>
      <el-button size="small" :disabled="locked || selectedCount === 0" @click="emit('clear')">{{ t('sp.selection.clear') }}</el-button>
    </div>
    <div class="ssb__group ssb__group--actions">
      <el-select v-model="operator" class="ssb__op-sel" size="small" :disabled="locked || writesBlocked || operators.length === 0" :placeholder="operators.length === 0 ? t('sp.assign.noOperators') : t('sp.selection.operatorPlaceholder')" :aria-label="t('sp.selection.operatorPlaceholder')">
        <el-option v-for="name in operators" :key="name" :value="name" :label="name" />
      </el-select>
      <el-button size="small" type="primary" :disabled="locked || writesBlocked || selectedCount === 0 || operator === ''" @click="emit('assign', operator)">{{ t('sp.selection.assign', { count: selectedCount }) }}</el-button>
      <el-button size="small" type="danger" plain :disabled="locked || writesBlocked || selectedCount === 0" @click="emit('remove')">{{ t('sp.selection.delete', { count: selectedCount }) }}</el-button>
    </div>
  </div>
</template>

<style scoped>
.ssb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 6px var(--yfn-bar-px);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.ssb--active {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-surface-head);
}

.ssb__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ssb__group--actions {
  margin-left: auto;
}

.ssb__site {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ssb__site-sel {
  width: 120px;
}

.ssb__op-sel {
  width: 164px;
}

.ssb__count {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ssb__pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  line-height: 18px;
}

.ssb__pill.is-selected {
  border-color: var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
}

.ssb__hidden {
  padding: 1px 7px;
  border: 1px solid var(--yfn-warning-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}
</style>
