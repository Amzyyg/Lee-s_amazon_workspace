<script setup lang="ts">
// Single-row precision workspace header (44px):
// - Rail collapse/drawer toggle, accessible brand link, compact domain/page breadcrumb,
//   floating visited-page pills, #topbar-page-tools Teleport slot, CollectionStatusPill, and SessionControl.
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '../../i18n'
import { useShellStore } from '../../stores/shell'
import SessionControl from '../auth/SessionControl.vue'
import CollectionStatusPill from './CollectionStatusPill.vue'
import { groupOfNavRoute, itemOfNavRoute, navRouteOf } from './navGroups'

const props = defineProps<{
  mobile: boolean
  collapsed: boolean
  navOpen: boolean
  /** id of the desktop rail the toggle controls */
  controls?: string
}>()
const emit = defineEmits<{ toggle: [] }>()

const route = useRoute()
const shell = useShellStore()

const navRoute = computed(() => navRouteOf(typeof route.name === 'string' ? route.name : null, route.meta.navRoute))
const group = computed(() => groupOfNavRoute(navRoute.value, undefined, shell.navGroupKey))
const item = computed(() => itemOfNavRoute(navRoute.value))
const isDetail = computed(() => route.meta.navRoute !== undefined)
const title = computed(() => (route.meta.titleKey ? t(route.meta.titleKey) : null))

const toggleLabel = computed(() => (props.mobile ? t('shell.openNav') : props.collapsed ? t('shell.expandNav') : t('shell.collapseNav')))
const expanded = computed(() => (props.mobile ? props.navOpen : !props.collapsed))
</script>

<template>
  <header class="topbar">
    <div class="topbar__strip">
      <button
        type="button"
        class="topbar__toggle"
        :aria-label="toggleLabel"
        :title="toggleLabel"
        :aria-expanded="expanded"
        :aria-controls="mobile ? undefined : controls"
        @click="emit('toggle')"
      >
        <svg
          v-if="!mobile"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <line x1="9" y1="4" x2="9" y2="20" />
        </svg>
        <span v-else class="topbar__burger" aria-hidden="true" />
      </button>
      <RouterLink class="topbar__brand" :to="{ name: 'adv-campaigns' }">{{ t('app.name') }}</RouterLink>
      <nav class="topbar__context" :aria-label="t('shell.breadcrumb')">
        <template v-if="group && !group.standalone">
          <span class="topbar__group">{{ t(group.labelKey) }}</span>
          <span class="topbar__sep" aria-hidden="true">/</span>
        </template>
        <template v-if="item">
          <RouterLink v-if="isDetail" :to="{ name: item.routeName }" class="topbar__parent">{{ t(item.labelKey) }}</RouterLink>
          <span v-else class="topbar__current" aria-current="page">{{ t(item.labelKey) }}</span>
        </template>
        <template v-if="isDetail && title">
          <span class="topbar__sep" aria-hidden="true">/</span>
          <span class="topbar__current" aria-current="page">{{ title }}</span>
        </template>
        <span v-if="!item && title" class="topbar__current" aria-current="page">{{ title }}</span>
      </nav>
      <div class="topbar__tabs"><slot name="tabs" /></div>
      <div id="topbar-page-tools" class="topbar__tools" />
      <CollectionStatusPill />
      <SessionControl variant="shell" />
    </div>
  </header>
</template>

<style scoped>
.topbar {
  display: flex;
  min-width: 0;
  height: var(--yfn-topbar-h);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border);
}

.topbar__strip {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  height: 100%;
  min-width: 0;
  padding: 0 12px;
  color: var(--yfn-text-secondary);
}

.topbar__toggle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.topbar__toggle:hover {
  background: var(--yfn-gray-75);
  border-color: var(--yfn-border-strong);
  color: var(--yfn-text-primary);
}

.topbar__toggle:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.topbar__burger,
.topbar__burger::before,
.topbar__burger::after {
  display: block;
  width: 14px;
  height: 1.5px;
  background: currentColor;
}

.topbar__burger {
  position: relative;
}

.topbar__burger::before,
.topbar__burger::after {
  content: '';
  position: absolute;
  left: 0;
}

.topbar__burger::before {
  top: -4px;
}

.topbar__burger::after {
  top: 4px;
}

.topbar__brand {
  flex: none;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.topbar__brand:hover {
  color: var(--yfn-brand-600);
  text-decoration: none;
}

.topbar__brand:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
  border-radius: var(--yfn-radius-sm);
}

@media (min-width: 1024px) {
  .topbar__brand {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
}

.topbar__context {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 240px;
  padding-right: 10px;
  border-right: 1px solid var(--yfn-border-subtle);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.topbar__group {
  flex: none;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-muted);
}

.topbar__sep {
  flex: none;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-gray-400);
}

.topbar__parent {
  flex: 0 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-medium);
  text-decoration: none;
  transition: var(--yfn-transition-colors);
}

.topbar__parent:hover {
  color: var(--yfn-brand-600);
  text-decoration: none;
}

.topbar__parent:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
  border-radius: var(--yfn-radius-sm);
}

.topbar__current {
  color: var(--yfn-text-primary);
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  overflow: hidden;
  text-overflow: ellipsis;
}

.topbar__tabs {
  display: flex;
  flex: 1 1 0;
  align-self: stretch;
  min-width: 0;
}

.topbar__tabs > :deep(*) {
  flex: 0 1 auto;
  min-width: 0;
}

.topbar :deep(.pill) {
  flex: none;
}

.topbar__tools {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  justify-content: flex-end;
  min-width: 0;
}

.topbar__tools:empty {
  display: none;
}

.topbar__tools :deep(.ov-jump) {
  display: flex;
  flex-wrap: nowrap;
  gap: 3px;
  padding: 0;
  overflow-x: auto;
}

.topbar__tools :deep(.ov-jump__item) {
  flex: none;
  padding: 2px 8px;
  font-size: var(--yfn-fs-xs);
  border-color: transparent;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  white-space: nowrap;
}

.topbar__tools :deep(.ov-jump__item:hover) {
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
}

@media (max-width: 1023px) {
  .topbar__group,
  .topbar__group + .topbar__sep {
    display: none;
  }
}

@media (max-width: 639px) {
  .topbar__strip {
    gap: 6px;
    padding: 0 8px;
  }
  .topbar__brand {
    display: none;
  }
  .topbar__context {
    max-width: 112px;
    padding-right: 6px;
  }
}
</style>
