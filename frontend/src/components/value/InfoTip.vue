<script setup lang="ts">
// Small circular "!" badge whose explanation text is shown in a tooltip on hover or keyboard focus.
defineProps<{ text: string }>()
</script>

<template>
  <el-tooltip :content="text" placement="top" :trigger="['hover', 'focus']" :popper-style="{ maxWidth: '320px', lineHeight: '1.5' }">
    <span class="infotip" tabindex="0" role="note" :aria-label="text">!</span>
  </el-tooltip>
</template>

<style scoped>
.infotip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 14px;
  height: 14px;
  border: 1px solid currentColor;
  border-radius: 50%;
  color: var(--yfn-text-muted);
  font-size: 10px;
  font-weight: var(--yfn-fw-semibold);
  line-height: 1;
  cursor: default;
  vertical-align: middle;
}

.infotip:focus-visible {
  outline: 2px solid var(--yfn-brand-500);
  outline-offset: 1px;
}
</style>
