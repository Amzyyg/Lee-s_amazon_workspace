<script lang="ts">
// Unique SVG marker ids when several canvases share one page.
let sequence = 0
</script>

<script setup lang="ts">
// Method workbench canvas: ONE real node/edge set drawn as a framework outline, a flowchart or a three-column mind map (left branch / root / right branch).
// - Cards are real DOM buttons; the connectors are cubic Bezier paths computed from the MEASURED card rectangles (getBoundingClientRect, divided by the zoom)
//   and redrawn whenever the nodes, links, mode, zoom, selection, an enclosing drawer (`repaintKey`) or the container / window size changes.
// - Dashed warning-colour paths are directed cross-links; solid paths are parent -> child. Selected links use the prototype accent.
// - Selection is controlled: the parent owns the single selected node id (canvas, node list, form and the PiAgent focus badge read the same value).
// - Read-only mode (a historical version) never emits a selection or an edit. Nothing here requests or writes anything.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { AnalysisCatalogNode, AnalysisEdge } from '../../types/agent'
import { outlineOf } from './agentMethods'
import AgentNextIcon from './AgentNextIcon.vue'
import './agentPrototype.css'
import { branchPath, CANVAS_MODES, crossPath, labelWidth, layoutCanvas, nodeName, type CanvasMode, type Rect } from './methodCanvas'

interface DrawnLink {
  key: string
  kind: 'branch' | 'cross'
  from: string
  to: string
  d: string
  label: string
  lx: number
  ly: number
  lw: number
}

const props = withDefaults(
  defineProps<{
    title: string
    nodes: readonly AnalysisCatalogNode[]
    edges: readonly AnalysisEdge[]
    mode: CanvasMode
    selectedId: string | null
    highlightIds?: readonly string[]
    readonly?: boolean
    /** Bumped by the parent when the surrounding geometry changes (a drawer opened / closed): forces a repaint of the connectors. */
    repaintKey?: string | number
    canAdd?: boolean
    /** Bottom scroll padding supplied by the surrounding presentation. */
    reserve?: number
  }>(),
  { highlightIds: () => [], readonly: false, repaintKey: 0, canAdd: true, reserve: 0 },
)
const emit = defineEmits<{ select: [id: string]; 'update:mode': [mode: CanvasMode]; add: [] }>()

const uid = `mwc${++sequence}`
const ZOOM_MIN = 0.7
const ZOOM_MAX = 1.3
const zoom = ref(1)
const stageRef = ref<HTMLElement | null>(null)
const innerRef = ref<HTMLElement | null>(null)
const links = ref<DrawnLink[]>([])
const panning = ref(false)
let pan: { pointerId: number; x: number; y: number; left: number; top: number } | null = null
const cards = new Map<string, HTMLElement>()
let observer: ResizeObserver | null = null
let frame: ReturnType<typeof setTimeout> | number = 0
let usesRaf = false
let disposed = false

const modeLabel = (mode: CanvasMode): string => t(`agent.methods.wb.mode.${mode}`)
const layout = computed(() => (props.mode === 'framework' ? null : layoutCanvas(props.nodes, props.mode)))
const byId = computed(() => new Map(props.nodes.map((node) => [node.id, node])))
const highlight = computed(() => new Set(props.highlightIds))
const outline = computed(() => outlineOf(props.nodes))
/** Outline numbers (1, 1.1, ...) for the framework view, taken from the flowchart numbering of the same nodes. */
const numbers = computed(() => new Map(layoutCanvas(props.nodes, 'flow').boxes.map((box) => [box.id, box.label])))
const outgoing = (id: string): AnalysisEdge[] => props.edges.filter((edge) => edge.from === id)
const zoomText = computed(() => `${Math.round(zoom.value * 100)}%`)

function setCard(id: string, el: unknown): void {
  if (el && typeof el === 'object') cards.set(id, el as HTMLElement)
  else cards.delete(id)
}

function pick(id: string): void {
  if (!props.readonly) emit('select', id)
}

function setZoom(value: number): void {
  zoom.value = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100))
}
function resetZoom(): void {
  zoom.value = 1
  void nextTick(() => {
    const stage = stageRef.value
    if (!stage) return
    stage.scrollLeft = Math.max(0, (stage.scrollWidth - stage.clientWidth) / 2)
    stage.scrollTop = Math.max(0, (stage.scrollHeight - stage.clientHeight) / 2)
  })
}

function startPan(event: PointerEvent): void {
  const stage = stageRef.value
  const target = event.target as Element | null
  if (!stage || event.button !== 0 || target?.closest('button, input, select, textarea, a')) return
  pan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop }
  panning.value = true
  stage.setPointerCapture(event.pointerId)
  event.preventDefault()
}
function movePan(event: PointerEvent): void {
  const stage = stageRef.value
  if (!stage || !pan || pan.pointerId !== event.pointerId) return
  stage.scrollLeft = pan.left - (event.clientX - pan.x)
  stage.scrollTop = pan.top - (event.clientY - pan.y)
}
function endPan(event: PointerEvent): void {
  if (!pan || pan.pointerId !== event.pointerId) return
  pan = null
  panning.value = false
}

/** Reads the real card rectangles and rebuilds every connector. A hidden / unmeasurable container keeps the previous drawing until it is shown. */
function measure(): void {
  if (disposed) return
  const inner = innerRef.value
  const view = layout.value
  if (!view || !inner || typeof inner.getBoundingClientRect !== 'function') {
    links.value = []
    return
  }
  const base = inner.getBoundingClientRect()
  if (base.width === 0 && base.height === 0) return
  const scale = zoom.value || 1
  const rects = new Map<string, Rect>()
  for (const [id, el] of cards) {
    if (typeof el.getBoundingClientRect !== 'function') continue
    const r = el.getBoundingClientRect()
    rects.set(id, { left: (r.left - base.left) / scale, top: (r.top - base.top) / scale, right: (r.right - base.left) / scale, bottom: (r.bottom - base.top) / scale })
  }
  const sideOf = new Map(view.boxes.map((box) => [box.id, box.side]))
  const next: DrawnLink[] = []
  for (const node of props.nodes) {
    if (node.parentId === null) continue
    const parent = rects.get(node.parentId)
    const child = rects.get(node.id)
    if (!parent || !child) continue
    next.push({ key: `${node.parentId}>${node.id}`, kind: 'branch', from: node.parentId, to: node.id, d: branchPath(parent, child), label: '', lx: 0, ly: 0, lw: 0 })
  }
  for (const edge of props.edges) {
    const from = rects.get(edge.from)
    const to = rects.get(edge.to)
    if (!from || !to) continue
    const path = crossPath(from, to, (sideOf.get(edge.from) ?? 1) < 0 ? -1 : 1)
    next.push({ key: `${edge.from}~${edge.to}`, kind: 'cross', from: edge.from, to: edge.to, d: path.d, label: edge.label, lx: path.lx, ly: path.ly, lw: labelWidth(edge.label) })
  }
  links.value = next
}

function schedule(): void {
  if (disposed || frame !== 0) return
  const run = (): void => { frame = 0; measure() }
  usesRaf = typeof requestAnimationFrame === 'function'
  frame = usesRaf ? requestAnimationFrame(run) : setTimeout(run, 0)
}

watch([layout, () => props.edges, zoom, () => props.repaintKey, () => props.selectedId, () => props.reserve], schedule, { flush: 'post' })

// A selection made on another surface (node list, PiAgent badge) is brought into view on the canvas.
watch(
  () => props.selectedId,
  (id) => {
    if (id === null) return
    void nextTick(() => {
      const el = cards.get(id) as (HTMLElement & { scrollIntoView?: (options?: unknown) => void }) | undefined
      if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  },
)

onMounted(() => {
  schedule()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => schedule())
    if (stageRef.value && typeof stageRef.value.getBoundingClientRect === 'function') observer.observe(stageRef.value)
    if (innerRef.value && typeof innerRef.value.getBoundingClientRect === 'function') observer.observe(innerRef.value)
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('resize', schedule)
})

onBeforeUnmount(() => {
  disposed = true
  observer?.disconnect()
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('resize', schedule)
  if (frame !== 0) {
    if (usesRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame as number)
    else clearTimeout(frame as ReturnType<typeof setTimeout>)
  }
})

defineExpose({ redraw: schedule })
</script>

<template>
  <div class="method-canvas" data-agent="method-graph" :data-mode="mode" :data-readonly="readonly ? 'true' : undefined">
    <div class="method-canvas-tools stack">
      <div class="actions" data-agent="canvas-summary"><AgentNextIcon name="branch"/><b>{{ title }} · {{ modeLabel(mode) }}</b><span class="fine" data-agent="canvas-counts">{{ t('agent.methods.wb.counts',{nodes:nodes.length,links:edges.length}) }}</span></div>
      <div class="actions fine"><span class="diagram-key" aria-hidden="true"/>{{ t('agent.methods.wb.legend.branch') }}<span class="diagram-key cross" aria-hidden="true"/>{{ t('agent.methods.wb.legend.cross') }}</div>
      <div class="actions"><button type="button" class="btn sm" data-agent="canvas-add-node" :disabled="readonly || !canAdd" @click="emit('add')"><AgentNextIcon name="plus"/>{{ t('agent.methods.wb.addNode') }}</button><div v-if="mode!=='framework'" class="actions" role="group" :aria-label="t('agent.methods.wb.zoom')"><button type="button" class="btn xs" data-agent="zoom-out" :aria-label="t('agent.methods.wb.zoomOut')" :title="t('agent.methods.wb.zoomOut')" :disabled="zoom<=ZOOM_MIN" @click="setZoom(zoom-0.1)">−</button><span class="fine" data-agent="zoom-level" aria-live="polite">{{ zoomText }}</span><button type="button" class="btn xs" data-agent="zoom-in" :aria-label="t('agent.methods.wb.zoomIn')" :title="t('agent.methods.wb.zoomIn')" :disabled="zoom>=ZOOM_MAX" @click="setZoom(zoom+0.1)"><AgentNextIcon name="plus" class="sm"/></button><button type="button" class="btn xs" data-agent="zoom-reset" :aria-label="t('agent.methods.wb.zoomReset')" :title="t('agent.methods.wb.zoomReset')" @click="resetZoom"><AgentNextIcon name="refresh" class="sm"/></button></div></div>
      <div class="actions" role="group" :aria-label="t('agent.methods.wb.modes')"><button v-for="item in CANVAS_MODES" :key="item" type="button" class="btn xs" :class="{primary:mode===item}" :aria-pressed="mode===item" :data-agent="`canvas-mode-${item}`" @click="emit('update:mode',item)">{{ modeLabel(item) }}</button></div>
    </div>
    <div ref="stageRef" class="method-stage" :class="{panning}" data-agent="canvas-stage" role="region" tabindex="0" :aria-label="t('agent.methods.wb.stage',{mode:modeLabel(mode)})" :title="t('agent.methods.wb.panHint')" :style="{'--canvas-reserve':`${reserve}px`}" @pointerdown="startPan" @pointermove="movePan" @pointerup="endPan" @pointercancel="endPan" @lostpointercapture="endPan">
      <div v-if="mode==='framework'" class="method-outline stack" data-agent="method-framework" :aria-label="t('agent.methods.graph.outline')"><div v-for="entry in outline" :key="entry.id" :style="{paddingLeft:`${entry.depth*24}px`}"><button v-if="byId.get(entry.id)" type="button" class="method-outline-card card" :class="{selected:selectedId===entry.id}" :data-node="entry.id" :aria-pressed="selectedId===entry.id" :aria-disabled="readonly?'true':undefined" @click="pick(entry.id)"><span class="card-h"><span class="tag">{{ numbers.get(entry.id) || t('agent.methods.wb.rootTag') }}</span><b>{{ nodeName(byId.get(entry.id)!) }}</b><span v-if="highlight.has(entry.id)" class="tag ok r">{{ t('agent.methods.wb.newBadge') }}</span></span><span v-if="byId.get(entry.id)!.question" class="fine preserve-text">{{ byId.get(entry.id)!.question }}</span><span v-if="outgoing(entry.id).length>0" class="actions"><span v-for="edge in outgoing(entry.id)" :key="edge.to" class="tag">→ {{ byId.get(edge.to)?nodeName(byId.get(edge.to)!):edge.to }}<template v-if="edge.label"> · {{ edge.label }}</template></span></span></button></div></div>
      <div v-else-if="layout" class="diagram-zoom" :style="{width:`${layout.width*zoom}px`,height:`${layout.height*zoom}px`}"><div ref="innerRef" class="diagram-canvas" :data-agent="`canvas-${mode}`" :style="{width:`${layout.width}px`,height:`${layout.height}px`,transform:`scale(${zoom})`}">
        <svg class="diagram-svg" data-agent="canvas-svg" :width="layout.width" :height="layout.height" aria-hidden="true" focusable="false"><defs><marker :id="`${uid}-arrow`" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" class="diagram-arrow"/></marker></defs><g v-for="link in links" :key="link.key+link.kind" class="diagram-link" :class="{cross:link.kind==='cross',active:selectedId!==null&&(link.from===selectedId||link.to===selectedId)}" :data-link="link.key" :data-kind="link.kind"><path :d="link.d" fill="none" :marker-end="link.kind==='cross'?`url(#${uid}-arrow)`:undefined"/><g v-if="link.kind==='cross' && link.label" class="diagram-label"><rect :x="link.lx-link.lw/2" :y="link.ly-9" :width="link.lw" height="18" rx="5"/><text :x="link.lx" :y="link.ly+4" text-anchor="middle">{{ link.label }}</text></g></g></svg>
        <button v-for="box in layout.boxes" :key="box.id" :ref="el=>setCard(box.id,el)" type="button" class="diagram-node" :class="{root:box.isRoot,selected:selectedId===box.id,added:highlight.has(box.id)}" :style="{left:`${box.x}px`,top:`${box.y}px`,width:`${box.w}px`,height:`${box.h}px`}" :data-node="box.id" :data-side="box.side" :aria-pressed="selectedId===box.id" :aria-disabled="readonly?'true':undefined" :title="nodeName(byId.get(box.id)!)" @click="pick(box.id)"><span v-if="!box.isRoot" class="fine">STEP {{ box.label }}</span><span class="diagram-node-title">{{ nodeName(byId.get(box.id)!) }}</span><span v-if="highlight.has(box.id)" class="tag ok">{{ t('agent.methods.wb.newBadge') }}</span></button>
      </div></div>
    </div>
  </div>
</template>
