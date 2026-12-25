<script setup lang="ts">
// Single-row precision workspace header (44px):
// - Rail collapse/drawer toggle, accessible brand link, compact domain/page breadcrumb,
//   floating visited-page pills, #topbar-page-tools Teleport slot, CollectionStatusPill, and SessionControl.
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useTheme, type ThemeMode } from '../../composables/useTheme'
import { t, type MessageKey } from '../../i18n'
import { useShellStore } from '../../stores/shell'
import SessionControl from '../auth/SessionControl.vue'
import CollectionStatusPill from './CollectionStatusPill.vue'
import { groupOfNavRoute, itemOfNavRoute, navRouteOf } from './navGroups'

const THEME_OPTIONS: ReadonlyArray<{ mode: ThemeMode; labelKey: MessageKey }> = [
  { mode: 'light', labelKey: 'shell.theme.light' },
  { mode: 'dark', labelKey: 'shell.theme.dark' },
  { mode: 'system', labelKey: 'shell.theme.system' },
]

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
const theme = useTheme()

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
      <RouterLink class="topbar__brand" to="/">{{ t('app.name') }}</RouterLink>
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
      <div class="topbar__theme" role="group" :aria-label="t('shell.theme.switch')">
        <button
          v-for="opt in THEME_OPTIONS"
          :key="opt.mode"
          type="button"
          class="topbar__theme-btn"
          :class="{ 'is-on': theme.mode.value === opt.mode }"
          :aria-pressed="theme.mode.value === opt.mode"
          :aria-label="t(opt.labelKey)"
          :title="t(opt.labelKey)"
          :data-theme-mode="opt.mode"
          @click="theme.setMode(opt.mode)"
        >
          <span class="topbar__theme-icon" aria-hidden="true">
            <svg v-if="opt.mode === 'light'" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
            <svg v-else-if="opt.mode === 'dark'" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79z" />
            </svg>
            <svg v-else width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
            </svg>
          </span>
          <span class="topbar__theme-label">{{ t(opt.labelKey) }}</span>
        </button>
      </div>
      <CollectionStatusPill />
      <RouterLink
        class="topbar__agent"
        :to="{ name: 'agent-console' }"
        title="打开 Agent 经营台"
        data-nav="agent-console"
      >
        <svg
          class="topbar__agent-icon"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <span class="topbar__agent-label">Agent 经营台</span>
      </RouterLink>
      <SessionControl variant="shell" />
    </div>
  </header>
</template>

<style scoped>
.topbar {
  display: flex;
  min-width: 0;
  min-height: var(--yfn-topbar-h);
  background: var(--yfn-surface-panel);
  border-bottom: 1px solid var(--yfn-border);
}

.topbar__strip {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 7px;
  min-height: var(--yfn-topbar-h);
  min-width: 0;
  padding: 0 12px 0 8px;
  color: var(--yfn-text-secondary);
}

.topbar__toggle {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-sunken);
  color: var(--yfn-text-secondary);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.topbar__toggle:hover {
  background: var(--yfn-surface-panel);
  border-color: var(--yfn-border-strong);
  color: var(--yfn-text-primary);
}

.topbar__toggle:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: 1px;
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
  color: var(--yfn-text-primary);
  white-space: nowrap;
}

.topbar__brand:hover {
  color: var(--yfn-brand-700);
  text-decoration: none;
}

.topbar__brand:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
  border-radius: var(--yfn-radius-sm);
}

.topbar__context {
  display: inline-flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 4px;
  height: 23px;
  min-width: 0;
  max-width: 224px;
  padding: 0 8px;
  background: var(--yfn-surface-sunken);
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.topbar__group {
  flex: none;
  font-size: var(--yfn-fs-xs);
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
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
  text-decoration: none;
  transition: var(--yfn-transition-colors);
}

.topbar__parent:hover {
  color: var(--yfn-brand-700);
  text-decoration: none;
}

.topbar__parent:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
  border-radius: var(--yfn-radius-sm);
}

.topbar__current {
  color: var(--yfn-text-primary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  overflow: hidden;
  text-overflow: ellipsis;
}

.topbar__tabs {
  display: flex;
  flex: 1 1 0;
  align-self: stretch;
  align-items: flex-end;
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

.topbar__theme {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  padding: 2px;
  background: var(--yfn-surface-sunken);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
}

.topbar__theme-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 22px;
  padding: 0 7px;
  border: 1px solid transparent;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  white-space: nowrap;
  transition: var(--yfn-transition-colors);
}

.topbar__theme-btn:hover {
  background: var(--yfn-table-row-hover);
  color: var(--yfn-text-primary);
}

.topbar__theme-btn.is-on {
  background: var(--yfn-surface-pure);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-700);
  font-weight: var(--yfn-fw-bold);
}

.topbar__theme-btn:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: 1px;
}

.topbar__theme-icon {
  display: inline-flex;
  align-items: center;
  line-height: 1;
}

.topbar__agent {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  height: 23px;
  max-width: 100%;
  padding: 0 8px;
  border: 1px solid var(--yfn-primary-fill);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  transition: var(--yfn-transition-colors);
}

.topbar__agent:hover {
  background: var(--yfn-primary-fill-hover);
  border-color: var(--yfn-primary-fill-hover);
  color: var(--yfn-text-inverse);
  text-decoration: none;
}

.topbar__agent:active {
  background: var(--yfn-primary-fill-active);
  border-color: var(--yfn-primary-fill-active);
}

.topbar__agent:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: 1px;
}

.topbar__agent-icon {
  flex: none;
}

.topbar__agent-label {
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 1023px) {
  .topbar__group,
  .topbar__group + .topbar__sep {
    display: none;
  }
}

@media (max-width: 820px) {
  .topbar__strip {
    flex-wrap: wrap;
    gap: 5px 7px;
    padding: 5px 10px;
  }
  .topbar__context {
    margin-right: auto;
    max-width: 168px;
  }
  .topbar__tabs {
    order: 10;
    flex: 1 1 100%;
    align-items: center;
    padding-top: 3px;
    border-top: 1px solid var(--yfn-border-subtle);
  }
  .topbar__tabs:empty {
    display: none;
  }
}

@media (max-width: 639px) {
  .topbar__strip {
    gap: 5px 6px;
    padding: 4px 8px;
  }
  .topbar__context {
    max-width: 120px;
    padding-right: 6px;
  }
  .topbar__theme-label {
    display: none;
  }
  .topbar__agent {
    gap: 4px;
    padding: 0 7px;
  }
}

@media (max-width: 440px) {
  .topbar__brand {
    display: none;
  }
}
</style>
