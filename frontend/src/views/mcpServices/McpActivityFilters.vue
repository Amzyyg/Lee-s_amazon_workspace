<script setup lang="ts">
// Filters of the central 运行与用量 area (SHARED_SERVICES_DESIGN.md 4.2). Options come only from the server catalogue
// and the recorded projects (removed projects / deactivated sites stay selectable, marked). Emits a full filter set;
// the view writes it to the URL. Below sm the controls collapse behind a "筛选 (n)" toggle.
import { computed, ref } from 'vue'
import { SITE_CODES } from '../../api/operations'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { SharedOptions } from '../../types/sharedServices'
import { runStateLabel, channelLabel } from '../operations/operationsFormat'
import { activeFilterCount, consumerModules, knownInterfaces, withinLimits, type ActivityFilters, type ActivityTab } from './mcpServicesCodec'

const props = defineProps<{ tab: ActivityTab; filters: ActivityFilters; options: SharedOptions; appliedRange: { from: string; to: string } | null }>()
const emit = defineEmits<{ change: [filters: ActivityFilters]; clear: [] }>()

const bp = useBreakpoint()
const compact = computed(() => bp.below('sm'))
const expanded = ref(false)
const rangeError = ref(false)

const count = computed(() => activeFilterCount(props.tab, props.filters))
const interfaces = computed(() => knownInterfaces(props.options, props.filters.providerId))
const modules = computed(() => consumerModules(props.options))
const project = computed(() => props.options.projects.find((item) => item.projectId === props.filters.projectId) ?? null)
const siteOptions = computed(() =>
  project.value
    ? project.value.sites.map((site) => ({ value: site.siteCode, label: site.label + (site.active ? '' : t('mcpsvc.filter.removedSite')) }))
    : SITE_CODES.map((code) => ({ value: code, label: props.options.sites.find((site) => site.siteCode === code)?.label ?? code })),
)

function update(patch: Partial<ActivityFilters>): void {
  const next: ActivityFilters = { ...props.filters, ...patch }
  // Dependent filters never keep a value that the new parent does not allow.
  if (patch.providerId !== undefined && next.interfaceId && !knownInterfaces(props.options, next.providerId).includes(next.interfaceId)) next.interfaceId = null
  if (patch.projectId !== undefined && next.siteCode) {
    const owner = props.options.projects.find((item) => item.projectId === next.projectId)
    if (owner && !owner.sites.some((site) => site.siteCode === next.siteCode)) next.siteCode = null
  }
  if (patch.granularity !== undefined) {
    next.from = null
    next.to = null
  }
  emit('change', next)
}

function pick<T>(value: unknown): T | null {
  return value === '' || value === undefined || value === null ? null : (value as T)
}

function onRange(value: [string, string] | null): void {
  if (!value) {
    rangeError.value = false
    update({ from: null, to: null })
    return
  }
  const [from, to] = value
  rangeError.value = !withinLimits(props.filters.granularity, from, to, props.options)
  if (!rangeError.value) update({ from, to })
}

const rangeValue = computed<[string, string] | null>(() => {
  if (props.filters.from && props.filters.to) return [props.filters.from, props.filters.to]
  return props.appliedRange ? [props.appliedRange.from, props.appliedRange.to] : null
})
</script>

<template>
  <section class="maf" :aria-label="t('mcpsvc.filter.applied')">
    <div v-if="compact" class="maf__toggle">
      <el-button size="small" :aria-expanded="expanded" @click="expanded = !expanded">{{ t('mcpsvc.filter.toggle', { n: count }) }}</el-button>
    </div>
    <div v-show="!compact || expanded" class="maf__controls">
      <label class="maf__field">
        <span>{{ t('mcpsvc.filter.provider') }}</span>
        <el-select :model-value="filters.providerId ?? ''" size="small" clearable :placeholder="t('mcpsvc.filter.all')" @update:model-value="(v: unknown) => update({ providerId: pick(v) })">
          <el-option v-for="item in options.providers" :key="item.providerId" :value="item.providerId" :label="item.name" />
        </el-select>
      </label>
      <label class="maf__field">
        <span>{{ t('mcpsvc.filter.interface') }}</span>
        <el-select :model-value="filters.interfaceId ?? ''" size="small" clearable :placeholder="t('mcpsvc.filter.all')" @update:model-value="(v: unknown) => update({ interfaceId: pick(v) })">
          <el-option v-for="id in interfaces" :key="id" :value="id" :label="id" />
        </el-select>
      </label>
      <label class="maf__field">
        <span>{{ t('mcpsvc.filter.module') }}</span>
        <el-select :model-value="filters.moduleKey ?? ''" size="small" clearable :placeholder="t('mcpsvc.filter.all')" @update:model-value="(v: unknown) => update({ moduleKey: pick(v) })">
          <el-option v-for="item in modules" :key="item.moduleKey" :value="item.moduleKey" :label="item.label" />
        </el-select>
      </label>
      <label class="maf__field">
        <span>{{ t('mcpsvc.filter.project') }}</span>
        <el-select :model-value="filters.projectId ?? ''" size="small" clearable filterable :placeholder="t('mcpsvc.filter.all')" @update:model-value="(v: unknown) => update({ projectId: pick(v) })">
          <el-option
            v-for="item in options.projects"
            :key="item.projectId"
            :value="item.projectId"
            :label="item.name + (item.active ? '' : t('mcpsvc.filter.removedProject'))"
          />
        </el-select>
      </label>
      <label class="maf__field">
        <span>{{ t('mcpsvc.filter.site') }}</span>
        <el-select :model-value="filters.siteCode ?? ''" size="small" clearable :placeholder="t('mcpsvc.filter.all')" @update:model-value="(v: unknown) => update({ siteCode: pick(v) })">
          <el-option v-for="item in siteOptions" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
      </label>
      <template v-if="tab === 'runs'">
        <label class="maf__field">
          <span>{{ t('mcpsvc.filter.state') }}</span>
          <el-select :model-value="filters.state ?? ''" size="small" clearable :placeholder="t('mcpsvc.filter.all')" @update:model-value="(v: unknown) => update({ state: pick(v) })">
            <el-option value="open" :label="t('mcpsvc.filter.open')" />
            <el-option v-for="state in options.runStates" :key="state" :value="state" :label="runStateLabel(state)" />
          </el-select>
        </label>
        <label class="maf__field">
          <span>{{ t('mcpsvc.filter.channel') }}</span>
          <el-select :model-value="filters.channel ?? ''" size="small" clearable :placeholder="t('mcpsvc.filter.all')" @update:model-value="(v: unknown) => update({ channel: pick(v) })">
            <el-option v-for="channel in options.channels" :key="channel" :value="channel" :label="channelLabel(channel)" />
          </el-select>
        </label>
      </template>
      <template v-else>
        <div class="maf__field">
          <span>{{ t('mcpsvc.filter.granularity') }}</span>
          <el-radio-group
            :model-value="filters.granularity"
            size="small"
            :aria-label="t('mcpsvc.filter.granularity')"
            @update:model-value="(v: string | number | boolean | undefined) => (v === 'daily' || v === 'weekly') && update({ granularity: v })"
          >
            <el-radio-button value="daily">{{ t('mcpsvc.filter.daily') }}</el-radio-button>
            <el-radio-button value="weekly">{{ t('mcpsvc.filter.weekly') }}</el-radio-button>
          </el-radio-group>
        </div>
        <label class="maf__field maf__field--wide">
          <span>{{ t('mcpsvc.filter.range') }}</span>
          <el-date-picker
            :model-value="rangeValue"
            type="daterange"
            size="small"
            value-format="YYYY-MM-DD"
            :clearable="filters.from !== null"
            @update:model-value="onRange"
          />
        </label>
      </template>
      <div class="maf__field maf__field--action">
        <el-button size="small" :disabled="count === 0" @click="emit('clear')">{{ t('mcpsvc.filter.clear') }}</el-button>
      </div>
    </div>
    <p v-if="rangeError" class="maf__error" role="alert">
      {{ t('mcpsvc.filter.rangeTooLong', { days: options.usageLimits.dailyMaxDays, weeks: options.usageLimits.weeklyMaxWeeks }) }}
    </p>
  </section>
</template>

<style scoped>
.maf {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.maf__controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.maf__field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.maf__field > span {
  white-space: nowrap;
}

.maf__field :deep(.el-select) {
  width: 148px;
}

.maf__field--wide :deep(.el-date-editor--daterange) {
  width: 224px;
  min-width: 0;
  max-width: 100%;
}

.maf__field--action {
  margin-left: auto;
}

.maf__error {
  margin: 0;
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

@media (max-width: 639px) {
  .maf__field,
  .maf__field--wide {
    width: 100%;
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
  }
  .maf__field :deep(.el-select),
  .maf__field--wide :deep(.el-date-editor--daterange) {
    width: 100%;
  }
  .maf__field--action {
    display: flex;
    width: auto;
    margin-left: 0;
  }
}
</style>
