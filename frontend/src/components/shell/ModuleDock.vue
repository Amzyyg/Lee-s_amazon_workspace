<script setup lang="ts">
// Design B module dock (presentational). One entry per NAVIGATION group, in config order, icon + full group label.
// A standalone group (总览) is a direct link; every other group is a button that shows its entries in the section
// panel. The dock owns no state: the shell passes the route's group and the shown group, and handles the events.
import { NAVIGATION } from '../../config/navigation'
import { t } from '../../i18n'

const props = defineProps<{
  /** Group of the current route (accent bar + aria-current). */
  activeGroupKey: string | null
  /** Group whose entries the section panel shows (null = panel shows the full tree). */
  shownGroupKey: string | null
  /** Section panel hidden (desktop collapsed state). */
  collapsed: boolean
  panelId: string
}>()
const emit = defineEmits<{ selectGroup: [key: string]; navigate: []; toggle: [] }>()

function firstRoute(index: number): string {
  const entry = NAVIGATION[index]?.entries[0]
  return entry && 'routeName' in entry ? entry.routeName : 'overview'
}

function pressed(key: string): boolean {
  return !props.collapsed && props.shownGroupKey === key
}
</script>

<template>
  <nav class="dock" :aria-label="t('shell.navigation')">
    <span class="dock__mark" aria-hidden="true" />
    <template v-for="(group, index) in NAVIGATION" :key="group.labelKey">
      <RouterLink
        v-if="group.standalone"
        :to="{ name: firstRoute(index) }"
        class="dock__g"
        :class="{ 'dock__g--route': activeGroupKey === group.labelKey }"
        :aria-current="activeGroupKey === group.labelKey ? 'page' : undefined"
        @click="emit('navigate')"
      >
        <span class="dock__icon" aria-hidden="true"><component :is="group.icon" /></span>
        <span class="dock__label">{{ t(group.labelKey) }}</span>
      </RouterLink>
      <button
        v-else
        type="button"
        class="dock__g"
        :class="{ 'dock__g--route': activeGroupKey === group.labelKey, 'dock__g--shown': pressed(group.labelKey) }"
        :aria-pressed="pressed(group.labelKey)"
        :aria-current="activeGroupKey === group.labelKey ? 'location' : undefined"
        :aria-controls="panelId"
        @click="emit('selectGroup', group.labelKey)"
      >
        <span class="dock__icon" aria-hidden="true"><component :is="group.icon" /></span>
        <span class="dock__label">{{ t(group.labelKey) }}</span>
      </button>
    </template>
    <span class="dock__spacer" />
    <button
      type="button"
      class="dock__toggle"
      :aria-label="collapsed ? t('shell.expandNav') : t('shell.collapseNav')"
      :title="collapsed ? t('shell.expandNav') : t('shell.collapseNav')"
      :aria-expanded="!collapsed"
      :aria-controls="panelId"
      @click="emit('toggle')"
    >
      <span aria-hidden="true">{{ collapsed ? '»' : '«' }}</span>
    </button>
  </nav>
</template>

<style scoped>
.dock {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  height: 100%;
  overflow-y: auto;
  padding: var(--yfn-space-3) 6px var(--yfn-space-2);
  background: var(--yfn-ink-900);
  scrollbar-color: var(--yfn-ink-700) transparent;
}

.dock__mark {
  display: block;
  flex: none;
  width: 28px;
  height: 28px;
  margin: 0 auto var(--yfn-space-3);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-brand-600);
  box-shadow: inset -10px -10px 0 var(--yfn-brand-500);
}

.dock__g {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 7px 2px 6px;
  border: 0;
  border-radius: var(--yfn-radius-panel);
  background: transparent;
  color: var(--yfn-dock-text);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  line-height: 1.2;
  text-align: center;
  text-decoration: none;
  word-break: keep-all;
  overflow-wrap: anywhere;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.dock__g:hover {
  background: var(--yfn-ink-800);
  color: var(--yfn-text-inverse);
  text-decoration: none;
}

.dock__g:active {
  background: var(--yfn-ink-950);
}

.dock__g--shown {
  background: var(--yfn-ink-700);
  color: var(--yfn-text-inverse);
}

.dock__g--route {
  color: var(--yfn-text-inverse);
  font-weight: var(--yfn-fw-semibold);
}

.dock__g--route::before {
  content: '';
  position: absolute;
  top: 8px;
  bottom: 8px;
  left: -6px;
  width: 3px;
  border-radius: 0 2px 2px 0;
  background: var(--yfn-dock-active);
}

.dock__g:focus-visible,
.dock__toggle:focus-visible {
  outline: 2px solid var(--yfn-dock-focus);
  outline-offset: -2px;
  box-shadow: none;
}

.dock__icon {
  display: inline-flex;
  font-size: 20px;
}

.dock__icon :deep(svg) {
  width: 1em;
  height: 1em;
}

.dock__spacer {
  flex: 1 1 auto;
  min-height: var(--yfn-space-3);
}

.dock__toggle {
  flex: none;
  height: 32px;
  border: 0;
  border-radius: var(--yfn-radius-panel);
  background: transparent;
  color: var(--yfn-dock-muted);
  font: inherit;
  font-size: var(--yfn-fs-md);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.dock__toggle:hover {
  background: var(--yfn-ink-800);
  color: var(--yfn-text-inverse);
}
</style>
