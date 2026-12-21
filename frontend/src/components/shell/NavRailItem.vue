<script setup lang="ts">
// Navigation link inside the Dim Slate dock flyout and mobile drawer: icon + concise label + sage active state.
import { computed } from 'vue'
import type { NavItem } from '../../config/navigation'
import { t } from '../../i18n'
import { prefetchRoute } from '../../auth/guard'

const props = defineProps<{ item: NavItem; active: boolean }>()
defineEmits<{ navigate: [] }>()

const displayLabel = computed(() => (props.item.routeName === 'business-agent' ? t('nav.short.agent') : t(props.item.labelKey)))
</script>

<template>
  <RouterLink
    :to="{ name: item.routeName }"
    class="rail__item"
    :class="{ 'rail__item--active': active }"
    :aria-current="active ? 'page' : undefined"
    :title="t(item.labelKey)"
    @click="$emit('navigate')"
    @mouseenter="prefetchRoute(item.routeName)"
    @focus="prefetchRoute(item.routeName)"
  >
    <span class="rail__icon" aria-hidden="true"><component :is="item.icon" /></span>
    <span class="rail__label">{{ displayLabel }}</span>
  </RouterLink>
</template>

<style scoped>
.rail__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--yfn-row-h);
  padding: 3px 8px;
  border-radius: var(--yfn-radius-md);
  border: 1px solid transparent;
  color: var(--yfn-rail-text);
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-medium);
  text-decoration: none;
  transition: var(--yfn-transition-colors);
}

.rail__item:hover {
  background: var(--yfn-nav-item-hover);
  color: var(--yfn-rail-strong);
  text-decoration: none;
}

.rail__item:focus-visible {
  outline: 2px solid var(--yfn-focus-outline);
  outline-offset: -2px;
}

.rail__item--active,
.rail__item--active:hover {
  background: var(--yfn-nav-item-active);
  border-color: var(--yfn-nav-item-active-border);
  color: var(--yfn-rail-active-text);
  box-shadow: var(--yfn-rail-active-shadow);
  font-weight: var(--yfn-fw-semibold);
}

.rail__item--active::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 5px;
  bottom: 5px;
  width: 2.5px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-nav-accent-bar);
}

.rail__label {
  flex: 1;
  min-width: 0;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rail__icon {
  display: inline-flex;
  flex: 0 0 22px;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-nav-icon-box);
  color: var(--yfn-rail-muted);
  font-size: 13px;
  transition: var(--yfn-transition-colors);
}

.rail__icon :deep(svg) {
  width: 1em;
  height: 1em;
}

.rail__item:hover .rail__icon {
  color: var(--yfn-rail-strong);
}

.rail__item--active .rail__icon,
.rail__item--active:hover .rail__icon {
  background: var(--yfn-nav-icon-active-box);
  color: var(--yfn-rail-active-text);
}
</style>
