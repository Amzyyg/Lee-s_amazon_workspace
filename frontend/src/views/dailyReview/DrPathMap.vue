<script setup lang="ts">
// Complete server reasoning as an always-expanded outline. All six states, primary-parent hierarchy and secondary
// parent references remain visible. One tab stop enters the outline; arrows retain drTree's exact traversal order.
// Selection reveals only inside this pane. URL restoration never steals focus or scrolls the surrounding page.
import { computed, nextTick, ref, watch } from 'vue'
import { t } from '../../i18n'
import { DR_LANES } from '../../types/dailyReview'
import type { DrGraph } from './drGraph'
import { laneText, nodeStateText, stateTone } from './drFormat'
import DrPathBranch from './DrPathBranch.vue'
import { buildForest, treeNeighbour } from './drTree'

const props = defineProps<{ graph: DrGraph; focused: string | null; related: ReadonlySet<string>; headingId: string }>()
const emit = defineEmits<{ focus: [id: string] }>()

const canvas = ref<HTMLElement | null>(null)
const pane = ref<HTMLElement | null>(null)
const forest = computed(() => buildForest(props.graph))
const tabStop = computed(() => props.focused !== null && forest.value.byId.has(props.focused) ? props.focused : forest.value.order[0] ?? null)

function nodeEl(id: string): HTMLElement | null {
  if (!canvas.value) return null
  return Array.from(canvas.value.querySelectorAll<HTMLElement>('[data-node]')).find((element) => element.dataset.node === id) ?? null
}

function revealFocused(): void {
  const box = pane.value
  const node = props.focused === null ? null : nodeEl(props.focused)
  if (!box || !node) return
  const bounds = box.getBoundingClientRect()
  const rect = node.getBoundingClientRect()
  if (rect.top < bounds.top + 8) box.scrollTop += rect.top - bounds.top - 8
  else if (rect.bottom > bounds.bottom - 8) box.scrollTop += rect.bottom - bounds.bottom + 8
}
watch([() => props.focused, () => props.graph], () => {
  void nextTick(revealFocused)
}, { immediate: true, flush: 'post' })

function onKey(event: KeyboardEvent, id: string): void {
  const map: Record<string, 'left' | 'right' | 'up' | 'down'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }
  const direction = map[event.key]
  if (!direction) return
  const next = treeNeighbour(forest.value, id, direction)
  if (next === null) return
  event.preventDefault()
  emit('focus', next)
  void nextTick(() => nodeEl(next)?.focus({ preventScroll: true }))
}

const STATES = ['triggered', 'candidate', 'clear', 'insufficient', 'notApplicable', 'notLoaded']
/** Counts describe every returned node, never only triggered nodes. */
const counts = computed(() => {
  const out: Record<string, number> = {}
  for (const entry of props.graph.nodes) out[entry.node.state] = (out[entry.node.state] ?? 0) + 1
  return out
})
const titleOf = (id: string): string => props.graph.byId.get(id)?.node.title ?? ''
</script>

<template>
  <section class="dr-map" :aria-labelledby="headingId">
    <ul class="dr-map__legend" :aria-label="t('dr.map.legend')">
      <li v-for="state in STATES" :key="state">
        <span class="dr-dot" :class="`dr-dot--${stateTone(state)}`" aria-hidden="true" />{{ nodeStateText(state) }} <strong class="dr-map__count">{{ counts[state] ?? 0 }}</strong>
      </li>
      <li><span class="dr-dot dr-dot--action" aria-hidden="true">★</span>{{ t('dr.map.hasAction') }}</li>
    </ul>
    <p class="bd-muted dr-map__hint">{{ t('dr.map.hintOutline') }}</p>
    <div ref="pane" class="dr-map__scroll">
      <div ref="canvas" class="dr-map__canvas">
        <section v-for="lane in DR_LANES" :key="lane" class="dr-lane" :class="`dr-lane--${lane}`" :aria-label="laneText(lane)">
          <h4 class="dr-lane__title"><span class="dr-lane__swatch" aria-hidden="true" />{{ laneText(lane) }} <small class="bd-muted">{{ graph.lanes[lane].length }}</small></h4>
          <p v-if="forest.lanes[lane].length === 0" class="bd-muted dr-lane__empty">{{ t('dr.map.laneEmpty') }}</p>
          <ul v-else class="dr-tree">
            <DrPathBranch
              v-for="root in forest.lanes[lane]"
              :key="root.entry.node.id"
              :node="root"
              :focused="focused"
              :tab-stop="tabStop"
              :related="related"
              :title-of="titleOf"
              @focus="(id) => emit('focus', id)"
              @key="onKey"
            />
          </ul>
        </section>
      </div>
    </div>
  </section>
</template>
