<script setup lang="ts">
// Global search terms / Global target terms of ONE campaign and its ASIN-related campaigns (same market).
// Global includes the current campaign and paused / archived related sources: current and global figures are two
// populations that must not be added together. Same-word aggregation merges only identical word multisets.
import { computed, ref, watch } from 'vue'
import { fetchGlobal } from '../../../api/adsWorkflow'
import DataState from '../../../components/state/DataState.vue'
import ConversionNote from '../../../components/value/ConversionNote.vue'
import CopyButton from '../../../components/value/CopyButton.vue'
import InfoTip from '../../../components/value/InfoTip.vue'
import { useRequest } from '../../../composables/useRequest'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import {
  REPORT_METRICS,
  subjectKey,
  type CampaignAddress,
  type GlobalMode,
  type GlobalRequest,
  type GlobalSubject,
  type GlobalTerm,
} from '../../../types/adsWorkflow'
import { isResultStale } from '../../../utils/stale'
import { LEDGER_PAGE_SIZES } from '../campaignCodec'
import { hasText } from '../adsFormat'
import CodeTag from '../components/CodeTag.vue'
import DeliveryPill from '../components/DeliveryPill.vue'
import MatchChip from '../components/MatchChip.vue'
import MetricCell from '../components/MetricCell.vue'
import TriCheck from '../components/TriCheck.vue'
import { triState } from '../selection'
import GlobalDetailTable from './GlobalDetailTable.vue'
import KeywordPicker from './KeywordPicker.vue'
import MatchPresenceTable from './MatchPresenceTable.vue'
import { useTermTranslations } from '../../../composables/useTermTranslations'
import TranslationTools from '../components/TranslationTools.vue'
import { useJevJudgements } from '../../../composables/useJevJudgements'
import JevJudgementBar from './JevJudgementBar.vue'
import JevJudgementCell from './JevJudgementCell.vue'
import CumulativeControls from './CumulativeControls.vue'
import CumulativeMetric from './CumulativeMetric.vue'
import { CUMULATIVE_METRICS, cumulativeRange, useCumulativeComparison, type CumulativePeriod, type ExtraPeriod } from './cumulativeComparison'

const props = defineProps<{
  address: CampaignAddress
  tab: 'globalTerms' | 'globalTargets'
  subject: GlobalSubject | null
  asin: string | null
  aggregate: boolean
  text: string
  page: number
  pageSize: number
  /** Detail-page revision (applied query re-run or finished reporting refresh): the active report is read again. */
  revision: number
}>()
const emit = defineEmits<{
  select: [subject: GlobalSubject]
  allKeywords: []
  'update:asin': [value: string | null]
  'update:aggregate': [value: boolean]
  'update:text': [value: string]
  'update:page': [value: number]
  'update:pageSize': [value: number]
}>()

const mode = computed<GlobalMode>(() => (props.tab === 'globalTerms' ? 'campaignTerms' : props.subject ? 'keyword' : 'campaignKeywords'))
const current = computed<GlobalRequest>(() => ({
  address: props.address,
  mode: mode.value,
  adGroupId: props.subject?.adGroupId ?? null,
  targetId: props.subject?.targetId ?? null,
  asin: props.asin,
  aggregate: props.aggregate,
  text: props.text,
  page: props.page,
  pageSize: props.pageSize,
}))
const request = useRequest(fetchGlobal)
watch(
  () => `${JSON.stringify(current.value)}#${props.revision}`,
  () => void request.run(current.value),
  { immediate: true },
)
const stale = computed(() => isResultStale(request.phase.value, request.dataParams.value, current.value))
const item = computed(() => request.data.value?.item ?? null)
const related = computed(() => item.value?.relatedScope ?? null)
const resolved = computed(() => related.value?.state === 'resolved')
const choices = computed(() => related.value?.choices ?? [])
const today = computed(() => item.value?.businessToday ?? null)
const total = computed(() => (mode.value === 'campaignKeywords' ? (item.value?.totalKeywords ?? 0) : (item.value?.totalTerms ?? 0)))
const draftText = ref(props.text)
watch(() => props.text, (value) => (draftText.value = value))

// ---- term selection / copy (cleared when the scope of the table changes) ----
const picked = ref<Set<string>>(new Set())
watch(
  () => [mode.value, props.subject ? subjectKey(props.subject) : null, props.address.startDate, props.address.endDate, props.address.campaignId, props.asin, props.aggregate],
  () => {
    picked.value = new Set()
    openTerms.value = []
  },
)
const openTerms = ref<string[]>([])
function select(spellings: string[], on: boolean): void {
  const next = new Set(picked.value)
  for (const spelling of spellings) {
    if (on) next.add(spelling)
    else next.delete(spelling)
  }
  picked.value = next
}
const pageSpellings = computed(() => [...new Set((item.value?.searchTerms ?? []).flatMap((term) => term.spellings))])
const pageState = computed(() => triState(pageSpellings.value, picked.value))
const copyText = computed(() => [...picked.value].join('\n'))
function toggleOpen(key: string): void {
  openTerms.value = openTerms.value.includes(key) ? openTerms.value.filter((k) => k !== key) : [...openTerms.value, key]
}

const label = (field: (typeof REPORT_METRICS)[number]): string => t(metricDef(CAMPAIGN_METRICS, field).labelKey)
const kindLabel = (kind: string): string => t(`ads.match.short.${kind}` as MessageKey)
function termState(term: GlobalTerm) {
  return triState(term.spellings, picked.value)
}
const lastPage = computed(() => Math.max(1, Math.ceil(total.value / props.pageSize)))
const title = computed(() => (props.tab === 'globalTerms' ? t('ads.global.termsTitle') : t('ads.global.targetsTitle')))
const termHeading = computed(() => (mode.value === 'campaignTerms' ? t('ads.global.termsOfCampaign') : t('ads.global.termsOfKeyword')))
const currentText = computed(() => props.subject?.text ?? item.value?.current?.text ?? null)
// Cache-only Chinese for every natural-language text shown here: keyword header/current, campaign keyword entries
// and search terms. Opening the page only reads the cache; a paid call happens solely via the explicit translate button.
const translation = useTermTranslations(() => {
  if (stale.value || !resolved.value) return []
  const data = item.value
  if (!data) return []
  return [
    props.subject?.text ?? null,
    data.current?.text ?? null,
    ...data.keywords.map(entry => entry.current.text),
    ...data.searchTerms.map(term => term.query),
  ]
})

// JEV on the global search-term population only (never on the target/keyword tabs). Page spellings are deduplicated and
// the composable resets on any scope/page change.
const jevTerms = computed(() =>
  mode.value !== 'campaignTerms'
    ? []
    : [...new Set((item.value?.searchTerms ?? []).flatMap((term) => term.spellings)
        .map((term) => (term ?? '').trim()).filter((term) => term.length > 0))])
const jev = useJevJudgements(() => ({
  scope: {
    address: props.address,
    adGroupId: null,
    targetFamily: null,
    targetId: null,
    asin: props.asin,
    disabled: stale.value || mode.value !== 'campaignTerms',
    signature: `${mode.value}|${props.aggregate}|${props.page}|${props.pageSize}|${props.text}|${props.revision}|${(item.value?.searchTerms ?? []).map((term) => term.termKey).join(',')}`,
  },
  terms: jevTerms.value,
}))
const cumulative = useCumulativeComparison(() => {
  const scope = related.value
  const conversion = request.data.value?.conversion
  if (mode.value !== 'campaignTerms' || stale.value || request.phase.value !== 'success' || !scope || scope.state !== 'resolved' || !scope.selectedAsin || !conversion) return null
  return { kind: 'globalTerms', address: props.address, appliedCurrency: conversion.applied, adGroupId: null,
    asin: scope.selectedAsin, aggregate: props.aggregate, rowKeys: (item.value?.searchTerms ?? []).map(term => term.termKey),
    relatedCampaignIds: scope.includedCampaigns.map(campaign => campaign.campaignId), revision: props.revision }
})
watch(mode, () => cumulative.toggle(false))
const cumulativeOn = computed(() => mode.value === 'campaignTerms' && cumulative.enabled.value)
const periodName = (period: CumulativePeriod) => t(`ads.cumulative.${period}` as MessageKey)
const periodDates = (period: CumulativePeriod) => {
  const range = cumulativeRange(props.address.startDate, props.address.endDate, period)
  return `${range.start} ~ ${range.end}`
}
const termColumns = computed(() => cumulativeOn.value ? 1 + cumulative.shown.value.length * CUMULATIVE_METRICS.length * 2 : (mode.value === 'campaignTerms' ? 5 : 3) + REPORT_METRICS.length * 2)
</script>

<template>
  <div class="gp" :class="{ 'gp--picker': tab === 'globalTargets' }">
    <KeywordPicker v-if="tab === 'globalTargets'" :address="address" :revision="revision" :subject="subject" :all-active="mode === 'campaignKeywords'" @select="emit('select', $event)" @all="emit('allKeywords')" />
    <div class="gp__main">
      <header class="gp__head">
        <span class="ads-sub">{{ title }}</span>
        <h2 class="gp__title">
          <template v-if="mode === 'keyword'">{{ subject?.text ?? item?.current?.text ?? '—' }}</template>
          <template v-else-if="mode === 'campaignKeywords'">{{ t('ads.global.allKeywordsTitle') }}</template>
          <template v-else>{{ item?.campaign.name ?? '—' }}</template>
        </h2>
        <div v-if="translation.text(currentText)" class="ads-sub ads-wrap gp__translation" :aria-label="t('translate.chinese')">{{ translation.text(currentText) }}</div>
        <template v-if="mode === 'keyword' && subject">
          <CopyButton v-if="hasText(subject.text)" :text="subject.text" :label="t('ads.global.copyKeyword')" />
          <DeliveryPill v-if="item?.current" :delivery="item.current.delivery" quiet-unknown />
          <MatchChip :kind="subject.matchKind" :label="subject.matchLabel" :raw="subject.matchType" />
          <code class="ads-sub">ID {{ subject.targetId }}</code>
        </template>
        <dl v-if="item" class="gp__band">
          <div v-if="mode === 'keyword'"><dt>{{ t('ads.col.adGroup') }}</dt><dd>{{ subject?.adGroupName ?? item.current?.adGroupName ?? '—' }}</dd></div>
          <div><dt>{{ t('ads.global.currentCampaignLabel') }}</dt><dd>{{ item.campaign.name ?? '—' }} <CodeTag kind="state" :value="item.campaign.stateCode" /></dd></div>
          <div v-if="item.campaign.metadataDate">
            <dt>{{ t('ads.global.stateSnapshot') }}</dt>
            <dd class="yfn-num">{{ item.campaign.metadataDate }} <el-tooltip :content="t('ads.global.stateSnapshotHint')" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip></dd>
          </div>
          <div><dt>{{ t('ads.global.reportingDates') }}</dt><dd class="yfn-num">{{ address.startDate }} ~ {{ address.endDate }}</dd></div>
          <div>
            <dt>ASIN</dt>
            <dd>
              <span v-if="choices.length === 0" class="ads-chip ads-chip--warn">{{ t('ads.asin.notFound') }}</span>
              <code v-else-if="choices.length === 1">{{ choices[0] }}</code>
              <el-select v-else :model-value="related?.selectedAsin ?? ''" size="small" class="gp__asin" :aria-label="t('ads.asin.choose')" :placeholder="t('ads.asin.chooseOne')" @update:model-value="(v: string) => emit('update:asin', v || null)">
                <el-option v-for="option in choices" :key="option" :label="option" :value="option" />
              </el-select>
            </dd>
          </div>
          <div v-if="resolved && related">
            <dt>{{ t('ads.global.relatedCount') }}</dt>
            <dd class="yfn-num">{{ related.includedCampaigns.length }}</dd>
          </div>
        </dl>
        <div v-if="tab === 'globalTargets'" class="gp__tools"><TranslationTools :translation="translation" :disabled="stale || !resolved" /></div>
      </header>

      <p v-if="request.phase.value === 'error' && asin" class="ads-notice" role="note">
        {{ t('ads.asin.errorWithChoice', { asin }) }}
        <el-button size="small" @click="emit('update:asin', null)">{{ t('ads.asin.clear') }}</el-button>
      </p>
      <ConversionNote v-if="request.data.value" :conversion="request.data.value.conversion" :requested="address.displayCurrency" />
      <DataState
        :phase="request.phase.value"
        :error="request.error.value"
        :has-data="request.data.value !== null"
        :is-empty="false"
        :meta="request.data.value"
        :stale="stale"
        :skeleton-rows="5"
        @retry="request.retry"
      >
        <template v-if="item">
          <p v-if="asin && !resolved" class="ads-notice">
            <el-button size="small" @click="emit('update:asin', null)">{{ t('ads.asin.clear') }}</el-button>
          </p>
          <p v-if="item.includesMultiAsin" class="ads-notice" role="note">{{ t('ads.global.multiAsinNote') }}</p>
          <details v-if="resolved && related && related.includedCampaigns.length > 0" class="gp__related">
            <summary>
              {{ t('ads.global.relatedList') }} <span class="ads-chip">{{ related.includedCampaigns.length }}</span>
              <span v-if="related.mixedAsinCoverage" class="ads-sub">
                {{ t('ads.global.mixedCoverage', { with: related.mixedAsinCoverage.withOtherAsinsCount ?? '?', total: related.mixedAsinCoverage.includedCampaignCount, unknown: related.mixedAsinCoverage.unknownCount }) }}
              </span>
            </summary>
            <ul class="gp__relatedlist">
              <li v-for="campaign in related.includedCampaigns" :key="campaign.campaignId">
                <span class="ads-wrap">{{ campaign.name }}</span> <code class="ads-sub">ID {{ campaign.campaignId }}</code>
                <CodeTag kind="state" :value="campaign.status.stateCode" />
                <span class="ads-chip" :class="campaign.alsoAdvertisesOtherAsins ? 'ads-chip--warn' : ''">
                  {{ campaign.alsoAdvertisesOtherAsins === null ? t('ads.global.otherAsinsUnknown') : campaign.alsoAdvertisesOtherAsins ? t('ads.global.otherAsinsYes') : t('ads.global.otherAsinsNo') }}
                </span>
              </li>
            </ul>
          </details>
          <ul v-if="request.data.value?.warnings.length" class="gp__notes">
            <li v-for="(note, index) in request.data.value.warnings" :key="index" class="ads-sub">{{ note }}</li>
          </ul>

          <section v-if="mode === 'keyword'" class="gp__sec">
            <h3 class="yfn-section-title">{{ t('ads.global.presenceTitle') }}
              <el-tooltip :content="t('ads.global.presenceHint')" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip>
            </h3>
            <MatchPresenceTable :matches="resolved ? item.matches : []" :current="item.current" :today="today" />
          </section>

          <div v-if="!resolved" class="ads-empty" role="status">
            <strong v-if="related?.state === 'selectionRequired'">{{ t('ads.asin.selectFirst') }}</strong>
            <strong v-else>{{ t('ads.asin.unavailable') }}</strong>
            <p>{{ related?.unavailableReason ?? (related?.state === 'selectionRequired' ? t('ads.asin.selectDetail') : t('ads.asin.unavailableDetail')) }}</p>
          </div>

          <section v-else-if="mode === 'campaignKeywords'" class="gp__sec">
            <h3 class="yfn-section-title">{{ t('ads.global.keywordsList') }} <span class="ads-chip">{{ total }}</span></h3>
            <form class="gp__filter" @submit.prevent="emit('update:text', draftText.trim())">
              <el-input v-model="draftText" size="small" clearable maxlength="200" :placeholder="t('ads.global.pickerFilter')" :aria-label="t('ads.global.pickerFilter')" />
              <el-button size="small" native-type="submit">{{ t('ads.global.filter') }}</el-button>
            </form>
            <p v-if="item.keywords.length === 0" class="ads-empty">{{ t('ads.global.noKeywords') }}</p>
            <div v-for="entry in item.keywords" :key="entry.current.rowId" class="gp__kw">
              <h4 class="gp__kwhead">
                <button type="button" class="ads-link-btn" :disabled="!entry.current.adGroupId || !entry.current.targetId" @click="entry.current.adGroupId && entry.current.targetId && emit('select', { adGroupId: entry.current.adGroupId, targetId: entry.current.targetId, text: entry.current.text, adGroupName: entry.current.adGroupName, matchKind: entry.current.matchKind, matchLabel: entry.current.matchLabel, matchType: entry.current.matchType })">
                  {{ entry.current.text ?? '—' }}
                </button>
                <span class="ads-sub">{{ entry.current.adGroupName ?? '—' }}</span>
                <MatchChip :kind="entry.current.matchKind" :label="entry.current.matchLabel" :raw="entry.current.matchType" />
              </h4>
              <div v-if="translation.text(entry.current.text)" class="ads-sub ads-wrap" :aria-label="t('translate.chinese')">{{ translation.text(entry.current.text) }}</div>
              <MatchPresenceTable :matches="entry.matches" :current="null" :today="today" />
            </div>
          </section>

          <section v-else class="gp__sec">
            <h3 class="yfn-section-title">{{ termHeading }} <span class="ads-chip">{{ item.totalTerms }}</span>
              <el-tooltip :content="t('ads.global.termsHint')" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip>
            </h3>
            <div class="ads-tray" role="group" :aria-label="t('ads.global.copyGroup')">
              <label class="gp__sw">
                <el-switch :model-value="aggregate" size="small" :aria-label="t('ads.terms.merge')" @update:model-value="emit('update:aggregate', Boolean($event))" />
                <span>{{ t('ads.terms.merge') }}</span>
              </label>
              <span class="ads-chip" :class="{ 'ads-chip--on': picked.size > 0 }">{{ t('ads.terms.selected') }} <strong class="yfn-num">{{ picked.size }}</strong></span>
              <CopyButton v-if="picked.size > 0" :text="copyText" :label="t('ads.terms.selected')" />
              <el-button size="small" :disabled="picked.size === 0" @click="picked = new Set()">{{ t('ads.select.clear') }}</el-button>
              <el-tooltip :content="t('ads.global.copyHint')" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip>
              <TranslationTools v-if="tab === 'globalTerms'" :translation="translation" :disabled="stale" />
              <JevJudgementBar v-if="mode === 'campaignTerms'" :jev="jev" :terms="jevTerms"
                :disabled="stale || !resolved" :disabled-reason="t('jev.error.stale')" />
            </div>
            <CumulativeControls v-if="mode === 'campaignTerms'" :enabled="cumulative.enabled.value" :plus14="cumulative.plus14.value" :plus21="cumulative.plus21.value"
              :loading="cumulative.request.phase.value === 'loading'" :error="cumulative.enabled.value && request.phase.value === 'success' && !request.data.value?.conversion ? t('ads.cumulative.noCurrency') : cumulative.request.phase.value === 'error' ? cumulative.request.error.value?.reason ?? cumulative.request.error.value?.message ?? '' : null"
              @update:enabled="cumulative.toggle" @update:plus14="cumulative.plus14.value = $event" @update:plus21="cumulative.plus21.value = $event" @retry="cumulative.request.retry" />
            <div class="ads-scroll" tabindex="0" :aria-label="termHeading">
              <table class="ads-table" :class="{ 'ads-three-head': cumulativeOn, 'ads-table--comparison': cumulativeOn }">
                <thead>
                  <tr>
                    <th v-if="!cumulativeOn" scope="col" rowspan="2"><TriCheck :state="pageState" :disabled="pageSpellings.length === 0" :label="t('ads.select.pageOn')" @change="select(pageSpellings, $event)" /></th>
                    <th scope="col" :rowspan="cumulativeOn ? 3 : 2"><TriCheck v-if="cumulativeOn" :state="pageState" :disabled="pageSpellings.length === 0" :label="t('ads.select.pageOn')" @change="select(pageSpellings, $event)" /> {{ t('ads.col.searchTerm') }}</th>
                    <th v-if="mode === 'campaignTerms' && !cumulativeOn" scope="col" rowspan="2">{{ t('jev.column.semantic') }}</th>
                    <th v-if="mode === 'campaignTerms' && !cumulativeOn" scope="col" rowspan="2">{{ t('jev.column.data') }}</th>
                    <th v-if="!cumulativeOn" scope="col" rowspan="2">{{ t('ads.global.sameTextTargets') }}</th>
                    <th scope="colgroup" :colspan="cumulativeOn ? cumulative.shown.value.length * CUMULATIVE_METRICS.length : REPORT_METRICS.length" class="ads-grp-head ads-grp--cur ads-grp-start">{{ cumulativeOn ? t('ads.global.currentCampaignLabel') : mode === 'campaignTerms' ? t('ads.global.currentCampaignGroup') : t('ads.global.currentSourceGroup') }}</th>
                    <th scope="colgroup" :colspan="cumulativeOn ? cumulative.shown.value.length * CUMULATIVE_METRICS.length : REPORT_METRICS.length" class="ads-grp-head ads-grp--glb ads-grp-start">{{ t('ads.global.globalGroup') }}<InfoTip :text="t('ads.global.globalGroupHint')" /><span v-if="item.includesMultiAsin" class="ads-chip ads-chip--warn">{{ t('ads.global.multiAsin') }}</span></th>
                  </tr>
                  <tr v-if="cumulativeOn">
                    <template v-for="population in ['current', 'global'] as const" :key="population">
                      <th v-for="period in cumulative.shown.value" :key="`${population}-${period}`" scope="colgroup" :colspan="CUMULATIVE_METRICS.length" class="ads-period-head ads-period-start" :class="population === 'current' ? 'ads-grp--cur' : 'ads-grp--glb'" :title="periodDates(period)">{{ periodName(period) }} <small>{{ periodDates(period) }}</small></th>
                    </template>
                  </tr>
                  <tr>
                    <template v-if="cumulativeOn">
                      <template v-for="population in ['current', 'global'] as const" :key="population">
                        <template v-for="period in cumulative.shown.value" :key="`${population}-${period}`">
                          <th v-for="(field, index) in CUMULATIVE_METRICS" :key="`${population}-${period}-${field}`" scope="col" class="ads-num" :class="[population === 'current' ? 'ads-grp--cur' : 'ads-grp--glb', { 'ads-period-start': index === 0 }]" :title="field === 'adOrders' ? t('metric.adOrders') : undefined">{{ field === 'adOrders' ? t('metric.orders') : label(field) }}</th>
                        </template>
                      </template>
                    </template>
                    <template v-else>
                      <th v-for="(field, index) in REPORT_METRICS" :key="`c${field}`" scope="col" class="ads-num ads-grp--cur" :class="{ 'ads-grp-start': index === 0 }">{{ label(field) }}</th>
                      <th v-for="(field, index) in REPORT_METRICS" :key="`g${field}`" scope="col" class="ads-num ads-grp--glb" :class="{ 'ads-grp-start': index === 0 }">{{ label(field) }}</th>
                    </template>
                  </tr>
                </thead>
                <tbody v-if="item.searchTerms.length === 0"><tr><td :colspan="termColumns" class="ads-empty">{{ t('ads.global.noTerms') }}</td></tr></tbody>
                <tbody v-for="term in item.searchTerms" :key="term.termKey">
                  <tr :class="{ 'is-picked': termState(term) !== 'none' }">
                    <td v-if="!cumulativeOn"><TriCheck :state="termState(term)" :label="`${t('ads.global.selectTerm')} ${term.query}`" @change="select(term.spellings, $event)" /></td>
                    <td>
                      <div class="ads-copyline">
                        <TriCheck v-if="cumulativeOn" :state="termState(term)" :label="`${t('ads.global.selectTerm')} ${term.query}`" @change="select(term.spellings, $event)" />
                        <button type="button" class="ads-link-btn" :disabled="term.details.length === 0" :aria-expanded="openTerms.includes(term.termKey)" @click="toggleOpen(term.termKey)">
                          <span aria-hidden="true">{{ openTerms.includes(term.termKey) ? '▾' : '▸' }}</span>
                        </button>
                        <span class="ads-copyline__text">
                          <span class="ads-wrap" :title="term.spellings.join('\n')">{{ term.query }}</span>
                          <span v-if="term.spellings.length > 1" class="ads-chip ads-chip--info">{{ t('ads.terms.spellings', { count: term.spellings.length }) }}</span>
                          <span v-if="term.includesMultiAsin" class="ads-chip ads-chip--warn">{{ t('ads.global.multiAsin') }}</span>
                        </span>
                        <CopyButton :text="term.spellings.join('\n')" :label="term.query" icon />
                      </div>
                      <div v-if="translation.text(term.query)" class="ads-sub ads-wrap" :aria-label="t('translate.chinese')">{{ translation.text(term.query) }}</div>
                    </td>
                    <template v-if="mode === 'campaignTerms' && !cumulativeOn">
                      <td class="jev-cell">
                        <JevJudgementCell kind="semantic" :terms="term.spellings" :results="jev.state.results"
                          :attribution="jev.state.last?.attribution ?? null" />
                      </td>
                      <td class="jev-cell">
                        <JevJudgementCell kind="data" :terms="term.spellings" :results="jev.state.results"
                          :attribution="jev.state.last?.attribution ?? null" />
                      </td>
                    </template>
                    <td v-if="!cumulativeOn">
                      <span class="gp__presence">
                        <MatchChip v-for="p in term.targeting" :key="p.matchKind" :kind="p.matchKind" :label="`${kindLabel(p.matchKind)}${p.recordCount > 0 ? p.enabledCount || '—' : '—'}`" :none="p.recordCount === 0" :neutral="p.recordCount === 0 || !p.enabledCount" :raw="null" />
                      </span>
                    </td>
                    <template v-if="cumulativeOn">
                      <template v-for="population in ['current', 'global'] as const" :key="population">
                        <template v-for="period in cumulative.shown.value" :key="`${population}-${period}`">
                          <td v-for="(field, index) in CUMULATIVE_METRICS" :key="`${population}-${period}-${field}`" class="ads-num" :class="{ 'ads-period-start': index === 0 }">
                            <MetricCell v-if="period === 'selected'" :field="field" :metric="term[population][field]" />
                            <CumulativeMetric v-else :cell="cumulative.cell(term.termKey, period as ExtraPeriod, population)" :field="field" />
                          </td>
                        </template>
                      </template>
                    </template>
                    <template v-else>
                      <td v-for="(field, index) in REPORT_METRICS" :key="`c${field}`" class="ads-num" :class="{ 'ads-grp-start': index === 0 }"><MetricCell :field="field" :metric="term.current[field]" /></td>
                      <td v-for="(field, index) in REPORT_METRICS" :key="`g${field}`" class="ads-num" :class="{ 'ads-grp-start': index === 0 }"><MetricCell :field="field" :metric="term.global[field]" /></td>
                    </template>
                  </tr>
                  <tr v-if="openTerms.includes(term.termKey)">
                    <td :colspan="termColumns"><GlobalDetailTable :details="term.details" mode="term" :today="today" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <footer v-if="resolved" class="ads-sheet__foot">
            <span class="ads-sub">{{ mode === 'campaignKeywords' ? t('ads.global.keywordsTotal', { count: total }) : t('ads.global.termsTotal', { count: total }) }}</span>
            <span class="gp__pager">
              <el-select :model-value="pageSize" size="small" class="gp__size" :aria-label="t('pager.pageSize')" @update:model-value="(v: number) => emit('update:pageSize', v)">
                <el-option v-for="size in LEDGER_PAGE_SIZES" :key="size" :label="t('pager.perPage', { size })" :value="size" />
              </el-select>
              <el-button size="small" :disabled="page <= 1" @click="emit('update:page', page - 1)">{{ t('pager.prev') }}</el-button>
              <span class="yfn-num">{{ t('pager.page', { page }) }} / {{ lastPage }}</span>
              <el-button size="small" :disabled="!item.hasMore" @click="emit('update:page', page + 1)">{{ t('pager.next') }}</el-button>
            </span>
          </footer>
        </template>
      </DataState>
    </div>
  </div>
</template>

<style scoped>
.gp {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--yfn-space-2);
  padding: var(--yfn-space-2) var(--yfn-space-3);
}

/* The keyword picker sits ABOVE the data (full width), not in a left rail. */
.gp--picker {
  grid-template-columns: minmax(0, 1fr);
}

.gp__main {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  min-width: 0;
}

.gp__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-3);
  padding: 6px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  box-shadow: inset 3px 0 0 var(--yfn-brand-600);
}

.gp__head > .ads-sub:first-child {
  display: inline;
  font-weight: var(--yfn-fw-semibold);
}

.gp__title {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

/* Facts are inline label/value pairs separated by rules (was stacked label over value). */
.gp__band {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  row-gap: 2px;
  flex-basis: 100%;
  margin: 0;
}

.gp__band > div {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  padding: 0 var(--yfn-space-3);
}

.gp__band > div:first-child {
  padding-left: 0;
}

.gp__band > div + div {
  border-left: 1px solid var(--yfn-border);
}

.gp__band dt {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-muted);
  white-space: nowrap;
}

.gp__band dd {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin: 0;
}

.gp__asin {
  width: 150px;
}

.gp__sec {
  display: flex;
  flex-direction: column;
  gap: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  overflow: hidden;
}

/* Section head (title + count) and its command strip read as one sub-panel header above the grid. */
.gp__sec > .yfn-section-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  min-height: 32px;
  padding: 3px 10px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.gp__sec > .ads-tray,
.gp__sec > .gp__filter {
  min-height: 32px;
  padding: 3px 10px;
  border-bottom: 1px solid var(--yfn-border);
}

.gp__sec > .ads-empty,
.gp__sec > .gp__kw {
  padding-left: 10px;
  padding-right: 10px;
}

.gp__sec .ads-scroll {
  border-top: 0;
}

.gp__sw {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-1);
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
}

.gp__filter,
.gp__pager {
  display: flex;
  align-items: center;
  gap: var(--yfn-space-2);
}

.gp__size {
  width: 110px;
}

.gp__kwhead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-2);
  margin: var(--yfn-space-2) 0;
}

.gp__presence {
  display: inline-flex;
  gap: 4px;
}

.gp__notes,
.gp__relatedlist {
  margin: 0;
  padding-left: var(--yfn-space-4);
}

.gp__translation {
  flex-basis: 100%;
}

.gp__tools {
  flex-basis: 100%;
}
</style>
