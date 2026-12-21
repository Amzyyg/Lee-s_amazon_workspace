<script setup lang="ts">
// Dim Slate primary navigation dock & mobile disclosure tree.
// - Desktop (`variant !== 'tree'`): 58px "icon + 2-character label" dock aligned to the 6 existing groups (compacting to
//   46px icon-only when `collapsed`), opening that group's entries (nested subgroups + dynamic operationsProjects) in an
//   elevated flyout beside the dock (click pins/toggles, hover previews, Escape / outside click / navigation closes).
// - Mobile drawer & explicit section tree (`variant === 'tree'`): inline disclosure tree with search and status footer.
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { useRoute } from 'vue-router'
import { NAVIGATION, isNavSubgroup, type NavEntry, type NavGroup } from '../../config/navigation'
import { t, type MessageKey } from '../../i18n'
import { useCollectionStore } from '../../stores/collection'
import { useOperationsProjects } from '../../stores/operationsProjects'
import { useShellStore } from '../../stores/shell'
import NavGroupEntries from './NavGroupEntries.vue'
import { groupOfNavRoute, itemOfNavRoute, navRouteOf } from './navGroups'

const SHORT_GROUP_KEYS: Partial<Record<MessageKey, MessageKey>> = {
  'nav.group.overview': 'nav.short.overview',
  'nav.group.operations': 'nav.short.operations',
  'nav.group.goals': 'nav.short.goals',
  'nav.group.catalog': 'nav.short.catalog',
  'nav.group.tools': 'nav.short.tools',
  'nav.group.settings': 'nav.short.settings',
}

const props = defineProps<{ collapsed: boolean; groupKey?: string | null; variant?: 'bar' | 'tree' }>()
const emit = defineEmits<{ navigate: [] }>()
const groups = computed(() => (props.groupKey ? NAVIGATION.filter((group) => group.labelKey === props.groupKey) : NAVIGATION))
const navLabel = computed(() => {
  const only = props.groupKey && groups.value.length === 1 ? groups.value[0] : undefined
  return only ? t(only.labelKey) : t('shell.navigation')
})
const isBar = computed(() => props.variant !== 'tree')
const shortGroupLabel = (group: NavGroup): string => t(SHORT_GROUP_KEYS[group.labelKey] ?? group.labelKey)
const showChrome = computed(() => !props.groupKey)
const navId = useId()
const route = useRoute()
const shell = useShellStore()
const collection = useCollectionStore()
const navRoute = computed(() => navRouteOf(typeof route.name === 'string' ? route.name : null, route.meta.navRoute))
const activeGroup = computed(() => groupOfNavRoute(navRoute.value, undefined, shell.navGroupKey))
const activeItem = computed(() => itemOfNavRoute(navRoute.value))
const operations = useOperationsProjects()
const root = ref<HTMLElement | null>(null)
const flyoutKey = ref<string | null>(null)
const pinned = ref(false)
const keyword = ref('')
let listening = false

const query = computed(() => keyword.value.trim().toLowerCase())

function entryMatches(entry: NavEntry, q: string): boolean {
  if (isNavSubgroup(entry)) {
    if (t(entry.labelKey).toLowerCase().includes(q)) return true
    return entry.items.some((item) => t(item.labelKey).toLowerCase().includes(q))
  }
  if (t(entry.labelKey).toLowerCase().includes(q)) return true
  if (entry.children === 'operationsProjects') {
    return operations.projects.some((p) => p.name.toLowerCase().includes(q))
  }
  return false
}

const visibleGroups = computed(() => {
  const q = query.value
  if (!q) return groups.value
  return groups.value.filter(
    (group) =>
      t(group.labelKey).toLowerCase().includes(q) ||
      group.entries.some((entry) => entryMatches(entry, q)),
  )
})

function syncPointerListener(enable: boolean): void {
  if (typeof document === 'undefined' || enable === listening) return
  if (enable) {
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onDocKeydown)
  } else {
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onDocKeydown)
  }
  listening = enable
}

onMounted(() => {
  void operations.ensureLoaded()
  syncPointerListener(isBar.value)
})

onBeforeUnmount(() => {
  syncPointerListener(false)
})

watch(isBar, (bar) => {
  syncPointerListener(bar)
  if (!bar) closeFlyout()
})

watch([navRoute, () => activeGroup.value?.labelKey], () => {
  const group = activeGroup.value
  if (!group) return
  shell.expandedNavKeys[group.labelKey] = true
  shell.navGroupKey = group.labelKey
  for (const entry of group.entries) {
    if (isNavSubgroup(entry) && entry.items.some((item) => item.routeName === navRoute.value)) {
      shell.expandedNavKeys[entry.labelKey] = true
    }
  }
  if (navRoute.value === 'operations') shell.expandedNavKeys.operationsProjects = true
}, { immediate: true })

const footerDotKind = computed<'ok' | 'loading' | 'error'>(() => {
  const kind = collection.summary.kind
  if (kind === 'error') return 'error'
  if (kind === 'active' || kind === 'backfill' || kind === 'checking') return 'loading'
  return 'ok'
})

const footerText = computed(() => {
  const grp = activeGroup.value ? t(activeGroup.value.labelKey) : null
  const itm = activeItem.value ? t(activeItem.value.labelKey) : (route.meta.titleKey ? t(route.meta.titleKey) : null)
  if (grp && itm && grp !== itm) return `${grp} · ${itm}`
  return itm ?? grp ?? t('app.name')
})

function isOpen(key: string): boolean {
  return shell.expandedNavKeys[key] === true
}

function toggle(key: string): void {
  shell.expandedNavKeys[key] = !isOpen(key)
}

function navigate(group: NavGroup): void {
  shell.navGroupKey = group.labelKey
  closeFlyout()
  emit('navigate')
}

function panelId(key: string): string {
  return `${navId}-${key}`
}

function onGroupClick(group: NavGroup): void {
  if (flyoutKey.value === group.labelKey && pinned.value) {
    closeFlyout()
    return
  }
  flyoutKey.value = group.labelKey
  pinned.value = true
}

function onGroupHover(group: NavGroup): void {
  if (!pinned.value) flyoutKey.value = group.labelKey
}

function onLeave(): void {
  if (!pinned.value) flyoutKey.value = null
}

function closeFlyout(): void {
  flyoutKey.value = null
  pinned.value = false
}

function onEscape(): void {
  if (flyoutKey.value === null) return
  const button = root.value?.querySelector<HTMLElement>('.nbar__group[aria-expanded="true"]')
  closeFlyout()
  button?.focus()
}

function onPointerDown(event: PointerEvent): void {
  if (flyoutKey.value !== null && !root.value?.contains(event.target as Node)) closeFlyout()
}

function onDocKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && flyoutKey.value !== null) {
    event.preventDefault()
    onEscape()
  }
}
</script>

<template>
  <nav
    v-if="isBar"
    ref="root"
    class="nbar"
    :class="{ 'nbar--compact': collapsed }"
    :aria-label="navLabel"
    @mouseleave="onLeave"
    @keydown.esc="onEscape"
  >
    <div v-if="showChrome" class="nbar__head" aria-hidden="true">
      <span class="rail__brand-mark">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="8" height="8" rx="1.5" />
          <rect x="13" y="3" width="8" height="5" rx="1.5" />
          <rect x="13" y="11" width="8" height="10" rx="1.5" />
          <rect x="3" y="14" width="8" height="7" rx="1.5" />
        </svg>
      </span>
    </div>
    <ul class="nbar__groups">
      <li v-for="group in groups" :key="group.labelKey" class="nbar__item">
        <button
          type="button"
          class="nbar__group"
          :class="{
            'nbar__group--active': activeGroup?.labelKey === group.labelKey,
            'nbar__group--open': flyoutKey === group.labelKey,
          }"
          :title="t(group.labelKey)"
          :aria-expanded="flyoutKey === group.labelKey"
          :aria-controls="panelId(group.labelKey)"
          @click="onGroupClick(group)"
          @mouseenter="onGroupHover(group)"
        >
          <span class="nbar__icon" aria-hidden="true"><component :is="group.icon" /></span>
          <span class="nbar__label" :class="{ 'yfn-sr-only': collapsed }">{{ shortGroupLabel(group) }}</span>
        </button>
        <div
          v-show="flyoutKey === group.labelKey"
          :id="panelId(group.labelKey)"
          class="nbar__flyout"
          role="group"
          :aria-label="t(group.labelKey)"
        >
          <div class="nbar__flyout-title">
            <span class="nbar__flyout-icon" aria-hidden="true"><component :is="group.icon" /></span>
            <span>{{ t(group.labelKey) }}</span>
          </div>
          <NavGroupEntries :group="group" flat :id-prefix="navId" @navigate="navigate(group)" />
        </div>
      </li>
    </ul>
    <div v-if="showChrome" class="nbar__foot" :title="footerText">
      <span class="rail__dot" :class="`rail__dot--${footerDotKind}`" aria-hidden="true" />
    </div>
  </nav>
  <nav v-else ref="root" class="rail" :aria-label="navLabel">
    <div v-if="showChrome" class="rail__head">
      <div class="rail__brand">
        <span class="rail__brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="8" height="8" rx="1.5" />
            <rect x="13" y="3" width="8" height="5" rx="1.5" />
            <rect x="13" y="11" width="8" height="10" rx="1.5" />
            <rect x="3" y="14" width="8" height="7" rx="1.5" />
          </svg>
        </span>
        <strong class="rail__brand-title">{{ t('app.name') }}</strong>
      </div>
    </div>
    <div v-if="showChrome" class="rail__search">
      <label class="rail__search-box">
        <svg class="rail__search-ico" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          v-model="keyword"
          type="search"
          class="rail__search-input"
          placeholder="快速定位板块…"
          aria-label="快速定位板块"
        />
        <button v-if="keyword" type="button" class="rail__search-clear" aria-label="清空" @click="keyword = ''">×</button>
      </label>
    </div>
    <div class="rail__scroll">
      <div v-for="group in visibleGroups" :key="group.labelKey" class="rail__group" role="group" :aria-label="t(group.labelKey)">
        <button
          type="button"
          class="rail__group-label"
          :class="{ 'rail__group-label--active': activeGroup?.labelKey === group.labelKey }"
          :title="t(group.labelKey)"
          :aria-expanded="Boolean(query) || isOpen(group.labelKey)"
          :aria-controls="panelId(group.labelKey)"
          @click="toggle(group.labelKey)"
        >
          <span class="rail__heading-icon" aria-hidden="true"><component :is="group.icon" /></span>
          <span class="rail__heading-text">{{ t(group.labelKey) }}</span>
          <span class="rail__chevron" :class="{ 'rail__chevron--open': Boolean(query) || isOpen(group.labelKey) }" aria-hidden="true" />
        </button>
        <div v-show="Boolean(query) || isOpen(group.labelKey)" :id="panelId(group.labelKey)" class="rail__entries">
          <NavGroupEntries :group="group" :id-prefix="navId" :filter-text="query" @navigate="navigate(group)" />
        </div>
      </div>
      <p v-if="query && visibleGroups.length === 0" class="rail__empty">无匹配板块</p>
    </div>
    <div v-if="showChrome" class="rail__footer" :title="footerText">
      <span class="rail__dot" :class="`rail__dot--${footerDotKind}`" aria-hidden="true" />
      <span class="rail__footer-text">{{ footerText }}</span>
    </div>
  </nav>
</template>

<style scoped>
/* ---- Shared Brand Mark & Status Dot ---- */
.rail__brand-mark {
  width: 34px;
  height: 26px;
  min-width: 34px;
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-nav-emblem-bg);
  box-shadow: var(--yfn-nav-emblem-ring);
  color: var(--yfn-nav-emblem-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  user-select: none;
}

.rail__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  display: inline-block;
}

.rail__dot--ok {
  background: var(--yfn-dot-ok);
  box-shadow: var(--yfn-dot-ok-ring);
}

.rail__dot--loading {
  background: var(--yfn-dot-warn);
  box-shadow: var(--yfn-dot-warn-ring);
}

.rail__dot--error {
  background: var(--yfn-dot-err);
  box-shadow: var(--yfn-dot-err-ring);
}

/* ---- Collapsed Desktop Icon Rail + Floating Dark Flyout ---- */
.nbar {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--yfn-nav-bg);
  color: var(--yfn-rail-text);
  border-right: 1px solid var(--yfn-rail-border);
  user-select: none;
}

.nbar__head {
  height: var(--yfn-topbar-h);
  min-height: var(--yfn-topbar-h);
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--yfn-nav-bg);
  border-bottom: 1px solid var(--yfn-nav-divider);
}

.nbar--compact .rail__brand-mark {
  width: 28px;
  min-width: 28px;
}

.nbar__groups {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 8px 5px;
  list-style: none;
  overflow: visible;
}

.nbar__item {
  width: 100%;
  display: flex;
  justify-content: center;
}

.nbar__group {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 46px;
  min-height: 46px;
  padding: 6px 2px 5px;
  border: 1px solid transparent;
  border-radius: var(--yfn-radius-panel);
  background: transparent;
  color: var(--yfn-rail-text);
  font: inherit;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.nbar--compact .nbar__group {
  width: 36px;
  min-height: 38px;
  padding: 6px 0;
}

.nbar__group:hover,
.nbar__group--open {
  background: var(--yfn-nav-item-hover);
  color: var(--yfn-rail-strong);
}

.nbar__group:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: -2px;
}

.nbar__group--active,
.nbar__group--active:hover {
  background: var(--yfn-nav-item-active);
  border-color: var(--yfn-nav-item-active-border);
  color: var(--yfn-rail-active-text);
  box-shadow: var(--yfn-rail-active-shadow);
}

.nbar__group--active .nbar__label {
  font-weight: var(--yfn-fw-bold);
}

.nbar__group--active::before {
  content: '';
  position: absolute;
  left: -6px;
  top: 9px;
  bottom: 9px;
  width: 3px;
  border-radius: 0 var(--yfn-radius-sm) var(--yfn-radius-sm) 0;
  background: var(--yfn-nav-accent-bar);
}

.nbar__icon {
  display: inline-flex;
  font-size: 16px;
}

.nbar__icon :deep(svg) {
  width: 1em;
  height: 1em;
}

.nbar__label {
  max-width: 100%;
  padding: 0 1px;
  font-size: 10.5px;
  font-weight: var(--yfn-fw-semibold);
  line-height: 1.15;
  text-align: center;
  white-space: nowrap;
}

.nbar__flyout {
  position: absolute;
  top: 6px;
  bottom: 6px;
  left: calc(100% + 6px);
  z-index: 5;
  width: var(--yfn-flyout-w);
  padding: 10px 8px 14px;
  overflow-x: hidden;
  overflow-y: auto;
  background: var(--yfn-nav-flyout-bg);
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-nav-flyout-shadow);
  scrollbar-color: var(--yfn-rail-thumb) transparent;
}

.nbar__flyout-title {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 8px;
  padding: 3px 8px 8px;
  border-bottom: 1px solid var(--yfn-nav-divider);
  color: var(--yfn-rail-strong);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  letter-spacing: var(--yfn-tracking-label);
}

.nbar__flyout-icon {
  display: inline-flex;
  color: var(--yfn-nav-accent-bar);
  font-size: 14px;
}

.nbar__flyout-icon :deep(svg) {
  width: 1em;
  height: 1em;
}

.nbar__foot {
  height: 32px;
  min-height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--yfn-nav-surface);
  border-top: 1px solid var(--yfn-nav-divider);
}

/* ---- Expanded Desktop Deep-Midnight Rail & Mobile Drawer Tree ---- */
.rail {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--yfn-nav-bg);
  color: var(--yfn-rail-text);
  border-right: 1px solid var(--yfn-rail-border);
  user-select: none;
}

.rail__head {
  height: var(--yfn-topbar-h);
  min-height: var(--yfn-topbar-h);
  padding: 0 12px;
  display: flex;
  align-items: center;
  background: var(--yfn-nav-surface);
  border-bottom: 1px solid var(--yfn-nav-divider);
}

.rail__brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.rail__brand-title {
  color: var(--yfn-rail-strong);
  font-size: 13.5px;
  font-weight: var(--yfn-fw-bold);
  letter-spacing: 0.04em;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rail__search {
  padding: 8px 10px 4px;
  flex: none;
}

.rail__search-box {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--yfn-radius-md);
  border: 1px solid var(--yfn-nav-card-border);
  background: var(--yfn-nav-search-bg);
  color: var(--yfn-rail-muted);
  transition: var(--yfn-transition-colors);
}

.rail__search-box:focus-within {
  border-color: var(--yfn-nav-search-focus);
  color: var(--yfn-rail-strong);
}

.rail__search-ico {
  flex: none;
}

.rail__search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--yfn-rail-strong);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  outline: none;
}

.rail__search-input::placeholder {
  color: var(--yfn-rail-muted);
}

.rail__search-input::-webkit-search-cancel-button {
  display: none;
}

.rail__search-clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  color: var(--yfn-rail-muted);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}

.rail__search-clear:hover {
  background: var(--yfn-nav-item-hover);
  color: var(--yfn-rail-strong);
}

.rail__scroll {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 6px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  scrollbar-color: var(--yfn-rail-thumb) transparent;
}

.rail__scroll::-webkit-scrollbar-thumb {
  background: var(--yfn-rail-thumb);
}

.rail__scroll::-webkit-scrollbar-thumb:hover {
  background: var(--yfn-rail-thumb-hover);
}

.rail__group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 3px;
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-nav-card);
  border: 1px solid var(--yfn-nav-card-border);
}

.rail__group-label {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: 27px;
  padding: 3px 7px;
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  color: var(--yfn-rail-muted);
  font: inherit;
  font-size: 11px;
  font-weight: var(--yfn-fw-bold);
  letter-spacing: var(--yfn-tracking-eyebrow);
  text-transform: uppercase;
  text-align: left;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.rail__group-label:hover {
  background: var(--yfn-nav-item-hover);
  color: var(--yfn-rail-strong);
}

.rail__group-label:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: -2px;
}

.rail__group-label--active {
  color: var(--yfn-rail-strong);
}

.rail__group-label--active .rail__heading-icon {
  color: var(--yfn-nav-accent-bar);
  opacity: 1;
}

.rail__heading-icon {
  display: inline-flex;
  flex: none;
  font-size: 13px;
  opacity: 0.85;
}

.rail__heading-icon :deep(svg) {
  width: 1em;
  height: 1em;
}

.rail__heading-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail__chevron {
  display: block;
  flex: 0 0 5px;
  width: 5px;
  height: 5px;
  margin: 0 2px 0 auto;
  border-right: 1.5px solid currentColor;
  border-bottom: 1.5px solid currentColor;
  transform: rotate(-45deg);
  transition: transform var(--yfn-dur-fast) var(--yfn-ease);
}

.rail__chevron--open {
  transform: rotate(45deg);
}

.rail__entries {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 2px;
}

.rail__empty {
  margin: 12px 4px;
  text-align: center;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-rail-muted);
}

.rail__footer {
  height: 32px;
  min-height: 32px;
  padding: 0 12px;
  border-top: 1px solid var(--yfn-nav-divider);
  background: var(--yfn-nav-surface);
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  color: var(--yfn-rail-muted);
}

.rail__footer-text {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
