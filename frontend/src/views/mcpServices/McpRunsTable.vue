<script setup lang="ts">
// Central run table (SHARED_SERVICES_DESIGN.md 4.3). Newest first in server order; every row keeps its exact
// provenance (provider, interface, module, project/site) and a removed project or deactivated site keeps its
// recorded name with a tag. Attribution columns are never hidden or merged.
import { ref } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { RunRecord } from '../../types/operations'
import type { SharedOptions } from '../../types/sharedServices'
import { channelLabel, errorLabel, formatShanghai, noteLabel, runStateLabel, runTone } from '../operations/operationsFormat'
import McpRunDetail from './McpRunDetail.vue'

const props = defineProps<{ runs: RunRecord[]; options: SharedOptions }>()

const expanded = ref<Set<string>>(new Set())

function toggle(runId: string): void {
  const next = new Set(expanded.value)
  if (next.has(runId)) next.delete(runId)
  else next.add(runId)
  expanded.value = next
}

function providerName(run: RunRecord): string {
  return props.options.providers.find((item) => item.providerId === run.providerId)?.name ?? run.providerId ?? t('ops.unknown')
}

function moduleLabel(run: RunRecord): string {
  return props.options.modules.find((item) => item.moduleKey === run.moduleKey)?.label ?? run.moduleKey
}

function result(run: RunRecord): string {
  if (run.errorCode || run.errorMessage) return [run.errorCode ? errorLabel(run.errorCode) : null, run.errorMessage].filter(Boolean).join(' · ')
  return run.notes.length > 0 ? noteLabel(run.notes[0]) : '—'
}
</script>

<template>
  <div class="od-table-wrap">
    <table class="od-table mrt">
      <thead>
        <tr>
          <th scope="col" class="mrt__sticky">{{ t('mcpsvc.runs.col.requestedAt') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.state') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.channel') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.provider') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.module') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.scope') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.window') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.time') }}</th>
          <th scope="col">{{ t('mcpsvc.runs.col.result') }}</th>
          <th scope="col"><span class="yfn-sr-only">{{ t('mcpsvc.runs.expand') }}</span></th>
        </tr>
      </thead>
      <tbody>
        <template v-for="run in runs" :key="run.runId">
          <tr>
            <td class="mrt__sticky yfn-num">{{ formatShanghai(run.requestedAt) }}</td>
            <td><TagBadge :tone="runTone(run.state)" :label="runStateLabel(run.state)" /></td>
            <td>{{ channelLabel(run.channel) }}</td>
            <td>
              <span class="mrt__prov">{{ providerName(run) }}</span>
              <span v-if="run.interfaceId" class="mrt__iface od-mono yfn-muted">{{ run.interfaceId }}</span>
            </td>
            <td>{{ moduleLabel(run) }}</td>
            <td>
              <span :class="{ 'ss-removed-name': !run.projectActive }">{{ run.projectName ?? run.projectId }}</span> / {{ run.siteCode }}
              <span v-if="!run.projectActive" class="ss-removed-tag">{{ t('mcpsvc.removed.project') }}</span>
              <span v-else-if="!run.siteActive" class="ss-removed-tag">{{ t('mcpsvc.removed.site') }}</span>
            </td>
            <td class="yfn-num">{{ run.resolvedWindow ? `${run.resolvedWindow.from} ~ ${run.resolvedWindow.to}` : t('mcpsvc.runs.windowUnknown') }}</td>
            <td class="yfn-num mrt__times">
              <span>{{ formatShanghai(run.startedAt) ?? t('ops.runs.notStarted') }}</span>
              <span class="yfn-muted">{{ formatShanghai(run.finishedAt) ?? t('ops.runs.notFinished') }}</span>
            </td>
            <td class="mrt__result">{{ result(run) }}</td>
            <td>
              <el-button size="small" link type="primary" :aria-expanded="expanded.has(run.runId)" @click="toggle(run.runId)">
                {{ expanded.has(run.runId) ? t('mcpsvc.runs.collapse') : t('mcpsvc.runs.expand') }}
              </el-button>
            </td>
          </tr>
          <tr v-if="expanded.has(run.runId)" class="mrt__detail">
            <td colspan="10"><McpRunDetail :run="run" /></td>
          </tr>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.mrt__sticky {
  position: sticky;
  left: 0;
  z-index: 1;
  /* Follows the row (hover) background; the edge shadow marks the pinned column while scrolling. */
  background: inherit;
  box-shadow: var(--yfn-table-pin-edge);
}

thead .mrt__sticky {
  z-index: 2;
  background: var(--yfn-table-head-bg);
}

.mrt__prov {
  display: block;
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.mrt__iface {
  display: block;
  font-size: var(--yfn-fs-xs);
}

.mrt__times {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}

.mrt__result {
  max-width: 320px;
  white-space: normal;
  overflow-wrap: anywhere;
}

/* Expanded run detail: a sunken band with a brand edge ties it to the run row above. */
.mrt__detail,
.mrt__detail:hover {
  background: var(--yfn-table-row-expanded);
}

.mrt__detail td {
  box-shadow: inset 2px 0 0 var(--yfn-table-row-accent);
}
</style>
