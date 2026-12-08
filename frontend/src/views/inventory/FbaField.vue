<script setup lang="ts">
// One filter field in the dense FBA bar: the label sits inline before the control. An unavailable reason or a
// static hint is a focusable marker (tooltip plus screen-reader text), never a paragraph above the table.
import { computed, useId } from 'vue'

const props = withDefaults(
  defineProps<{
    label: string
    /** Source unavailable: rendered as a warning marker. */
    reason?: string | null
    /** Static explanation, rendered as an info marker when no reason exists. */
    hint?: string | null
    /** Width of the inner control in pixels; omitted for controls that size themselves. */
    width?: number
    /** The slot holds several controls (radio group, date range), so the label names the group instead of one input. */
    groupLabel?: boolean
  }>(),
  { reason: null, hint: null, width: undefined, groupLabel: false },
)

const uid = useId()
const id = `${uid}-c`
const labelId = `${uid}-l`

const note = computed(() => props.reason ?? props.hint)
</script>

<template>
  <div class="fb-f" :class="{ 'fb-f--group': groupLabel }" :style="width !== undefined ? { '--fb-w': `${width}px` } : undefined">
    <span v-if="groupLabel" :id="labelId" class="fb-f__l">{{ label }}</span>
    <label v-else class="fb-f__l" :for="id">{{ label }}</label>
    <slot :id="id" :label-id="labelId" />
    <el-tooltip v-if="note" :content="note" placement="bottom">
      <span :class="['fb-f__why', { 'fb-f__why--info': !reason }]" tabindex="0" role="note">
        <span aria-hidden="true">{{ reason ? '!' : 'i' }}</span>
        <span class="yfn-sr-only">{{ note }}</span>
      </span>
    </el-tooltip>
  </div>
</template>
