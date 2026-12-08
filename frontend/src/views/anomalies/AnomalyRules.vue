<script setup lang="ts">
// Triggered rule codes of a row (one identity/window can match several). Unknown codes stay visible as the raw code.
import TagBadge from '../../components/value/TagBadge.vue'
import { ruleLabel, ruleTone } from './anomalyFormat'
import './anomalies.css'

defineProps<{ codes: string[] }>()
</script>

<template>
  <span class="an-tags">
    <TagBadge v-for="code in codes" :key="code" :label="ruleLabel(code)" :tone="ruleTone(code)" :title="code" />
  </span>
</template>
