<script setup lang="ts">
// Evidence card of the focused node: the server's title / state / detail, every labelled operand in its unit, the
// advisory action (never executed), where the node is reached from and what it leads to, and its evidence tables
// (a jump to the purpose-specific panel, or the table inline when no panel shows that reply). Plain text only.
import { computed, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { DrGraph, DrGraphNode, DrBundle } from './drGraph'
import { tablesOf } from './drGraph'
import DrEvidenceTable from './DrEvidenceTable.vue'
import DrStateChip from './DrStateChip.vue'
import { PANEL_TABLES, fmtUnit, laneText, nodeStateText, tableAnchor } from './drFormat'

const props = defineProps<{
  entry: DrGraphNode | null
  graph: DrGraph
  bundles: readonly DrBundle[]
  campaignState: 'idle' | 'loading' | 'loaded' | 'error'
  headingId: string
}>()
const emit = defineEmits<{ focus: [id: string]; loadCampaigns: [] }>()

const inline = ref<Set<string>>(new Set())
watch(() => props.entry?.node.id, () => {
  inline.value = new Set()
})

const resolved = computed(() => (props.entry ? tablesOf(props.bundles, props.entry) : { tables: [], missing: [] }))
const children = computed(() => (props.entry?.children ?? []).map((id) => props.graph.byId.get(id)).filter((value): value is DrGraphNode => value !== undefined))
const parents = computed(() => (props.entry?.node.parents ?? []).filter((id) => props.graph.byId.has(id)).map((id) => props.graph.byId.get(id)!))
const needsCampaign = computed(() => props.entry !== null && props.entry.node.lane === 'advertising' && props.entry.node.state === 'notLoaded' && props.campaignState !== 'loaded')

function jump(tableId: string): void {
  if (!props.entry) return
  const anchor = typeof document === 'undefined' ? null : document.getElementById(tableAnchor(props.entry.bundleKey, tableId))
  if (anchor) {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    anchor.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
    anchor.focus({ preventScroll: true })
    return
  }
  inline.value = new Set([...inline.value, tableId])
}
</script>

<template>
  <section class="dr-detail bd-panel" :aria-labelledby="headingId">
    <template v-if="entry">
      <header class="bd-panel__head dr-detail__head">
        <h3 :id="headingId" class="bd-panel__title" tabindex="-1">{{ entry.node.title }}</h3>
        <span class="dr-detail__badges">
          <span class="bd-chip bd-chip--ghost">{{ laneText(entry.node.lane) }}</span>
          <DrStateChip :state="entry.node.state" />
        </span>
      </header>
      <p class="dr-detail__text">{{ entry.node.detail }}</p>

      <p v-if="needsCampaign" class="dr-detail__load">
        <span class="bd-muted">{{ t('dr.detail.notLoaded') }}</span>
        <el-button size="small" type="primary" :loading="campaignState === 'loading'" @click="emit('loadCampaigns')">{{ t('dr.ads.loadCampaigns') }}</el-button>
      </p>

      <div v-if="entry.node.operands.length > 0" class="dr-detail__ops">
        <h4 class="dr-detail__sub">{{ t('dr.detail.operands') }}</h4>
        <dl class="dr-ops">
          <div v-for="operand in entry.node.operands" :key="operand.key" class="dr-ops__item">
            <dt>{{ operand.label }}</dt>
            <dd class="yfn-num" :class="{ 'bd-muted': operand.value === null }">{{ fmtUnit(operand.value, operand.unit) }}</dd>
          </div>
        </dl>
      </div>
      <p v-else class="bd-muted">{{ t('dr.detail.noOperands') }}</p>

      <p v-if="entry.node.action" class="dr-detail__action">
        <span class="dr-node__act" aria-hidden="true">★</span>
        <strong>{{ t('dr.detail.action') }}</strong> {{ entry.node.action.label }}
        <small class="bd-muted">{{ t('dr.actions.advisory') }}</small>
      </p>

      <div class="dr-detail__links">
        <div>
          <h4 class="dr-detail__sub">{{ t('dr.detail.from') }}</h4>
          <p v-if="parents.length === 0 && entry.missingParents.length === 0" class="bd-muted">{{ t('dr.detail.root') }}</p>
          <ul class="dr-linklist">
            <li v-for="parent in parents" :key="parent.node.id">
              <button type="button" class="bd-link" @click="emit('focus', parent.node.id)">{{ parent.node.title }} <small class="bd-muted">{{ nodeStateText(parent.node.state) }}</small></button>
            </li>
            <li v-for="id in entry.missingParents" :key="id" class="bd-muted">{{ t('dr.detail.missingParent') }}</li>
          </ul>
        </div>
        <div>
          <h4 class="dr-detail__sub">{{ t('dr.detail.to') }}</h4>
          <p v-if="children.length === 0" class="bd-muted">{{ t('dr.detail.leaf') }}</p>
          <ul class="dr-linklist">
            <li v-for="child in children" :key="child.node.id">
              <button type="button" class="bd-link" @click="emit('focus', child.node.id)">{{ child.node.title }} <small class="bd-muted">{{ nodeStateText(child.node.state) }}</small></button>
            </li>
          </ul>
        </div>
      </div>

      <div v-if="entry.node.tableIds.length > 0" class="dr-detail__tables">
        <h4 class="dr-detail__sub">{{ t('dr.detail.evidence') }}</h4>
        <template v-for="table in resolved.tables" :key="table.id">
          <p v-if="PANEL_TABLES.includes(table.id) && !inline.has(table.id)" class="dr-detail__jump">
            <button type="button" class="bd-link" @click="jump(table.id)">{{ t('dr.detail.jump', { title: table.title }) }}</button>
          </p>
          <DrEvidenceTable v-else :table="table" compact />
        </template>
        <p v-for="id in resolved.missing" :key="id" class="bd-muted">{{ t('dr.detail.tableMissing', { id }) }}</p>
      </div>
    </template>
    <p v-else class="bd-muted">{{ t('dr.detail.none') }}</p>
  </section>
</template>
