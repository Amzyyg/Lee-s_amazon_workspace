<script setup lang="ts">
// Placeholder module (DESIGN.md 5): only an unavailable notice with the server reason. No table, zero or skeleton.
import StateNotice from '../../components/state/StateNotice.vue'
import { t } from '../../i18n'
import type { ModuleInfo } from '../../types/operations'

defineProps<{ module: ModuleInfo }>()
</script>

<template>
  <StateNotice
    kind="unavailable"
    :title="t('ops.placeholder.title', { module: module.label })"
    :detail="module.unavailableReason ?? t('ops.placeholder.fallback')"
  />
</template>
