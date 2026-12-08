<script setup lang="ts">
// Selection tray container (DESIGN_APPROVAL 4.3, 7): sticky right column on md+;
// below md a sticky bottom bar that opens a bottom drawer with the same body.
import { computed, ref } from 'vue'
import { useBreakpoint } from '../../../composables/useBreakpoint'
import { t } from '../../../i18n'
import { useTermSelectionStore } from '../../../stores/termSelection'
import type { TermKind } from '../../../types/advertising'
import SelectionTrayBody from './SelectionTrayBody.vue'

const props = defineProps<{ kind: TermKind; viewedGroupKey: string | null }>()
const emit = defineEmits<{ simulate: [] }>()

const selection = useTermSelectionStore()
const bp = useBreakpoint()
const asBar = computed(() => bp.below('md'))
const sheetOpen = ref(false)
const count = computed(() => selection.list(props.kind).length)
const title = computed(() =>
  props.kind === 'targets'
    ? t('terms.selection.titleTargets', { count: count.value })
    : t('terms.selection.titleTerms', { count: count.value }),
)

function onSheet(value: boolean): void {
  sheetOpen.value = value
}

function simulate(): void {
  sheetOpen.value = false
  emit('simulate')
}
</script>

<template>
  <aside v-if="!asBar" class="tray-col yfn-panel" :aria-label="title">
    <SelectionTrayBody :kind="kind" :viewed-group-key="viewedGroupKey" :show-title="true" :title="title" @simulate="simulate" />
  </aside>
  <template v-else>
    <div class="tray-bar" role="region" :aria-label="title">
      <span class="tray-bar__count">{{ title }}</span>
      <el-button size="small" @click="sheetOpen = true">{{ t('terms.selection.open') }}</el-button>
      <el-button size="small" class="tray-bar__whatif" :disabled="count === 0" @click="simulate">
        {{ t('terms.selection.simulate') }}
      </el-button>
    </div>
    <el-drawer :model-value="sheetOpen" direction="btt" size="80%" :title="title" append-to-body @update:model-value="onSheet">
      <SelectionTrayBody :kind="kind" :viewed-group-key="viewedGroupKey" :show-title="false" :title="title" @simulate="simulate" />
    </el-drawer>
  </template>
</template>

<style scoped>
.tray-col {
  position: sticky;
  top: var(--yfn-space-2);
  max-height: calc(100vh - 160px);
  overflow-y: auto;
  padding: var(--yfn-space-3);
}

.tray-bar {
  position: sticky;
  bottom: 0;
  z-index: var(--yfn-z-tray);
  display: flex;
  align-items: center;
  gap: var(--yfn-space-2);
  padding: var(--yfn-space-2) var(--yfn-space-3);
  background: var(--yfn-surface-panel);
  border-top: 1px solid var(--yfn-border-strong);
  box-shadow: var(--yfn-shadow-2);
}

.tray-bar__count {
  flex: 1 1 auto;
  font-weight: var(--yfn-fw-semibold);
}

.tray-bar__whatif {
  border-color: var(--yfn-whatif-600);
  color: var(--yfn-whatif-600);
}
</style>
