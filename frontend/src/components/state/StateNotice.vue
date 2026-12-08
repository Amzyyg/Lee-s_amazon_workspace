<script setup lang="ts">
// Compact record-state notice (block or inline banner). Preserves every error, invalid, partial, stale, empty, and unavailable signal.
import type { NoticeKind } from './notice'

withDefaults(
  defineProps<{
    kind: NoticeKind
    title: string
    detail?: string | null
    items?: string[]
    variant?: 'block' | 'banner'
  }>(),
  { detail: null, items: () => [], variant: 'block' },
)
</script>

<template>
  <div
    class="notice"
    :class="[`notice--${kind}`, `notice--${variant}`]"
    :role="kind === 'error' ? 'alert' : 'status'"
  >
    <span class="notice__glyph" aria-hidden="true">{{ kind === 'error' || kind === 'invalid' ? '!' : kind === 'empty' ? '—' : 'i' }}</span>
    <div class="notice__body">
      <p class="notice__title">{{ title }}</p>
      <p v-if="detail" class="notice__detail">{{ detail }}</p>
      <ul v-if="items.length > 0" class="notice__items">
        <li v-for="(item, index) in items" :key="index">{{ item }}</li>
      </ul>
    </div>
    <div v-if="$slots.actions" class="notice__actions">
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
.notice {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--yfn-border);
  border-left-width: 3px;
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.notice--block {
  padding: 9px 12px;
  min-height: 46px;
}

.notice--banner {
  padding: 6px 10px;
}

.notice__glyph {
  display: inline-flex;
  flex: 0 0 18px;
  align-items: center;
  justify-content: center;
  height: 18px;
  border-radius: 3px;
  font-weight: var(--yfn-fw-bold);
  font-size: 11px;
  background: var(--yfn-surface-sunken);
  color: var(--yfn-text-secondary);
}

.notice__body {
  min-width: 0;
  flex: 1 1 auto;
}

.notice__title {
  margin: 0;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.notice__detail {
  margin: 1px 0 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
  overflow-wrap: anywhere;
}

.notice__items {
  margin: 3px 0 0;
  padding-left: 16px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.notice__actions {
  display: flex;
  gap: 6px;
  flex: 0 0 auto;
  flex-wrap: wrap;
}

.notice--error {
  border-color: var(--yfn-danger-border);
  border-left-color: var(--yfn-danger-600);
  background: var(--yfn-danger-50);
}

.notice--error .notice__title {
  color: var(--yfn-danger-600);
}

.notice--error .notice__glyph,
.notice--invalid .notice__glyph {
  background: var(--yfn-danger-600);
  color: var(--yfn-text-inverse);
}

.notice--invalid {
  border-color: var(--yfn-danger-border);
  border-left-color: var(--yfn-danger-600);
  background: var(--yfn-danger-50);
}

.notice--unavailable {
  border-style: dashed;
  border-color: var(--yfn-border-strong);
  background: var(--yfn-surface-subtle);
  box-shadow: none;
}

.notice--partial,
.notice--stale {
  border-color: var(--yfn-warning-border);
  border-left-color: var(--yfn-warning-600);
  background: var(--yfn-warning-50);
}

.notice--partial .notice__glyph,
.notice--stale .notice__glyph {
  background: var(--yfn-warning-600);
  color: var(--yfn-text-inverse);
}

.notice--info {
  border-color: var(--yfn-info-border);
  border-left-color: var(--yfn-info-600);
  background: var(--yfn-info-50);
}

.notice--empty {
  background: var(--yfn-surface-subtle);
  box-shadow: none;
}

.notice--empty .notice__glyph {
  background: var(--yfn-surface-panel);
  border: 1px dashed var(--yfn-border-strong);
}

@media (max-width: 767px) {
  .notice {
    flex-wrap: wrap;
  }
  .notice__actions {
    width: 100%;
  }
}
</style>
