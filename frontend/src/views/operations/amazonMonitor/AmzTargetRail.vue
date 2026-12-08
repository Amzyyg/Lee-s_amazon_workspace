<script setup lang="ts">
// Compact target rail of the shop / ASIN desks (about half the width of an old card). One entry per target with its human
// name and source identity; disabled targets stay listed (history readable). Roving focus: Up / Down / Home / End move,
// Enter / Space (native click) selects. A small filter appears only when the list is long.
import { computed, ref } from 'vue'
import { t } from '../../../i18n'
import type { AmzTarget } from '../../../types/amazonMonitor'
import { targetName } from './amazonMonitorModel'

const props = defineProps<{ targets: AmzTarget[]; selectedId: string | null; kind: 'shop' | 'asin'; label: string }>()
const emit = defineEmits<{ choose: [id: string]; all: [] }>()

const filter = ref('')
const FILTER_FROM = 9
const shown = computed(() => {
  const needle = filter.value.trim().toLowerCase()
  if (needle === '') return props.targets
  return props.targets.filter((target) =>
    [target.name, target.sellerId ?? '', target.asin ?? '', target.site].some((value) => value.toLowerCase().includes(needle)),
  )
})
const identity = (target: AmzTarget): string => (props.kind === 'shop' ? target.sellerId ?? '' : target.asin ?? '')
function isTabStop(id: string, index: number): boolean {
  return shown.value.some((target) => target.id === props.selectedId) ? id === props.selectedId : index === 0
}
function onKey(event: KeyboardEvent, index: number): void {
  const last = shown.value.length - 1
  const next = event.key === 'ArrowDown' ? Math.min(last, index + 1) : event.key === 'ArrowUp' ? Math.max(0, index - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1
  if (next < 0) return
  event.preventDefault()
  const list = (event.currentTarget as HTMLElement | null)?.closest('ul')
  list?.querySelectorAll<HTMLButtonElement>('[data-amz-target]')[next]?.focus()
}
</script>

<template>
  <nav class="rail" :aria-label="label">
    <p class="rail__head">
      <span>{{ label }}</span>
      <span class="rail__count">{{ targets.length }}</span>
    </p>
    <input
      v-if="targets.length >= FILTER_FROM"
      :value="filter"
      class="rail__filter"
      type="search"
      :placeholder="t('amz.rail.filter')"
      :aria-label="t('amz.rail.filterLabel', { kind: label })"
      @input="filter = ($event.target as HTMLInputElement).value"
    />
    <button v-if="kind === 'shop'" type="button" class="rail__item" :class="{ 'rail__item--on': selectedId === null }" :aria-current="selectedId === null ? 'true' : undefined" data-amz="all-shops" @click="emit('all')">{{ t('amz.shop.all') }}</button>
    <ul class="rail__list">
      <li v-for="(target, index) in shown" :key="target.id">
        <button
          type="button"
          class="rail__item"
          :class="{ 'rail__item--on': target.id === selectedId, 'rail__item--off': !target.enabled }"
          :data-amz-target="target.id"
          :aria-current="target.id === selectedId ? 'true' : undefined"
          :tabindex="isTabStop(target.id, index) ? 0 : -1"
          :title="`${targetName(target)} · ${target.site}${identity(target) ? ` · ${identity(target)}` : ''}`"
          @click="emit('choose', target.id)"
          @keydown="onKey($event, index)"
        >
          <span class="rail__name">{{ targetName(target) }}</span>
          <span class="rail__sub">
            <span v-if="kind === 'asin' && identity(target) && identity(target) !== targetName(target)" class="rail__id">{{ identity(target) }}</span>
            <span class="rail__site">{{ target.site }}</span>
          </span>
          <span v-if="!target.enabled" class="rail__paused" :title="t('amz.target.disabledNote')">
            <span aria-hidden="true">Ⅱ</span><span class="yfn-sr-only">{{ t('amz.target.disabledNote') }}</span>
          </span>
        </button>
      </li>
      <li v-if="shown.length === 0" class="rail__none">{{ t('amz.rail.noMatch') }}</li>
    </ul>
  </nav>
</template>

<style scoped>
.rail { position: sticky; top: 8px; display: flex; flex-direction: column; gap: 4px; width: 100%; min-width: 0; max-height: calc(100vh - 112px); padding: 0 0 6px; background: var(--yfn-surface-panel); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); overflow: hidden; }
.rail__head { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin: 0; padding: 6px 8px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); color: var(--yfn-text-primary); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); }
.rail__head > span:first-child { display: inline-flex; align-items: center; gap: 5px; }
.rail__head > span:first-child::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--yfn-brand-600); }
.rail__count { padding: 0 5px; height: 17px; line-height: 17px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-secondary); font-size: 11px; font-variant-numeric: tabular-nums; }
.rail__filter { width: calc(100% - 12px); min-width: 0; height: 24px; margin: 2px 6px 0; padding: 0 6px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: 11px; }
.rail__filter:focus-visible { outline: none; border-color: var(--yfn-brand-500); box-shadow: var(--yfn-brand-focus-glow); }
.rail > .rail__item { width: calc(100% - 8px); margin: 0 4px; }
.rail__list { display: flex; flex-direction: column; gap: 1px; min-height: 0; margin: 0; padding: 0 4px; overflow-y: auto; list-style: none; scrollbar-width: thin; }
.rail__item { position: relative; display: flex; flex-direction: column; gap: 1px; width: 100%; padding: 5px 8px; border: 0; border-radius: var(--yfn-radius-sm); background: transparent; color: var(--yfn-text-body); font: inherit; text-align: left; cursor: pointer; transition: background-color 0.12s ease, color 0.12s ease; }
.rail__item:hover { background: var(--yfn-table-row-hover); color: var(--yfn-text-primary); }
.rail__item:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring-inset); }
.rail__item--on { background: var(--yfn-brand-50); color: var(--yfn-brand-700); box-shadow: inset 3px 0 0 var(--yfn-brand-600); }
.rail__item--on:hover { background: var(--yfn-brand-50); color: var(--yfn-brand-700); }
.rail__name { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); line-height: 1.3; overflow-wrap: anywhere; }
.rail__sub { display: flex; flex-direction: column; min-width: 0; color: var(--yfn-text-muted); font-size: 10.5px; line-height: 1.3; }
.rail__item--on .rail__sub { color: var(--yfn-brand-600); }
.rail__id { overflow: hidden; font-family: var(--yfn-font-table-mono); text-overflow: ellipsis; white-space: nowrap; }
.rail__site { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rail__item--off .rail__name { color: var(--yfn-text-muted); }
.rail__item--on.rail__item--off .rail__name { color: var(--yfn-brand-700); }
.rail__paused { position: absolute; top: 4px; right: 5px; color: var(--yfn-warning-600); font-size: 9px; font-weight: 700; }
.rail__none { padding: 6px; color: var(--yfn-text-muted); font-size: 11px; }
@media (prefers-reduced-motion: reduce) { .rail__item { transition: none; } }
@media (max-width: 900px) {
  .rail { position: static; max-height: none; }
  .rail__list { flex-direction: row; overflow-x: auto; overflow-y: hidden; padding: 2px 6px; }
  .rail__list > li { flex: 0 0 140px; }
}
</style>
