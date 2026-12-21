<script setup lang="ts">
// Overview > Anomalies. Every applied query, revisit, Refresh and Retry reads the server's current published data.
// No TTL result reuse or old-result-first rendering: useRequest clears the prior answer while the new read is pending.
// The backend owns evaluation, completeness and every number. Errors remain errors, never an older answer or a fake zero.
// Draft editing alone sends nothing. This page never collects, polls or refreshes upstream sources.
import { computed, ref, watch } from 'vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { ANOMALY_PAGE_SIZES, ANOMALY_RULES, ANOMALY_SECTIONS, type AnomalyRegionFilter, type AnomalySection } from '../../types/anomalies'
import { formatCount } from '../../utils/format'
import { anomaliesCodec, normalizeAsin } from './anomaliesCodec'
import { fetchAnomalies } from '../../api/anomalies'
import { emptyKind, presentError, ruleLabel, splitByKind } from './anomalyFormat'
import AnomalyCampaignTable from './AnomalyCampaignTable.vue'
import AnomalyContext from './AnomalyContext.vue'
import AnomalyFilterBar from './AnomalyFilterBar.vue'
import AnomalyHelp from './AnomalyHelp.vue'
import AnomalyProfitTable from './AnomalyProfitTable.vue'
import AnomalyQuality from './AnomalyQuality.vue'
import AnomalyRuleIndex from './AnomalyRuleIndex.vue'
import AnomalyTacosTable from './AnomalyTacosTable.vue'
import AnomalyTurnoverTable from './AnomalyTurnoverTable.vue'
import './anomalies.css'

const qs = useQueryState(anomaliesCodec)
const applied = computed(() => qs.applied.value)
const request = useRequest(fetchAnomalies)
// Only Search / Enter commits the ASIN. Using another rule, region or page must neither
// submit nor discard this text. Back/forward to a different applied ASIN restores that scope.
const asinDraft = ref(applied.value.asin)
watch(() => applied.value.asin, (value) => { asinDraft.value = value })
const candidate = computed(() => ({ ...applied.value, asin: asinDraft.value }))
const asinIssues = computed(() => anomaliesCodec.validate(candidate.value))

// Shared request state clears the old result and ignores superseded replies before starting each applied read.
watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => { void request.run({ ...applied.value }) },
  { immediate: true },
)

const data = computed(() => request.data.value)
const loading = computed(() => request.phase.value === 'loading')
const shownError = computed(() => (request.error.value === null ? null : presentError(request.error.value)))
const split = computed(() => splitByKind(data.value?.rows ?? []))

const empty = computed(() => {
  const response = data.value
  if (response === null || response.rows.length > 0) return null
  if (response.total > 0) return 'pageBeyond' as const
  return emptyKind(response)
})

// An empty answer keeps the real table headers (the table never vanishes). On the advertising tab only the tables the
// rule filter can fill are kept: campaign rules never produce regional-ASIN TACOS rows and vice versa.
const ADS_CAMPAIGN_RULES: readonly string[] = ANOMALY_RULES.advertising.filter((code) => code !== 'highTacos')
const showCampaignBlock = computed(() => {
  const response = data.value
  if (response?.queryEcho.section !== 'advertising') return false
  if (split.value.campaign.length > 0) return true
  return response.rows.length === 0 && (response.queryEcho.rule === 'all' || ADS_CAMPAIGN_RULES.includes(response.queryEcho.rule))
})
const showAsinBlock = computed(() => {
  const response = data.value
  if (response?.queryEcho.section !== 'advertising') return false
  if (split.value.asin.length > 0) return true
  return response.rows.length === 0 && (response.queryEcho.rule === 'all' || response.queryEcho.rule === 'highTacos')
})

function countText(value: number): string {
  return formatCount(value) ?? String(value)
}

const telemetryCards = computed(() => {
  const d = data.value
  if (d === null) return []
  const partial = d.completeness !== 'complete' || d.quality.unassessableCount > 0 || d.quality.reasons.length > 0
  return [
    { key: 'total', label: t('anomalies.ws.register'), value: countText(d.total), glyph: d.total > 0 ? '⚠' : '', warn: d.total > 0, accent: '--yfn-danger-600', meta: t('anomalies.pager.total', { count: countText(d.total) }) },
    { key: 'rule', label: t('anomalies.filter.rule'), value: applied.value.rule === 'all' ? t('anomalies.rule.all') : ruleLabel(applied.value.rule), glyph: '', warn: false, accent: '--yfn-brand-600', meta: t(`anomalies.ws.${applied.value.section}Grain`) },
    { key: 'assessed', label: t('anomalies.ws.scope'), value: countText(d.quality.assessedCount), glyph: '', warn: false, accent: '--yfn-chart-1', meta: t('anomalies.quality.counts', { assessed: countText(d.quality.assessedCount), unassessable: countText(d.quality.unassessableCount) }) },
    { key: 'unassessable', label: t('anomalies.ws.rowCoverage'), value: countText(d.quality.unassessableCount), glyph: partial ? '⚠' : '▲', warn: partial, accent: partial ? '--yfn-warning-600' : '--yfn-success-600', meta: d.completeness === 'unavailable' ? t('anomalies.quality.unavailableTitle') : partial ? t('anomalies.quality.partialTitle') : t('anomalies.quality.ok') },
  ]
})

function setSection(section: AnomalySection): void {
  if (section !== applied.value.section) qs.patchApplied({ section, rule: 'all', page: 1 })
}

function setRegion(region: AnomalyRegionFilter): void {
  qs.patchApplied({ region, page: 1 })
}

function setRule(rule: string): void {
  if (rule === applied.value.rule) return // the rule already applied: no URL push, no request
  qs.patchApplied({ rule, page: 1 })
}

function applyAsin(): void {
  qs.draft.value = candidate.value
  if (qs.apply()) asinDraft.value = normalizeAsin(asinDraft.value)
}

function setPage(page: number): void {
  qs.patchApplied({ page })
}

function setPageSize(pageSize: number): void {
  qs.patchApplied({ pageSize, page: 1 })
}

/** Manual, read-only re-read: prior business results remain hidden until this request succeeds. */
function refresh(): void {
  qs.revision.value++
}

/** Retry always asks the server; failures never fall back to a stored answer. */
function retry(): void {
  void request.retry()
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="data" class="an-frame" :title="t('anomalies.title')">
      <template #tabs>
        <div class="an-modes" role="group" :aria-label="t('anomalies.tabs.label')">
          <button v-for="section in ANOMALY_SECTIONS" :key="section" type="button" class="an-mode"
            :data-section="section" :aria-pressed="applied.section === section" :title="t(`anomalies.ws.${section}`)" @click="setSection(section)">
            {{ t(`anomalies.tab.${section}`) }}
          </button>
        </div>
      </template>
      <template #query>
        <AnomalyFilterBar v-model:asin="asinDraft" :region="applied.region" :dirty="asinDraft !== applied.asin"
          :issues="asinIssues" :loading="loading" @region="setRegion" @apply="applyAsin"
          @discard="asinDraft = applied.asin" @refresh="refresh" />
      </template>

      <div class="an">
        <aside class="an-rail" :aria-label="t('anomalies.filter.rule')">
          <AnomalyRuleIndex :applied="applied" :response="data" @rule="setRule" />
        </aside>
        <section v-table-viewport="showCampaignBlock && showAsinBlock ? false : '.an-scroll'" class="an-sheet" aria-labelledby="an-register-title">
          <header class="an-register-head">
            <div class="an-register-head__line">
              <h2 id="an-register-title">{{ t('anomalies.ws.register') }}</h2>
              <span class="an-register-rule">{{ applied.rule === 'all' ? t('anomalies.rule.all') : ruleLabel(applied.rule) }}</span>
              <span v-if="data" class="an-register-total yfn-num">{{ t('anomalies.pager.total', { count: countText(data.total) }) }}</span>
            </div>
            <span class="an-register-grain">{{ t(`anomalies.ws.${applied.section}Grain`) }}</span>
          </header>
          <AnomalyContext :response="data" :loading="loading" />
          <DataState :phase="request.phase.value" :error="shownError" :has-data="data !== null" :is-empty="false" :meta="null" @retry="retry">
            <template v-if="data !== null">
              <section class="an-kpis" :aria-label="t('anomalies.ws.register')">
                <article v-for="card in telemetryCards" :key="card.key" class="an-kpi" :style="{ '--an-kpi-accent': `var(${card.accent})` }">
                  <h3 class="an-kpi__label">{{ card.label }}</h3>
                  <p class="an-kpi__value" :class="{ 'an-kpi__value--warn': card.warn, 'an-kpi__value--text': card.key === 'rule' }">
                    <span v-if="card.glyph" aria-hidden="true" class="an-kpi__glyph">{{ card.glyph }}</span>
                    <span class="an-kpi__num">{{ card.value }}</span>
                  </p>
                  <p class="an-kpi__meta">{{ card.meta }}</p>
                </article>
              </section>
              <div class="an-notices"><AnomalyQuality :response="data" /></div>

              <StateNotice
                v-if="empty === 'pageBeyond'"
                kind="empty"
                variant="banner"
                :title="t('anomalies.empty.pageBeyond.title')"
                :detail="t('anomalies.empty.pageBeyond.detail', { total: countText(data.total) })"
              />
              <StateNotice
                v-else-if="empty === 'none'"
                kind="empty"
                :title="t('anomalies.empty.none.title')"
                :detail="t('anomalies.empty.none.detail', { assessed: countText(data.quality.assessedCount) })"
              />
              <StateNotice v-else-if="empty === 'noItems'" kind="empty" :title="t('anomalies.empty.noItems.title')" :detail="t('anomalies.empty.noItems.detail')" />
              <StateNotice
                v-else-if="empty === 'incomplete'"
                kind="partial"
                :title="t('anomalies.empty.incomplete.title')"
                :detail="t('anomalies.empty.incomplete.detail', { assessed: countText(data.quality.assessedCount), unassessable: countText(data.quality.unassessableCount) })"
              />
              <StateNotice
                v-else-if="empty === 'unassessable'"
                kind="unavailable"
                :title="t('anomalies.empty.unassessable.title')"
                :detail="t('anomalies.empty.unassessable.detail', { unassessable: countText(data.quality.unassessableCount) })"
              />
              <StateNotice v-else-if="empty === 'unavailable'" kind="unavailable" :title="t('anomalies.empty.unavailable.title')" :detail="t('anomalies.empty.unavailable.detail')" />

              <AnomalyTurnoverTable v-if="data.queryEcho.section === 'turnover'" :rows="data.rows" :end-date="data.endDate" />
              <AnomalyProfitTable v-else-if="data.queryEcho.section === 'profit'" :rows="data.rows" :windows="data.windows" />
              <template v-else>
                <section v-if="showCampaignBlock" class="an-block">
                  <h3 class="an-block__title">{{ t('anomalies.table.campaigns', { count: countText(split.campaign.length) }) }} · {{ t('anomalies.currency.original') }}</h3>
                  <AnomalyCampaignTable :rows="split.campaign" :windows="data.windows" />
                </section>
                <section v-if="showAsinBlock" class="an-block">
                  <h3 class="an-block__title">{{ t('anomalies.table.asins', { count: countText(split.asin.length) }) }} · {{ t('anomalies.currency.regional') }}</h3>
                  <AnomalyTacosTable :rows="split.asin" :windows="data.windows" />
                </section>
              </template>

              <div v-if="data.total > 0" class="an-foot">
                <TablePager
                  :page="applied.page"
                  :page-size="applied.pageSize"
                  :count="data.total"
                  :rows-on-page="data.rows.length"
                  :page-sizes="ANOMALY_PAGE_SIZES"
                  :count-text="t('anomalies.pager.total', { count: countText(data.total) })"
                  :disabled="loading"
                  @update:page="setPage"
                  @update:page-size="setPageSize"
                />
              </div>
            </template>
          </DataState>
          <div v-if="shownError?.kind === 'unavailable'" class="an-foot">
            <el-button @click="retry">{{ t('state.retry') }}</el-button>
          </div>
          <AnomalyHelp :key="applied.section" :section="applied.section" />
        </section>
      </div>
    </PageFrame>
  </el-config-provider>
</template>
