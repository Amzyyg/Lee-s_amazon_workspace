<script lang="ts">
// Unique SVG marker ids when several graphs share one page.
let sequence = 0
</script>

<script setup lang="ts">
// Analysis methods: ONE node/edge set drawn as a flowchart OR a mind map (docs/agent/ANALYSIS-METHODS-CONTRACT.md).
// - kind="result": a completed assistant message's host-built snapshot (all catalog nodes, with status / summary / evidence ids).
// - kind="preview": the method's blueprint from the catalog, every node unexamined, labelled "not an analysis".
// Switching the view only re-lays-out the SAME nodes and links; it makes no request. Every piece of text (including model summaries)
// is rendered as a text node: no raw HTML, no diagram DSL, nothing executes. The graph is a summarized, public investigation record,
// never the model's private reasoning, and an evidence reference does not validate a conclusion. Opening evidence is delegated to the
// parent's existing saved-copy flow via `toggleEvidence` (no business refetch, no model call).
import { computed, ref } from 'vue'
import { t, type MessageKey } from '../../i18n'
import { ANALYSIS_NODE_STATUSES, type AnalysisEdge, type AnalysisGraphNode, type EvidenceRef } from '../../types/agent'
import { formatAdviceTime } from './agentAdvice'
import { layoutGraph, nodeLinks, statusCounts, statusKey, STATUS_GLYPH, type GraphMode, type LayoutBox } from './agentAnalysis'
import { EVIDENCE_DISPLAY_LIMIT, toolLabelKey } from './agentModel'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'

interface EvidenceView {
  status: 'loading' | 'ready' | 'error'
  text: string
  cut: boolean
}

const props = withDefaults(
  defineProps<{
    kind: 'result' | 'preview'
    title: string
    nodes: readonly AnalysisGraphNode[]
    edges: readonly AnalysisEdge[]
    evidence?: readonly EvidenceRef[]
    evidenceOpen?: Record<string, EvidenceView | undefined>
    activeNode?: string | null
    /** false hides the read-only detail block (the method editor has its own node form). */
    detail?: boolean
  }>(),
  { evidence: () => [], evidenceOpen: () => ({}), activeNode: undefined, detail: true },
)
const emit = defineEmits<{ toggleEvidence: [reference: EvidenceRef]; select: [id: string | null] }>()

const uid = `ang${++sequence}`
const mode = ref<GraphMode>('flow')
const innerSelected = ref<string | null>(null)
/** Controlled when the parent passes `activeNode` (the method editor); otherwise the graph keeps its own selection. */
const selectedId = computed<string | null>({
  get: () => (props.activeNode !== undefined ? props.activeNode : innerSelected.value),
  set: (value) => {
    innerSelected.value = value
    emit('select', value)
  },
})
const modes: { id: GraphMode; key: MessageKey }[] = [
  { id: 'flow', key: 'agent.analysis.mode.flow' },
  { id: 'mind', key: 'agent.analysis.mode.mind' },
]

const isResult = computed(() => props.kind === 'result')
const nodeById = computed(() => new Map(props.nodes.map((node) => [node.id, node])))
const layout = computed(() => layoutGraph(props.nodes, props.edges, mode.value))
const cells = computed(() => layout.value.boxes.map((box: LayoutBox) => ({ box, node: nodeById.value.get(box.id)! })))
const counts = computed(() => statusCounts(props.nodes))
const crossCount = computed(() => layout.value.links.filter((link) => link.kind === 'cross').length)
const selected = computed(() => (selectedId.value === null ? null : (nodeById.value.get(selectedId.value) ?? null)))
const connections = computed(() => (selected.value === null ? null : nodeLinks(props.nodes, props.edges, selected.value.id)))
const hasConnections = computed(() => {
  const c = connections.value
  return c !== null && (c.parent !== null || c.children.length > 0 || c.outgoing.length > 0 || c.incoming.length > 0)
})
const evidenceById = computed(() => new Map(props.evidence.map((item) => [item.id, item])))
const regionLabel = computed(() => t('agent.analysis.graph.region', { mode: t(mode.value === 'flow' ? 'agent.analysis.mode.flow' : 'agent.analysis.mode.mind') }))

const nodeTitle = (id: string): string => nodeById.value.get(id)?.title ?? id
const toolLabel = (name: string): string => {
  const key = toolLabelKey(name)
  return key ? t(key) : name
}
const refLabel = (reference: EvidenceRef): string => (reference.kind === 'workbench' ? `${toolLabel(reference.toolName)} · ${reference.operation}` : toolLabel(reference.toolName))

function select(id: string): void {
  selectedId.value = selectedId.value === id ? null : id
}
function jump(id: string): void {
  if (nodeById.value.has(id)) selectedId.value = id
}
</script>

<template>
  <section class="card stack analysis-graph" :data-kind="kind" :data-agent="kind==='preview'?'analysis-preview':'analysis-graph'" :data-mode="mode" :aria-label="kind==='preview'?t('agent.analysis.preview.title',{title}):t('agent.analysis.graph.title',{title})">
    <div class="card-h"><AgentNextIcon name="branch"/><b>{{ kind==='preview'?t('agent.analysis.preview.title',{title}):t('agent.analysis.graph.title',{title}) }}</b><span v-if="kind==='preview'" class="tag warn r" data-agent="analysis-preview-label">{{ t('agent.analysis.preview.tag') }}</span></div>
    <div class="actions" role="group" :aria-label="t('agent.analysis.mode.label')"><button v-for="item in modes" :key="item.id" type="button" class="btn xs" :class="{primary:mode===item.id}" :aria-pressed="mode===item.id" :data-agent="`analysis-mode-${item.id}`" @click="mode=item.id">{{ t(item.key) }}</button></div>
    <p v-if="kind==='preview'" class="banner" role="note" data-agent="analysis-preview-note">{{ t('agent.analysis.preview.note') }}</p><p v-else class="fine" role="note" data-agent="analysis-graph-note">{{ t('agent.analysis.graph.note') }}</p>
    <div data-agent="analysis-legend"><div v-if="isResult" class="actions" :aria-label="t('agent.analysis.legend.title')"><span v-for="status in ANALYSIS_NODE_STATUSES" :key="status" class="tag" :class="status==='observed'?'ok':status==='hypothesis'?'accent':status==='counterevidence'?'bad':status==='missing'?'warn':''" :data-status="status" :data-count="counts[status]"><span aria-hidden="true">{{ STATUS_GLYPH[status] }}</span>{{ t(statusKey(status)) }} <strong>{{ counts[status] }}</strong></span></div><p v-if="isResult" class="fine">{{ t('agent.analysis.legend.note') }}</p><p v-else class="fine" data-agent="analysis-preview-counts">{{ t('agent.analysis.preview.counts',{nodes:nodes.length,links:crossCount}) }}</p><div class="actions fine"><span class="diagram-key" aria-hidden="true"/>{{ t('agent.analysis.legend.branch') }}<span class="diagram-key cross" aria-hidden="true"/>{{ t('agent.analysis.legend.cross') }}</div></div>
    <div class="analysis-scroll" role="region" tabindex="0" :aria-label="regionLabel" data-agent="analysis-scroll"><div class="diagram-canvas" :data-agent="`analysis-canvas-${mode}`" :style="{width:`${layout.width}px`,height:`${layout.height}px`}">
      <svg class="diagram-svg" :width="layout.width" :height="layout.height" :viewBox="`0 0 ${layout.width} ${layout.height}`" aria-hidden="true" focusable="false"><defs><marker :id="`${uid}-arrow`" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" class="diagram-arrow"/></marker></defs><g v-for="link in layout.links" :key="link.key" class="diagram-link" :class="{cross:link.kind==='cross',active:selectedId!==null&&(link.from===selectedId||link.to===selectedId)}" :data-link="link.key" :data-kind="link.kind"><path :d="link.d" fill="none" :marker-end="link.arrow?`url(#${uid}-arrow)`:undefined"/><g v-if="link.label" class="diagram-label"><rect :x="link.lx-link.lw/2" :y="link.ly-9" :width="link.lw" height="18" rx="5"/><text :x="link.lx" :y="link.ly+4" text-anchor="middle">{{ link.label }}</text></g></g></svg>
      <button v-for="cell in cells" :key="cell.box.id" type="button" class="diagram-node" :class="{selected:selectedId===cell.box.id,root:cell.box.side===0||cell.box.depth===0}" :style="{left:`${cell.box.x}px`,top:`${cell.box.y}px`,width:`${cell.box.w}px`,height:`${cell.box.h}px`}" :data-node="cell.box.id" :data-status="cell.node.status" :aria-pressed="selectedId===cell.box.id" :title="cell.node.title" @click="select(cell.box.id)"><span class="diagram-node-title">{{ cell.node.title }}</span><span v-if="isResult" class="fine"><span aria-hidden="true">{{ STATUS_GLYPH[cell.node.status] }}</span> {{ t(statusKey(cell.node.status)) }}</span></button>
    </div></div>
    <section v-if="detail" class="card stack" data-agent="analysis-detail" role="region" :aria-label="t('agent.analysis.detail.title')" aria-live="polite">
      <p v-if="selected===null" class="fine">{{ t('agent.analysis.detail.pick') }}</p>
      <template v-else>
        <div class="card-h"><AgentNextIcon name="file"/><b>{{ selected.title }}</b><span v-if="isResult" class="tag r" :class="selected.status==='observed'?'ok':selected.status==='hypothesis'?'accent':selected.status==='counterevidence'?'bad':selected.status==='missing'?'warn':''" :data-status="selected.status" data-agent="analysis-detail-status"><span aria-hidden="true">{{ STATUS_GLYPH[selected.status] }}</span> {{ t(statusKey(selected.status)) }}</span></div>
        <div class="exec-sum"><h4>{{ t('agent.analysis.detail.question') }}</h4><p class="preserve-text" data-agent="analysis-question">{{ selected.question }}</p></div>
        <template v-if="isResult"><div class="exec-sum"><h4>{{ t('agent.analysis.detail.summary') }}</h4><p class="preserve-text" data-agent="analysis-summary">{{ selected.summary!=='' ? selected.summary : t('agent.analysis.detail.noSummary') }}</p></div>
          <section class="stack" data-agent="analysis-evidence"><h4 class="sub-h">{{ t('agent.analysis.detail.evidence') }}</h4><p v-if="selected.evidenceIds.length===0" class="fine">{{ t('agent.analysis.detail.noEvidence') }}</p><template v-else><p class="fine">{{ t('agent.analysis.detail.evidenceNote') }}</p><div v-for="id in selected.evidenceIds" :key="id" class="ev-item" :data-evidence="id"><div class="actions"><b v-if="evidenceById.get(id)">{{ refLabel(evidenceById.get(id)!) }}</b><code class="inline-code">{{ id }}</code></div><template v-if="evidenceById.get(id)"><p class="fine">{{ t('agent.evidence.retrieved',{time:formatAdviceTime(evidenceById.get(id)!.retrievedAt)}) }}</p><button type="button" class="btn xs" data-agent="analysis-evidence-read" :aria-expanded="evidenceOpen[id]!==undefined" @click="emit('toggleEvidence',evidenceById.get(id)!)">{{ evidenceOpen[id] ? t('agent.evidence.hide') : t('agent.evidence.read') }}</button><div v-if="evidenceOpen[id]" role="status"><p v-if="evidenceOpen[id]!.status==='loading'" class="fine">{{ t('agent.evidence.reading') }}</p><p v-else-if="evidenceOpen[id]!.status==='error'" class="error-text">{{ t('agent.evidence.readFailed') }}</p><template v-else><p class="fine">{{ t('agent.evidence.raw') }}<template v-if="evidenceOpen[id]!.cut"> · {{ t('agent.evidence.cut',{n:EVIDENCE_DISPLAY_LIMIT.toLocaleString('en-US')}) }}</template></p><pre class="raw-text" tabindex="0">{{ evidenceOpen[id]!.text }}</pre></template></div></template><p v-else class="error-text">{{ t('agent.analysis.detail.evidenceMissing') }}</p></div></template></section>
        </template>
        <section class="stack" data-agent="analysis-connections"><h4 class="sub-h">{{ t('agent.analysis.detail.links') }}</h4><p v-if="!hasConnections" class="fine">{{ t('agent.analysis.detail.noLinks') }}</p><div v-else class="stack"><div v-if="connections!.parent!==null" class="fine">{{ t('agent.analysis.detail.parent') }}: <button type="button" class="link-btn" @click="jump(connections!.parent!)">{{ nodeTitle(connections!.parent!) }}</button></div><div v-for="id in connections!.children" :key="`c-${id}`" class="fine">{{ t('agent.analysis.detail.child') }}: <button type="button" class="link-btn" @click="jump(id)">{{ nodeTitle(id) }}</button></div><div v-for="item in connections!.outgoing" :key="`o-${item.id}`" class="fine">{{ t('agent.analysis.detail.to') }}: <button type="button" class="link-btn" @click="jump(item.id)">{{ nodeTitle(item.id) }}</button><span v-if="item.label"> · {{ item.label }}</span></div><div v-for="item in connections!.incoming" :key="`i-${item.id}`" class="fine">{{ t('agent.analysis.detail.from') }}: <button type="button" class="link-btn" @click="jump(item.id)">{{ nodeTitle(item.id) }}</button><span v-if="item.label"> · {{ item.label }}</span></div></div></section>
        <p v-if="!isResult" class="fine" data-agent="analysis-preview-only">{{ t('agent.analysis.detail.previewOnly') }}</p>
      </template>
    </section>
  </section>
</template>
