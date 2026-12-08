<script setup lang="ts">
// Plain and grouped worksheets use the same published field, width, header sort action and cell renderer.
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { FbaRow } from '../../types/inventory'
import { formatTimestamp } from '../../utils/format'
import { columnValue, type FbaColumnDef } from './fbaColumns'
import QuantityCell from './QuantityCell.vue'

const props = defineProps<{
  column: FbaColumnDef
  pinned?: boolean
  brandPublished?: boolean
  sortable: boolean
  arrow: string
  title: string
  blocked: boolean
}>()
const emit = defineEmits<{ sort: [column: FbaColumnDef] }>()
const idMax: Record<string, number> = { asin: 12, fnsku: 14 }
const text = (row: FbaRow): string | null => columnValue(row, props.column)
const brand = (row: FbaRow): string | null => props.brandPublished && row.mode === 'current' ? row.identity.brandName : null
</script>

<template>
  <el-table-column :key="column.key" :column-key="column.key" :label="t(column.labelKey)" :width="column.width" :min-width="column.minWidth"
    :align="column.align ?? 'left'" :fixed="pinned ? 'left' : false" :class-name="column.kind === 'quantity' ? 'fbw-number' : undefined">
    <template #header>
      <button v-if="sortable" class="fb-sort" type="button" :class="{ 'fbw-sorted': arrow !== '↕' }" :title="title" :aria-label="title" :disabled="blocked" @click="emit('sort', column)">
        {{ t(column.labelKey) }} <span class="fb-sort__arrow" aria-hidden="true">{{ arrow }}</span>
      </button>
      <span v-else>{{ t(column.labelKey) }}</span>
    </template>
    <template #default="{ row }">
      <QuantityCell v-if="column.kind === 'quantity'" :value="text(row)" />
      <template v-else-if="column.kind === 'image'">
        <img v-if="text(row)" :src="text(row) ?? ''" alt="" class="fb-thumb" loading="lazy" referrerpolicy="no-referrer" />
        <span v-else class="fb-nothumb" :title="t('listing.noImage')" />
      </template>
      <span v-else-if="column.kind === 'product'" class="fb-prod" :title="[text(row), brand(row)].filter(Boolean).join(' · ')">
        <strong v-if="text(row)" class="fb-clip">{{ text(row) }}</strong><ValueText v-else state="null" />
        <small v-if="brand(row)" class="fb-brand">{{ brand(row) }}</small>
      </span>
      <span v-else-if="column.kind === 'category'" class="fb-prod">
        <span v-if="row.identity.categoryName ?? row.identity.categoryCode" class="fb-clip" :title="row.identity.categoryName ?? row.identity.categoryCode">{{ row.identity.categoryName ?? row.identity.categoryCode }}</span>
        <ValueText v-else state="null" />
        <IdText :value="row.identity.categoryCode" :label="t(column.labelKey)" :max="12" icon-copy />
        <TagBadge v-if="row.identity.categoryMatched === false" :label="t('fba.category.unclassified')" tone="warning" :title="t('fba.category.unclassifiedHint')" />
      </span>
      <IdText v-else-if="column.kind === 'id'" :value="text(row)" :label="t(column.labelKey)" :max="idMax[column.key] ?? 18" icon-copy />
      <ValueText v-else-if="text(row) === null" state="null" />
      <TagBadge v-else-if="column.kind === 'tag'" :label="text(row) ?? ''" :title="text(row)" />
      <span v-else-if="column.kind === 'timestamp'" class="yfn-num" :title="text(row) ?? undefined">{{ formatTimestamp(text(row)) ?? text(row) }}</span>
      <span v-else-if="column.kind === 'date'" class="yfn-num">{{ text(row) }}</span>
      <span v-else class="fb-clip" :title="text(row) ?? undefined">{{ text(row) }}</span>
    </template>
  </el-table-column>
</template>
