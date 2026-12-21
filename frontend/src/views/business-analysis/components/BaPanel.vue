<script setup lang="ts">
defineProps<{
  title: string
  note?: string
}>()
</script>

<template>
  <section class="yfn-panel">
    <div class="yfn-panel-head">
      <div class="yfn-panel-title-group">
        <h3 class="yfn-panel-title">{{ title }}</h3>
        <span v-if="note" class="yfn-note">{{ note }}</span>
      </div>
      <div v-if="$slots.actions" class="yfn-panel-actions">
        <slot name="actions" />
      </div>
    </div>
    <div class="yfn-panel-body">
      <slot />
    </div>
  </section>
</template>
