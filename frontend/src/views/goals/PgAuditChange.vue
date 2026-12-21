<script setup lang="ts">
// Concise before/after diff of a single audit record in 万 (10k CNY), with exact ¥ tooltips.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { PgAuditRow } from '../../types/performanceGoals'
import { formatMoneyExact, formatWanSmart } from './pgDecimal'
import { describeAudit, type AuditClaim } from './pgModel'

const props = defineProps<{ row: PgAuditRow }>()
const detail = computed(() => describeAudit(props.row.action, props.row.before, props.row.after))

const monthsText = (list: readonly number[] | null): string =>
  list === null ? '—' : list.length === 0 ? t('pg.audit.noMonths') : list.map((m) => t('pg.monthN', { month: m })).join('、')

const wanText = (yuan: string | null): string => (yuan === null ? t('pg.audit.blank') : formatWanSmart(yuan))
const exactTip = (yuan: string | null): string | undefined => formatMoneyExact(yuan) || undefined
const claimText = (c: AuditClaim): string =>
  `${c.ownerName} · ${c.fromMonth} → ${c.toMonth ?? t('pg.audit.openWindow')}`

function statusLabel(status: string | null): string {
  if (status === 'active') return t('pg.audit.status.active')
  if (status === 'removed') return t('pg.audit.status.removed')
  if (status === 'outside') return t('pg.audit.status.outside')
  return status ?? '—'
}
</script>

<template>
  <div class="pga">
    <template v-if="detail.kind === 'targets'">
      <table class="pga__table">
        <thead>
          <tr>
            <th>{{ t('pg.month') }}</th>
            <th>{{ t('pg.audit.salesLabel') }}</th>
            <th>{{ t('pg.audit.profitLabel') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in detail.rows" :key="r.month">
            <th scope="row">{{ t('pg.monthN', { month: r.month }) }}</th>
            <td>
              <span class="pga__old" :title="exactTip(r.before?.sales ?? null)">{{ wanText(r.before?.sales ?? null) }}</span>
              <span class="pga__arr" aria-hidden="true">→</span>
              <strong :title="exactTip(r.after?.sales ?? null)">{{ wanText(r.after?.sales ?? null) }}</strong>
            </td>
            <td>
              <span class="pga__old" :title="exactTip(r.before?.profit ?? null)">{{ wanText(r.before?.profit ?? null) }}</span>
              <span class="pga__arr" aria-hidden="true">→</span>
              <strong :title="exactTip(r.after?.profit ?? null)">{{ wanText(r.after?.profit ?? null) }}</strong>
            </td>
          </tr>
        </tbody>
      </table>
    </template>

    <template v-else-if="detail.kind === 'quarterRoster'">
      <p class="pga__qr">
        <span v-if="detail.quarter !== null" class="pga__mono">
          {{ row.year !== null ? `${row.year} Q${detail.quarter}` : `Q${detail.quarter}` }}
        </span>
        <strong v-if="detail.operator">{{ detail.operator }}</strong>
        <span class="pga__old">{{ statusLabel(detail.beforeStatus) }}</span>
        <span class="pga__arr" aria-hidden="true">→</span>
        <strong :class="detail.afterStatus === 'removed' ? 'pga__del' : 'pga__add'">
          {{ statusLabel(detail.afterStatus) }}
        </strong>
      </p>
      <p v-if="row.action === 'quarterRosterRemoved'" class="pga__muted">
        {{ t('pg.roster.effectRemovedNote') }}
      </p>
    </template>

    <template v-else-if="detail.kind === 'roster'">
      <p v-if="detail.added.length > 0" class="pga__add">+ {{ monthsText(detail.added) }}</p>
      <p v-if="detail.removed.length > 0" class="pga__del">− {{ monthsText(detail.removed) }}</p>
      <p v-if="detail.added.length === 0 && detail.removed.length === 0" class="pga__muted">
        {{ t('pg.audit.rosterBefore') }}: {{ monthsText(detail.before) }} → {{ t('pg.audit.rosterAfter') }}: {{ monthsText(detail.after) }}
      </p>
    </template>

    <template v-else-if="detail.kind === 'claims'">
      <ul v-if="detail.before.length > 0">
        <li v-for="c in detail.before" :key="`b-${c.mappingId}`" class="pga__old">{{ claimText(c) }}</li>
      </ul>
      <ul v-if="detail.after.length > 0">
        <li v-for="c in detail.after" :key="`a-${c.mappingId}`">{{ claimText(c) }}</li>
      </ul>
    </template>

    <template v-else-if="detail.kind === 'person'">
      <p>
        <span v-if="detail.before" class="pga__old">{{ detail.before.displayName ?? '—' }}</span>
        <span v-if="detail.before" class="pga__arr" aria-hidden="true">→</span>
        <strong>{{ detail.after?.displayName ?? '—' }}</strong>
      </p>
    </template>

    <template v-else-if="detail.kind === 'transfer'">
      <p class="pga__muted">{{ t('pg.audit.transferWindow', { from: detail.fromMonth ?? '—', to: detail.throughMonth ?? '—' }) }}</p>
      <table v-if="detail.cells.length > 0" class="pga__table">
        <thead>
          <tr>
            <th>{{ t('pg.month') }}</th>
            <th>{{ t('pg.audit.salesLabel') }}</th>
            <th>{{ t('pg.audit.profitLabel') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in detail.cells" :key="c.month">
            <th scope="row">{{ t('pg.monthN', { month: c.month }) }}</th>
            <td :title="exactTip(c.sales)">{{ wanText(c.sales) }}</td>
            <td :title="exactTip(c.profit)">{{ wanText(c.profit) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="detail.before.length > 0" class="pga__muted">{{ t('pg.audit.transferBefore', { count: detail.before.length }) }}</p>
    </template>

    <dl v-else class="pga__raw">
      <template v-for="[key, value] in detail.entries" :key="key">
        <dt>{{ key }}</dt>
        <dd>{{ value }}</dd>
      </template>
    </dl>
  </div>
</template>

<style scoped>
.pga { font-size: var(--yfn-fs-xs); min-width: 0; color: var(--yfn-text-body); }
.pga p, .pga ul { margin: 2px 0; }
.pga ul { padding-left: 16px; }
.pga__table { width: 100%; border-collapse: collapse; font-family: var(--yfn-font-mono); font-variant-numeric: tabular-nums; }
.pga__table th, .pga__table td { padding: 2px 8px 2px 0; text-align: left; font-weight: var(--yfn-fw-regular); }
.pga__table thead th { color: var(--yfn-text-muted); font-family: var(--yfn-font-sans); }
.pga__old { color: var(--yfn-text-muted); text-decoration: line-through; text-decoration-color: var(--yfn-gray-300); }
.pga__arr { margin: 0 4px; color: var(--yfn-text-muted); }
.pga__add { color: var(--yfn-success-600); }
.pga__del { color: var(--yfn-danger-600); }
.pga__muted { color: var(--yfn-text-muted); }
.pga__mono { font-family: var(--yfn-font-mono); font-variant-numeric: tabular-nums; }
.pga__qr { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.pga__raw { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 2px 10px; margin: 0; }
.pga__raw dd { margin: 0; overflow-wrap: anywhere; }
</style>
