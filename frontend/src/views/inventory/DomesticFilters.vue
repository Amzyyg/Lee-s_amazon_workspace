<script setup lang="ts">
import { computed, useId } from 'vue'
import { ElTreeSelect as epTreeSelect } from 'element-plus/es/components/tree-select/index'
import OptionSelect from '../../components/form/OptionSelect.vue'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import 'element-plus/theme-chalk/el-text.css'
import 'element-plus/theme-chalk/el-tree.css'
import 'element-plus/theme-chalk/el-tree-select.css'

registerLocalElementPlus(epTreeSelect)
import type { QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import type { OptionSet } from '../../types/common'
import type { FbaCategoryOption } from '../../types/inventory'
import type { DomesticOptions, DomesticQuery } from '../../types/domesticInventory'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { DOMESTIC_STOCK_PRESENCE } from './domesticCodec'

const props = defineProps<{
  options: DomesticOptions; draft: DomesticQuery; dirty: boolean; issues: QueryIssue[]; loading: boolean; compact?: boolean
}>()
const emit = defineEmits<{ apply: []; discard: []; reset: [] }>()
const uid = useId()

const ownerSet = computed<OptionSet>(() => {
  const cap = props.options.capabilities.find(entry => entry.key === 'owner')
  return cap && !cap.available ? { ...props.options.owners, state: 'unavailable', unavailableReason: cap.unavailableReason ?? props.options.owners.unavailableReason } : props.options.owners
})
function reason(set: OptionSet): string | null {
  return set.state === 'unavailable' ? (set.unavailableReason ?? t('options.unavailable')) : null
}
const categorySet = computed(() => props.options.categories)
const categoryReason = computed(() => {
  const cap = props.options.capabilities.find(entry => entry.key === 'category')
  if (cap && !cap.available) return cap.unavailableReason ?? t('fba.category.unavailable')
  return categorySet.value.state === 'available' ? null : categorySet.value.unavailableReason ?? t('fba.category.unavailable')
})
interface CategoryNode { value: string; label: string; rawLabel: string; children: CategoryNode[] }
function categoryLabel(option: FbaCategoryOption): string {
  const name = categoryDisplayName(option.label)
  if (!option.state || option.state === 'Active') return name
  return `${name} · ${option.state.toLowerCase() === 'inactive' ? t('fba.category.inactive') : option.state}`
}
const categoryTree = computed<CategoryNode[]>(() => {
  const entries = categorySet.value.options
  const nodes = new Map<string, CategoryNode>()
  for (const option of entries) nodes.set(option.id, { value: option.id, label: categoryLabel(option), rawLabel: option.label, children: [] })
  const roots: CategoryNode[] = []
  for (const option of entries) {
    const node = nodes.get(option.id)!
    const parent = option.parentCode ? nodes.get(option.parentCode) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
})
function onCategory(value: unknown): void { props.draft.categoryIds = Array.isArray(value) ? value.map(String) : [] }
function apply(): void { if (!props.loading && !props.issues.length) emit('apply') }
function shortcut(event: KeyboardEvent): void {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); apply() }
}
</script>

<template>
  <form class="dw-filter" :class="{ 'dw-filter--compact': compact }" role="search" :aria-label="t('domestic.ws.scope')" @submit.prevent="apply" @keydown="shortcut">
    <div class="dw-filter__row">
      <div class="dw-filter__fields">
        <div class="dw-field dw-field--text">
          <label :for="`${uid}-text`">{{ t('filter.text') }}</label>
          <el-input :id="`${uid}-text`" v-model="draft.text" clearable :placeholder="t('domestic.text.placeholder')" />
        </div>

        <div class="dw-field">
          <label :for="`${uid}-warehouse`">{{ t('fba.filter.warehouse') }}</label>
          <OptionSelect :id="`${uid}-warehouse`" v-model="draft.warehouseIds" :option-set="options.warehouses" />
          <el-tooltip v-if="reason(options.warehouses)" :content="reason(options.warehouses) ?? ''" placement="bottom">
            <span class="dw-why" tabindex="0" role="note">
              <span aria-hidden="true">!</span>
              <span class="yfn-sr-only">{{ reason(options.warehouses) }}</span>
            </span>
          </el-tooltip>
        </div>

        <div class="dw-field">
          <label :for="`${uid}-owner`">{{ t('domestic.column.owner') }}</label>
          <OptionSelect :id="`${uid}-owner`" v-model="draft.ownerIds" :option-set="ownerSet" />
          <el-tooltip v-if="reason(ownerSet)" :content="reason(ownerSet) ?? ''" placement="bottom">
            <span class="dw-why" tabindex="0" role="note">
              <span aria-hidden="true">!</span>
              <span class="yfn-sr-only">{{ reason(ownerSet) }}</span>
            </span>
          </el-tooltip>
        </div>

        <div class="dw-field dw-field--cat">
          <label :for="`${uid}-category`">{{ t('fba.filter.category') }}</label>
          <el-tree-select :id="`${uid}-category`" :model-value="draft.categoryIds" :data="categoryTree" node-key="value"
            :props="{ label: 'label', children: 'children' }" multiple show-checkbox check-strictly filterable clearable
            collapse-tags collapse-tags-tooltip :render-after-expand="false" :disabled="categoryReason !== null"
            :placeholder="t('fba.category.placeholder')" @update:model-value="onCategory">
            <template #default="{ data }"><span :title="data.rawLabel" :aria-label="data.rawLabel">{{ data.label }}</span></template>
          </el-tree-select>
          <el-tooltip :content="categoryReason ?? t('fba.category.treeHint')" placement="bottom">
            <span class="dw-why" :class="{ 'dw-why--info': categoryReason === null }" tabindex="0" role="note">
              <span aria-hidden="true">{{ categoryReason ? '!' : 'i' }}</span>
              <span class="yfn-sr-only">{{ categoryReason ?? t('fba.category.treeHint') }}</span>
            </span>
          </el-tooltip>
        </div>

        <fieldset class="dw-presence">
          <legend>{{ t('fba.filter.stockPresence') }}</legend>
          <div class="dw-presence__opts">
            <label v-for="presence in DOMESTIC_STOCK_PRESENCE" :key="presence" :class="{ 'dw-presence__opt--on': draft.stockPresence === presence }">
              <input v-model="draft.stockPresence" type="radio" :name="`${uid}-stock`" :value="presence" />
              <span>{{ t(`fba.stock.${presence}`) }}</span>
            </label>
          </div>
        </fieldset>
      </div>

      <div class="dw-filter__actions">
        <span v-if="dirty" role="status" class="dw-dirty">{{ t('query.unapplied') }}</span>
        <el-button v-if="dirty" size="small" text @click="emit('discard')">{{ t('query.discard') }}</el-button>
        <el-button size="small" @click="emit('reset')">{{ t('query.reset') }}</el-button>
        <el-button size="small" native-type="submit" type="primary" :loading="loading" :disabled="issues.length > 0">{{ t(dirty ? 'query.apply' : 'query.rerun') }}</el-button>
      </div>
    </div>

    <ul v-if="issues.length" class="dw-filter__issues" aria-live="polite">
      <li v-for="issue in issues" :key="`${issue.field}:${issue.messageKey}`">{{ t(issue.messageKey) }}</li>
    </ul>
  </form>
</template>
