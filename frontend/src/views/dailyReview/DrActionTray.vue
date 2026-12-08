<script setup lang="ts">
// De-duplicated advisory actions of the current scope/day: one entry per server action key, with every node that
// reached it ("reached via"). Read-only: nothing is executed, saved, tracked or notified.
import { t } from '../../i18n'
import type { DrActionEntry, DrGraph } from './drGraph'
import { laneText, nodeStateText } from './drFormat'

defineProps<{ actions: readonly DrActionEntry[]; graph: DrGraph; headingId: string }>()
const emit = defineEmits<{ focus: [id: string] }>()
</script>

<template>
  <section class="dr-actions bd-panel" :aria-labelledby="headingId">
    <header class="bd-panel__head">
      <h3 :id="headingId" class="bd-panel__title">{{ t('dr.actions.title') }} <small class="bd-muted">{{ actions.length }}</small></h3>
      <span class="bd-chip bd-chip--rule">{{ t('dr.actions.advisory') }}</span>
    </header>
    <p v-if="actions.length === 0" class="bd-muted">{{ t('dr.actions.none') }}</p>
    <ol v-else class="dr-actions__list">
      <li v-for="action in actions" :key="action.key" class="dr-actions__item">
        <p class="dr-actions__label"><span class="dr-node__act" aria-hidden="true">★</span>{{ action.label }}</p>
        <p class="dr-actions__via">
          <span class="bd-muted">{{ t('dr.actions.via', { count: action.origins.length }) }}</span>
          <button
            v-for="origin in action.origins"
            :key="origin"
            type="button"
            class="dr-chipbtn"
            :title="graph.byId.get(origin) ? `${laneText(graph.byId.get(origin)!.node.lane)} · ${nodeStateText(graph.byId.get(origin)!.node.state)}` : undefined"
            @click="emit('focus', origin)"
          >{{ graph.byId.get(origin)?.node.title ?? '' }}</button>
        </p>
      </li>
    </ol>
  </section>
</template>
