<script setup lang="ts">
// Published snapshots of the selected window. Every row carries its own provenance exactly as captured at collection
// (date, category name/id, data source, collection time, completeness), so a deleted or replaced category is still readable.
import TagBadge from '../../../components/value/TagBadge.vue'
import { t } from '../../../i18n'
import type { Top100Snapshot } from '../../../types/operations'
import { formatShanghai } from '../operationsFormat'
import { categoryText, providerName } from './top100Format'

defineProps<{ snapshots: Top100Snapshot[]; selectedId: string | null; hasMore: boolean; loadingMore: boolean }>()
const emit = defineEmits<{ select: [snapshotId: string]; more: [] }>()
</script>

<template>
  <section class="t100s" :aria-label="t('ops.t100.snap.title')">
    <div class="od-table-wrap">
      <table class="od-table">
        <thead>
          <tr>
            <th scope="col">{{ t('ops.t100.snap.date') }}</th>
            <th scope="col">{{ t('ops.t100.snap.category') }}</th>
            <th scope="col">{{ t('ops.t100.snap.source') }}</th>
            <th scope="col">{{ t('ops.t100.snap.collectedAt') }}</th>
            <th scope="col" class="od-num">{{ t('ops.t100.prov.products') }}</th>
            <th scope="col"><span class="yfn-sr-only">{{ t('ops.t100.snap.pick') }}</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="snapshot in snapshots" :key="snapshot.snapshotId" :class="{ 't100s__row--on': snapshot.snapshotId === selectedId }">
            <th scope="row" class="yfn-num t100s__date">{{ snapshot.businessDate }}</th>
            <td class="t100s__cat">
              <span>{{ snapshot.categoryLabel }}</span>
              <span class="t100s__sub od-mono">{{ categoryText(snapshot.categoryNodeId, snapshot.categoryPath) }}</span>
            </td>
            <td>{{ providerName(snapshot.providerId, snapshot.providerName) }}</td>
            <td class="yfn-num">{{ formatShanghai(snapshot.collectedAt) ?? '-' }}</td>
            <td class="od-num">
              {{ t('ops.t100.snap.count', { n: snapshot.productCount, expected: snapshot.expectedCount }) }}
              <TagBadge v-if="snapshot.completeness === 'partial'" tone="warning" :label="t('ops.t100.snap.partial')" />
            </td>
            <td>
              <el-button
                size="small"
                :type="snapshot.snapshotId === selectedId ? 'primary' : 'default'"
                :aria-pressed="snapshot.snapshotId === selectedId"
                @click="emit('select', snapshot.snapshotId)"
              >
                {{ snapshot.snapshotId === selectedId ? t('ops.t100.snap.selected') : t('ops.t100.snap.pick') }}
              </el-button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="t100s__foot">
      <span class="od-note">{{ t('ops.t100.snap.shown', { n: snapshots.length }) }}</span>
      <el-button v-if="hasMore" size="small" :loading="loadingMore" @click="emit('more')">{{ t('ops.t100.snap.more') }}</el-button>
    </div>
  </section>
</template>

<style scoped>
.t100s {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.t100s__date {
  font-weight: var(--yfn-fw-semibold);
}

.t100s__cat {
  white-space: normal !important;
  min-width: 160px;
}

.t100s__sub {
  display: block;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
  overflow-wrap: anywhere;
}

.t100s__row--on,
.t100s__row--on:hover {
  background: var(--yfn-table-row-selected);
}

.t100s__row--on > th:first-child {
  box-shadow: inset 3px 0 0 var(--yfn-table-row-accent);
}

.t100s__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: var(--yfn-foot-h);
}
</style>
