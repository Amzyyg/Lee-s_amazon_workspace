<script setup lang="ts">
// Precision ERP PageFrame: compact white header bar (indigo title bar + concise title + context + mode tabs + actions) ->
// crisp filter/scope command card -> notices -> responsive workspace grid -> sticky footer.
// Standing explanatory subtitle prose is suppressed; optional prop stays accepted for source compatibility.
withDefaults(defineProps<{
  title: string
  subtitle?: string | null
  dense?: boolean
  layout?: 'data' | 'analysis' | 'monitor' | 'editor' | 'platform'
  inlineTabs?: boolean
}>(), { layout: 'data', inlineTabs: true })
</script>

<template>
  <section
    class="frame"
    :class="[
      `frame--${layout}`,
      {
        'frame--dense': dense,
        'frame--master': !!$slots.master,
        'frame--aside': !!$slots.aside,
        'frame--split': !!$slots.main || !!$slots.side,
        'frame--has-command': !!$slots.query || !!$slots.scope,
        'frame--inline-tabs': inlineTabs && !!$slots.tabs,
      },
    ]"
  >
    <div class="frame__deck">
      <header class="frame__mast">
        <div class="frame__header">
          <div class="frame__titles">
            <slot name="leading" />
            <h1 class="frame__title">{{ title }}</h1>
          </div>
          <div v-if="$slots.context" class="frame__context"><slot name="context" /></div>
          <div v-if="$slots.tabs && inlineTabs" class="frame__tabs frame__tabs--inline"><slot name="tabs" /></div>
          <div v-if="$slots.actions" class="frame__actions"><slot name="actions" /></div>
        </div>
        <div v-if="$slots.tabs && !inlineTabs" class="frame__tabs"><slot name="tabs" /></div>
      </header>
      <div v-if="$slots.query || $slots.scope" class="frame__command">
        <div v-if="$slots.query" class="frame__query"><slot name="query" /></div>
        <div v-if="$slots.scope" class="frame__scope"><slot name="scope" /></div>
      </div>
    </div>
    <div v-if="$slots.notices" class="frame__notices"><slot name="notices" /></div>
    <div class="frame__workspace">
      <aside v-if="$slots.master" class="frame__master"><slot name="master" /></aside>
      <div class="frame__canvas" :class="{ 'frame__canvas--summary': !!$slots.summary, 'frame__canvas--trend': !!$slots.trend }">
        <section v-if="$slots.summary" class="frame__summary"><slot name="summary" /></section>
        <section v-if="$slots.trend" class="frame__trend"><slot name="trend" /></section>
        <div class="frame__body">
          <div v-if="$slots.main || $slots.side" class="frame__split">
            <div class="frame__split-main"><slot name="main" /></div>
            <aside v-if="$slots.side" class="frame__split-side"><slot name="side" /></aside>
          </div>
          <slot />
        </div>
      </div>
      <aside v-if="$slots.aside" class="frame__aside"><slot name="aside" /></aside>
    </div>
    <div v-if="$slots.footer" class="frame__footer"><slot name="footer" /></div>
  </section>
</template>

<style scoped>
.frame {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  min-height: 100%;
  padding: 0 var(--yfn-canvas-px) 16px;
}

.frame__deck {
  display: flex;
  flex-direction: column;
  min-width: 0;
  margin: 0 calc(var(--yfn-canvas-px) * -1);
  background: var(--yfn-surface-panel);
  border-bottom: 1px solid var(--yfn-border);
}

.frame__mast {
  min-width: 0;
  padding: 5px var(--yfn-canvas-px);
}

.frame__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-height: 30px;
  padding: 1px 0;
}

.frame__titles {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 0 1 auto;
}

.frame__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: var(--yfn-fs-lg);
  font-weight: var(--yfn-fw-bold);
  line-height: 20px;
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.frame__title::before {
  content: '';
  width: 3px;
  height: 13px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.frame__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  padding: 2px 0;
}

.frame__context {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-width: 0;
}

.frame--inline-tabs .frame__header {
  justify-content: flex-start;
  gap: 4px 14px;
}

.frame__tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  min-width: 0;
  padding: 4px 0;
  border-top: 1px solid var(--yfn-border-subtle);
}

.frame__tabs :deep(.el-tabs__header) {
  margin-bottom: 0;
}

.frame__tabs > :deep(.el-tabs) {
  flex: 1 1 0;
  min-width: 0;
  max-width: 100%;
}

.frame__tabs--inline {
  flex: 0 1 auto;
  align-self: center;
  padding: 0;
  border-top: 0;
  min-width: 0;
  max-width: 100%;
}

.frame__tabs--inline > :deep(.el-tabs) {
  flex: 0 1 auto;
}

.frame__command {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 7px var(--yfn-canvas-px);
  background: var(--yfn-surface-head);
  border-top: 1px solid var(--yfn-border-subtle);
  min-width: 0;
}

.frame__query {
  min-width: 0;
}

.frame__scope {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
  min-width: 0;
}

.frame__scope:empty {
  display: none;
}

.frame__query + .frame__scope {
  padding-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
}

.frame__query + .frame__scope:empty {
  padding-top: 0;
  border-top: 0;
}

.frame .frame__query :deep(.qb),
.frame .frame__query :deep(.afb),
.frame .frame__query :deep(.sfb) {
  padding: 0;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

.frame__notices,
.frame__canvas,
.frame__body,
.frame__split-main,
.frame__split-side,
.frame__aside,
.frame__master {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.frame__split {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  min-width: 0;
}

.frame__workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  min-width: 0;
}

.frame__summary,
.frame__trend {
  min-width: 0;
}

.frame__master,
.frame__aside {
  padding: var(--yfn-panel-pad);
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.frame__footer {
  position: sticky;
  bottom: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-height: 38px;
  padding: 6px 10px;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
}

@media (min-width: 1280px) {
  .frame--master .frame__workspace {
    grid-template-columns: 272px minmax(0, 1fr);
  }
  .frame--platform.frame--master .frame__workspace {
    grid-template-columns: 252px minmax(0, 1fr);
  }
  .frame--aside .frame__workspace {
    grid-template-columns: minmax(0, 1fr) 300px;
  }
  .frame--editor.frame--aside .frame__workspace {
    grid-template-columns: minmax(0, 1fr) 320px;
  }
  .frame--master.frame--aside .frame__workspace {
    grid-template-columns: 252px minmax(0, 1fr) 300px;
  }
  .frame__split {
    grid-template-columns: minmax(0, 2fr) minmax(360px, 1fr);
  }
  .frame--analysis .frame__canvas--summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    align-items: start;
  }
  .frame--analysis .frame__summary {
    grid-column: 2;
    grid-row: 1 / span 2;
  }
  .frame--analysis .frame__trend,
  .frame--analysis .frame__body {
    grid-column: 1;
  }
  .frame--analysis .frame__trend {
    grid-row: 1;
  }
  .frame--analysis .frame__canvas--trend .frame__body {
    grid-row: 2;
  }
  .frame--analysis .frame__canvas:not(.frame__canvas--trend) .frame__body {
    grid-row: 1;
  }
}

@media (max-width: 767px) {
  .frame {
    padding: 0 var(--yfn-canvas-px) 12px;
  }
  .frame__titles {
    flex-basis: 100%;
  }
  .frame--inline-tabs .frame__titles {
    flex-basis: auto;
  }
  .frame__command {
    padding: 6px var(--yfn-canvas-px);
  }
}
</style>
