<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { ReconciliationRow } from '../../api/inventoryReconciliation'
import ValueText from '../../components/value/ValueText.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { DomesticQuery, DomesticRow, DomesticSkuGroup } from '../../types/domesticInventory'
import {
  buildDomesticRowEvidence,
  domesticEvidenceKindOf,
  hasDomesticRowIdentity,
  type DomesticEvidenceTarget,
} from './DomesticCell.vue'
import { isDomesticObservedColumn, type DomesticObservedKey } from './domesticColumns'
import {
  isPositiveDomesticDecimal,
  isSkuReconSameStockScope,
  reconciliationKeyOfSkuGroup,
  skuTotalOf,
} from './domesticSkuRows'
import { columnValue, type FbaColumnDef } from './fbaColumns'
import DomesticQuantity from './DomesticQuantity.vue'

const props = defineProps<{
  group: DomesticSkuGroup
  column: FbaColumnDef
  applied?: DomesticQuery
  reconciliation?: ReconciliationRow
  reconciliationLoading?: boolean
  reconciliationError?: string | null
  showCoverage?: boolean
  locked?: boolean
  expanded?: boolean
  findWarehouseReconciliation?: (row: DomesticRow) => ReconciliationRow | undefined
}>()
const emit = defineEmits<{
  selectWarehouse: [target: DomesticEvidenceTarget]
  expand: [trigger: HTMLElement | null]
  retryReconciliation: []
}>()

const bp = useBreakpoint()
const chooserOpen = ref(false)
const triggerButton = ref<HTMLButtonElement | null>(null)
watch(
  () => props.locked,
  (locked) => {
    if (locked) chooserOpen.value = false
  },
)

const isObserved = computed(() => isDomesticObservedColumn(props.column))
const skuKey = computed(() => reconciliationKeyOfSkuGroup(props.group))
const groupUnit = computed(() => props.group.unit?.trim() || null)
const sameScope = computed(() =>
  props.applied ? isSkuReconSameStockScope(props.group, props.reconciliation, props.applied) : false,
)
const observedValue = computed(() =>
  isObserved.value && props.reconciliation ? props.reconciliation[props.column.key as DomesticObservedKey] : null,
)
const total = computed(() => (isObserved.value ? null : skuTotalOf(props.group, props.column)))
const coverage = computed(() =>
  total.value === null ? '' : t('domestic.ws.coverage', { reported: total.value.reported, missing: total.value.missing }),
)
const evidenceKind = computed(() => domesticEvidenceKindOf(props.column.key))
const canOpenSkuEvidence = computed(() => !props.showCoverage && evidenceKind.value !== null && skuKey.value !== null)
const canChooseWarehouse = computed(
  () => !isObserved.value && !props.showCoverage && evidenceKind.value !== null && props.group.warehouses.length > 0,
)
const kindLabel = computed(() => t(props.column.labelKey))
const skuDrillLabel = computed(() => {
  const sku = props.group.sku ?? ''
  const scopePrefix = !sameScope.value ? `${t('domestic.ws.allWhBadge')} · ` : ''
  return `${scopePrefix}${t('domestic.ws.openSkuEvidence')} · ${kindLabel.value}${sku ? `（${sku}）` : ''}`
})
const triggerLabel = computed(() => {
  const sku = props.group.sku ?? ''
  return sku
    ? `选择具体仓库查看${kindLabel.value}（${sku} · ${props.group.warehouseCount} 个匹配仓库）`
    : `选择具体仓库查看${kindLabel.value}`
})
const popoverWidth = computed(() => Math.min(324, Math.max(240, bp.width.value - 24)))
const warehouseItems = computed(() =>
  props.group.warehouses.map((row) => ({
    rowKey: row.rowKey,
    warehouseName: row.identity.warehouseName,
    warehouseId: row.identity.warehouseId,
    rowValue: columnValue(row, props.column),
    hasIdentity: hasDomesticRowIdentity(row),
    target: buildDomesticRowEvidence(row, props.column, props.expanded ? props.findWarehouseReconciliation?.(row) : undefined),
  })),
)

function openSkuDirect(): void {
  const key = skuKey.value
  const kind = evidenceKind.value
  if (!key || !kind || props.locked) return
  const recon = props.reconciliation
  const reconValidUnit = recon?.unit ?? null
  let originalQuantity: string | null = null
  if (isObserved.value) {
    const isDiffCol = props.column.key === 'positiveGap' || props.column.key === 'excess'
    originalQuantity = reconValidUnit && (!isDiffCol || sameScope.value) ? observedValue.value : null
  } else if (sameScope.value) {
    originalQuantity = total.value?.sum ?? null
  } else if (props.column.key === 'poQuantity' && reconValidUnit) {
    originalQuantity = recon?.erpQuantity ?? null
  }
  emit('selectWarehouse', {
    sourceAccount: key.sourceAccount,
    warehouseId: null,
    groupBy: 'sku',
    sku: key.sku,
    kind,
    originalQuantity,
    unit: recon ? recon.unit : (sameScope.value ? groupUnit.value : undefined),
    reconciliation: recon,
  })
}

function pickWarehouse(next: DomesticEvidenceTarget | null): void {
  if (!next || props.locked) return
  chooserOpen.value = false
  emit('selectWarehouse', next)
}

function expandBreakout(): void {
  if (props.locked) return
  chooserOpen.value = false
  emit('expand', triggerButton.value)
}
</script>

<template>
  <div v-if="isObserved" class="dw-balance">
    <span v-if="!skuKey" class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unknownVerify') }}</span>
    <span v-else-if="!reconciliation && reconciliationLoading" class="dw-muted-state">{{ t('domestic.ws.reconLoading') }}</span>
    <button
      v-else-if="!reconciliation && reconciliationError"
      type="button"
      class="dw-drill-btn dw-drill-btn--unknown"
      :disabled="locked"
      @click.stop="emit('retryReconciliation')"
    >
      {{ t('domestic.ws.reconFailedShort') }} · {{ t('state.retry') }}
    </button>
    <button
      v-else-if="group.unitConflict"
      type="button"
      class="dw-drill-btn dw-drill-btn--unknown"
      :disabled="locked"
      :title="skuDrillLabel"
      @click.stop="openSkuDirect"
    >
      {{ t('domestic.ws.mixedBlocked') }}
    </button>
    <button
      v-else-if="!groupUnit || (reconciliation && reconciliation.unit === null)"
      type="button"
      class="dw-drill-btn dw-drill-btn--unknown"
      :disabled="locked"
      :title="skuDrillLabel"
      @click.stop="openSkuDirect"
    >
      {{ groupUnit ? t('domestic.ws.allWhMixed') : t('domestic.ws.unitBlocked') }}
    </button>
    <button
      v-else-if="(column.key === 'positiveGap' || column.key === 'excess') && !sameScope"
      type="button"
      class="dw-drill-btn dw-drill-btn--quiet"
      :disabled="locked"
      :title="t('domestic.ws.scopeDiffHint')"
      @click.stop="openSkuDirect"
    >
      {{ t('domestic.ws.scopeDiffSuppressed') }}
    </button>
    <button
      v-else-if="observedValue !== null"
      type="button"
      class="dw-drill-btn"
      :class="{
        'dw-drill-btn--danger': (column.key === 'positiveGap' || column.key === 'deliveredNotReceivedQuantity') && isPositiveDomesticDecimal(observedValue),
        'dw-drill-btn--purple': column.key === 'excess' && isPositiveDomesticDecimal(observedValue),
        'dw-drill-btn--doc': !((column.key === 'positiveGap' || column.key === 'deliveredNotReceivedQuantity' || column.key === 'excess') && isPositiveDomesticDecimal(observedValue)),
      }"
      :disabled="locked"
      :title="sameScope ? skuDrillLabel : t('domestic.ws.scopeDiffHint')"
      @click.stop="openSkuDirect"
    >
      <span v-if="!sameScope" class="dw-flag dw-flag--warn">
        {{ reconciliation?.unit && reconciliation.unit !== groupUnit ? t('domestic.ws.allWhUnitBadge', { unit: reconciliation.unit }) : t('domestic.ws.allWhBadge') }}
      </span>
      <span v-if="column.key === 'excess' && isPositiveDomesticDecimal(observedValue)" aria-hidden="true">+</span>
      <DomesticQuantity :value="observedValue" />
    </button>
    <button
      v-else
      type="button"
      class="dw-drill-btn"
      :class="isPositiveDomesticDecimal(reconciliation?.erpQuantity ?? total?.sum) || (reconciliation && reconciliation.evidenceRows > 0) ? 'dw-drill-btn--unknown' : 'dw-drill-btn--quiet'"
      :disabled="locked"
      :title="sameScope ? skuDrillLabel : t('domestic.ws.scopeDiffHint')"
      @click.stop="openSkuDirect"
    >
      {{
        `${sameScope ? '' : `${t('domestic.ws.allWhBadge')} · `}${
          reconciliation && reconciliation.evidenceRows === 0
            ? (isPositiveDomesticDecimal(reconciliation.erpQuantity) ? t('domestic.ws.missingDocsVerify') : t('domestic.ws.noDocs'))
            : t('domestic.ws.unknownVerify')
        }`
      }}
    </button>
    <div v-if="reconciliation && reconciliation.unit !== null && column.key === 'undeliveredQuantity'" class="dw-obs-flags">
      <small v-if="reconciliation.evidenceRows > 0 && reconciliation.difference === null" class="dw-flag dw-flag--warn">{{ t('domestic.ws.partialObs') }}</small>
      <small v-if="reconciliation.missingHeaderRows > 0" class="dw-flag dw-flag--warn">{{ t('domestic.ws.missingHeaderTag', { count: reconciliation.missingHeaderRows }) }}</small>
      <small v-if="reconciliation.unknownStatusRows > 0" class="dw-flag dw-flag--warn">{{ t('domestic.ws.unknownStatusTag', { count: reconciliation.unknownStatusRows }) }}</small>
    </div>
    <div v-else-if="reconciliation && sameScope && column.key === 'positiveGap'" class="dw-obs-flags">
      <small v-if="reconciliation.evidenceRows === 0 && isPositiveDomesticDecimal(reconciliation.erpQuantity)" class="dw-flag dw-flag--danger">{{ t('domestic.ws.missingDocsVerify') }}</small>
      <small v-else-if="reconciliation.incompleteRows > 0 && reconciliation.missingHeaderRows === 0 && reconciliation.unknownStatusRows === 0" class="dw-flag dw-flag--warn">{{ t('domestic.ws.incompleteTag', { count: reconciliation.incompleteRows }) }}</small>
    </div>
  </div>
  <div v-else class="dw-balance" :title="coverage || undefined">
    <span v-if="canOpenSkuEvidence || canChooseWarehouse" class="dw-agg-entry" @click.stop>
      <button
        v-if="canOpenSkuEvidence && total?.sum !== null && total?.sum !== undefined"
        type="button"
        class="dw-drill-btn"
        :class="{ 'dw-drill-btn--ref': column.key === 'purchaseQuantity' }"
        :disabled="locked"
        :title="skuDrillLabel"
        :aria-label="skuDrillLabel"
        @click.stop="openSkuDirect"
      >
        <DomesticQuantity :value="total.sum" />
      </button>
      <button
        v-else-if="canOpenSkuEvidence && (group.unitConflict || !groupUnit)"
        type="button"
        class="dw-drill-btn dw-drill-btn--unknown"
        :disabled="locked"
        :title="skuDrillLabel"
        :aria-label="skuDrillLabel"
        @click.stop="openSkuDirect"
      >
        {{ t(group.unitConflict ? 'domestic.ws.mixedBlocked' : 'domestic.ws.unitBlocked') }}
      </button>
      <DomesticQuantity v-else :value="total?.sum ?? null" />
      <el-popover v-if="canChooseWarehouse" v-model:visible="chooserOpen" trigger="click" placement="bottom-end" :width="popoverWidth">
        <template #reference>
          <button
            ref="triggerButton"
            type="button"
            class="dw-agg-btn"
            :class="{ 'dw-agg-btn--open': chooserOpen }"
            :disabled="locked"
            :title="triggerLabel"
            :aria-label="triggerLabel"
            :aria-expanded="chooserOpen"
          >
            <span class="dw-agg-caret" aria-hidden="true">▾</span>
          </button>
        </template>
        <div class="dw-chooser" @click.stop>
          <header class="dw-chooser__head">
            <strong>选择具体仓库查看{{ kindLabel }}</strong>
            <small>汇总值不作为单仓数量，按所选仓库原始记录打开（匹配 {{ group.warehouseCount }} 仓）</small>
          </header>
          <ul class="dw-chooser__list" role="list">
            <li v-for="item in warehouseItems" :key="item.rowKey">
              <button
                type="button"
                class="dw-chooser__item"
                :disabled="locked || item.target === null"
                @click.stop="pickWarehouse(item.target)"
              >
                <span class="dw-chooser__wh">
                  <strong v-if="item.warehouseName" class="dw-clip" :title="item.warehouseName">{{ item.warehouseName }}</strong>
                  <strong v-else-if="item.warehouseId" class="dw-clip" :title="item.warehouseId">{{ item.warehouseId }}</strong>
                  <ValueText v-else state="null" />
                  <small v-if="item.warehouseId && item.warehouseName" class="dw-chooser__id">{{ item.warehouseId }}</small>
                  <small v-if="!item.hasIdentity" class="dw-chooser__note">缺少仓库/SKU标识</small>
                  <small v-else-if="item.rowValue === null" class="dw-chooser__note">该仓未上报此项数量</small>
                </span>
                <span class="dw-chooser__qty">
                  <DomesticQuantity :value="item.rowValue" />
                </span>
              </button>
            </li>
          </ul>
          <footer class="dw-chooser__foot">
            <button type="button" class="dw-chooser__expand" :disabled="locked" @click.stop="expandBreakout">
              {{ expanded ? '定位下方仓库明细对照' : '展开仓库明细对照' }}
            </button>
          </footer>
        </div>
      </el-popover>
    </span>
    <DomesticQuantity v-else :value="total?.sum ?? null" />
    <small v-if="total && (showCoverage || total.missing > 0)" :class="{ 'dw-warn': total.missing > 0 }">{{ coverage }}</small>
    <small v-if="group.unitConflict" class="dw-warn" :title="t('domestic.sku.unitConflictHint')">{{ t('domestic.ws.mixed') }}</small>
  </div>
</template>

<style scoped>
.dw-agg-entry {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 3px;
}

.dw-agg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 19px;
  min-height: 21px;
  padding: 1px 4px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-family: var(--yfn-font-table-mono);
  font-weight: var(--yfn-fw-bold);
  font-variant-numeric: tabular-nums;
  line-height: 1.25;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.dw-agg-btn :deep(.dw-qty) {
  color: inherit;
}

.dw-agg-btn--ref {
  background: var(--yfn-surface-panel);
  border-color: var(--yfn-border-strong);
  color: var(--yfn-brand-600);
}

.dw-agg-btn:hover:not(:disabled),
.dw-agg-btn--open {
  background: var(--yfn-primary-fill);
  border-color: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
}

.dw-agg-btn:disabled {
  background: var(--yfn-disabled-bg);
  border-color: var(--yfn-disabled-border);
  color: var(--yfn-text-disabled);
  cursor: not-allowed;
}

.dw-agg-btn:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: 1px;
}

.dw-agg-caret {
  font-size: var(--yfn-fs-xs);
  line-height: 1;
}

.dw-chooser {
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: var(--yfn-text-primary);
  text-align: start;
  font-variant-numeric: tabular-nums;
}

.dw-chooser__head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.dw-chooser__head strong {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
}

.dw-chooser__head small {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
  line-height: 1.35;
}

.dw-chooser__list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 220px;
  overflow-y: auto;
}

.dw-chooser__item {
  width: 100%;
  min-height: 34px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 8px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-primary);
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.dw-chooser__item:hover:not(:disabled) {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
}

.dw-chooser__item:disabled {
  background: var(--yfn-surface-subtle);
  border-color: var(--yfn-border-subtle);
  color: var(--yfn-text-disabled);
  cursor: not-allowed;
}

.dw-chooser__wh {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}

.dw-chooser__wh strong {
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
}

.dw-chooser__id {
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.dw-chooser__note {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-warning-600);
}

.dw-chooser__qty {
  flex: none;
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-brand-700);
}

.dw-chooser__item:disabled .dw-chooser__qty {
  color: var(--yfn-text-muted);
}

.dw-chooser__foot {
  padding-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
  display: flex;
  justify-content: flex-end;
}

.dw-chooser__expand {
  width: 100%;
  min-height: 30px;
  padding: 4px 8px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.dw-chooser__expand:hover:not(:disabled) {
  background: var(--yfn-primary-fill);
  border-color: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
}

@media (max-width: 767px) {
  .dw-agg-btn,
  .dw-chooser__item,
  .dw-chooser__expand {
    min-height: 44px;
  }

  .dw-agg-btn {
    min-width: 44px;
    padding: 4px 8px;
  }
}
</style>
