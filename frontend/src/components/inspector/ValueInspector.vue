<script setup lang="ts">
// Full-value inspection: state, length, JSON pretty view, full copy. Never truncated.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { PreviewCell } from '../../types/data'
import CopyButton from '../value/CopyButton.vue'
import ValueText from '../value/ValueText.vue'

const props = defineProps<{ fieldName: string; fieldLabel?: string | null; cell: PreviewCell }>()

const pretty = computed<string | null>(() => {
  const value = props.cell.fullValue
  if (!props.cell.isJson || value === null) return null
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return null
  }
})

const stateLabel = computed(() => t(`valueState.${props.cell.valueState}`))
</script>

<template>
  <section class="vi">
    <dl class="vi__meta">
      <div>
        <dt>{{ t('inspector.field') }}</dt>
        <dd class="vi__field">
          <span v-if="fieldLabel">{{ fieldLabel }}</span>
          <span class="yfn-mono" :class="{ 'vi__field-key': fieldLabel }">{{ fieldName }}</span>
        </dd>
      </div>
      <div><dt>{{ t('inspector.state') }}</dt><dd>{{ stateLabel }}</dd></div>
      <div>
        <dt>{{ t('inspector.length') }}</dt>
        <dd class="yfn-num">{{ cell.length ?? t('inspector.lengthUnknown') }}</dd>
      </div>
    </dl>
    <template v-if="cell.fullValue !== null">
      <div class="vi__actions">
        <CopyButton :text="cell.fullValue" :label="t('inspector.copyFull')" show-text />
      </div>
      <p v-if="cell.isJson && pretty === null" class="vi__warn">{{ t('inspector.jsonInvalid') }}</p>
      <h3 v-if="pretty !== null" class="yfn-section-title">{{ t('inspector.jsonView') }}</h3>
      <pre v-if="pretty !== null" class="vi__pre">{{ pretty }}</pre>
      <h3 class="yfn-section-title">{{ t('inspector.rawValue') }}</h3>
      <pre class="vi__pre">{{ cell.fullValue }}</pre>
    </template>
    <div v-else class="vi__state">
      <ValueText :state="cell.valueState" :text="cell.display" />
      <p class="yfn-muted">{{ t('inspector.noFullValue') }}</p>
    </div>
  </section>
</template>

<style scoped>
.vi {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.vi__meta {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
  padding: 9px 10px;
  background: var(--yfn-surface-subtle);
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-panel);
}

.vi__field {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.vi__field-key {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.vi__meta dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
  margin-bottom: 2px;
}

.vi__meta dd {
  margin: 0;
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.vi__pre {
  margin: 0;
  padding: 9px 10px;
  max-height: 60vh;
  overflow: auto;
  background: var(--yfn-surface-subtle);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-sm);
  white-space: pre-wrap;
  word-break: break-all;
}

.vi__warn {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-warning-600);
}
</style>
