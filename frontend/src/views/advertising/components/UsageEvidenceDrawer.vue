<script setup lang="ts">
// Inspector drawer wrapper for usage evidence (DESIGN_APPROVAL 4.1).
import InspectorDrawer from '../../../components/inspector/InspectorDrawer.vue'
import { t } from '../../../i18n'
import type { CampaignDetailAddress } from '../../../types/advertising'
import UsageEvidencePanel from './UsageEvidencePanel.vue'

defineProps<{ address: CampaignDetailAddress | null; title: string | null; open: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()

function onChange(value: boolean): void {
  emit('update:open', value)
}
</script>

<template>
  <InspectorDrawer :model-value="open" :title="title ?? t('evidence.title')" wide @update:model-value="onChange">
    <UsageEvidencePanel :address="address" :active="open" />
  </InspectorDrawer>
</template>
