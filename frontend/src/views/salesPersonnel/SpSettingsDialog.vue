<script setup lang="ts">
// Persistent settings: the active (target) group and the operators that may be assigned manually. Operator names are
// discovered by committed uploads only; a NEW name stays pending until it is acknowledged (selecting it also acknowledges).
import { computed, ref, shallowRef, watch } from 'vue'
import { saveSpSettings } from '../../api/salesPersonnel'
import { t } from '../../i18n'
import type { SpSettings } from '../../types/salesPersonnel'
import type { SpErrorView, SpWriter } from './spModel'

const props = defineProps<{ modelValue: boolean; settings: SpSettings | null; write: SpWriter; blocked: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; saved: []; reload: [] }>()

const targetGroup = ref('')
const selected = shallowRef<Set<string>>(new Set())
const acknowledged = shallowRef<Set<string>>(new Set())
const busy = ref(false)
const error = shallowRef<SpErrorView | null>(null)

const pending = computed(() => new Set(props.settings?.pendingOperators ?? []))
/** Every name the dialog can show: known names plus any selected / pending name the server reports. */
const names = computed(() => {
  const s = props.settings
  if (s === null) return []
  const all = new Set<string>([...s.knownOperators, ...s.selectedOperators, ...s.pendingOperators])
  return [...all].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
})

function load(): void {
  const s = props.settings
  targetGroup.value = s?.targetGroup ?? ''
  selected.value = new Set(s?.selectedOperators ?? [])
  acknowledged.value = new Set()
  error.value = null
}
watch(() => props.modelValue, (open) => { if (open) load() }, { immediate: true })

function toggleSelected(name: string, on: boolean): void {
  const next = new Set(selected.value)
  if (on) next.add(name)
  else next.delete(name)
  selected.value = next
  error.value = null
}

function toggleAcknowledged(name: string, on: boolean): void {
  const next = new Set(acknowledged.value)
  if (on) next.add(name)
  else next.delete(name)
  acknowledged.value = next
}

function acknowledgeAll(): void {
  acknowledged.value = new Set(pending.value)
}

function selectAll(): void {
  selected.value = new Set(names.value)
}

function selectNone(): void {
  selected.value = new Set()
}

/** Pending names the user marked as seen or selected. The server also acknowledges selected pending names. */
const acknowledgedList = computed(() => [...pending.value].filter((name) => acknowledged.value.has(name) || selected.value.has(name)))
const selectedList = computed(() => names.value.filter((name) => selected.value.has(name)))
const groupChanged = computed(() => props.settings !== null && targetGroup.value.trim() !== props.settings.targetGroup)
const dirty = computed(() => {
  const s = props.settings
  if (s === null) return false
  const before = [...s.selectedOperators].sort().join('\u0000')
  return groupChanged.value || before !== [...selectedList.value].sort().join('\u0000') || acknowledgedList.value.length > 0
})
const canSave = computed(() => props.settings !== null && !props.blocked && !busy.value && dirty.value && targetGroup.value.trim() !== '')

async function save(): Promise<void> {
  const s = props.settings
  if (s === null || !canSave.value) return
  busy.value = true
  error.value = null
  const body = { targetGroup: targetGroup.value.trim(), selectedOperators: selectedList.value, acknowledgedOperators: acknowledgedList.value }
  const outcome = await props.write((revision, signal) => saveSpSettings({ revision, ...body }, signal), { inline: true })
  busy.value = false
  if (outcome.ok) {
    emit('update:modelValue', false)
    emit('saved')
  } else error.value = outcome.error
}

function close(): void {
  if (!busy.value) emit('update:modelValue', false)
}
</script>

<template>
  <el-dialog :model-value="modelValue" :title="t('sp.settings.title')" width="min(680px, 96vw)" :close-on-click-modal="false" :close-on-press-escape="!busy" @update:model-value="(v: boolean) => (v ? emit('update:modelValue', true) : close())">
    <div class="sps">
      <p v-if="settings === null" class="yfn-muted">{{ t('sp.settings.unavailable') }}</p>
      <template v-else>
        <section class="sps__panel">
          <header class="sps__panel-head">
            <h3 class="sps__title">{{ t('sp.settings.targetGroup') }}</h3>
          </header>
          <div class="sps__panel-body">
            <label class="sps__field">
              <el-input v-model="targetGroup" size="small" :disabled="busy" maxlength="100" :aria-label="t('sp.settings.targetGroup')" />
              <span class="sps__help">{{ t('sp.settings.targetGroupHelp') }}</span>
            </label>
            <p v-if="groupChanged" class="sps__warn" role="status">{{ t('sp.settings.groupChangeNote') }}</p>
          </div>
        </section>

        <section class="sps__panel">
          <header class="sps__panel-head">
            <h3 class="sps__title">{{ t('sp.settings.operators') }}</h3>
            <div class="sps__bulk">
              <el-button size="small" :disabled="busy || names.length === 0" @click="selectAll">{{ t('sp.settings.selectAll') }}</el-button>
              <el-button size="small" :disabled="busy || selected.size === 0" @click="selectNone">{{ t('sp.settings.selectNone') }}</el-button>
              <el-button size="small" :disabled="busy || pending.size === 0" @click="acknowledgeAll">{{ t('sp.settings.ackAll') }}</el-button>
            </div>
          </header>
          <div class="sps__panel-body">
            <p class="sps__help">{{ t('sp.settings.operatorsHelp') }}</p>
            <p v-if="names.length === 0" class="yfn-muted sps__empty">{{ t('sp.settings.noOperators') }}</p>
            <ul v-else class="sps__list">
              <li v-for="name in names" :key="name" class="sps__row" :class="{ 'sps__row--new': pending.has(name) }">
                <el-checkbox :model-value="selected.has(name)" :disabled="busy" @update:model-value="(v: unknown) => toggleSelected(name, v === true)">
                  <span class="sps__name">{{ name }}</span>
                </el-checkbox>
                <span v-if="pending.has(name)" class="sps__pending">
                  <el-tag size="small" type="warning" effect="plain">{{ t('sp.settings.newTag') }}</el-tag>
                  <el-checkbox :model-value="acknowledged.has(name) || selected.has(name)" :disabled="busy || selected.has(name)" @update:model-value="(v: unknown) => toggleAcknowledged(name, v === true)">
                    {{ selected.has(name) ? t('sp.settings.ackBySelect') : t('sp.settings.ack') }}
                  </el-checkbox>
                </span>
              </li>
            </ul>
          </div>
        </section>
      </template>

      <div v-if="error" class="sps__error" role="alert">
        <strong>{{ error.title }}</strong>
        <p v-if="error.detail">{{ error.detail }}</p>
        <p>{{ t('sp.confirm.notApplied') }}</p>
        <el-button v-if="error.kind === 'stale' || error.outcomeUnknown" size="small" @click="emit('reload')">{{ t('sp.reloadData') }}</el-button>
      </div>
      <p v-if="blocked" class="sps__warn" role="status">{{ t('sp.writesBlocked') }}</p>
    </div>

    <template #footer>
      <el-button size="small" :disabled="busy" @click="close">{{ t('sp.cancel') }}</el-button>
      <el-button size="small" type="primary" :loading="busy" :disabled="!canSave" @click="save">{{ t('sp.settings.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.sps {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sps__panel {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.sps__panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.sps__panel-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: var(--yfn-panel-pad);
}

.sps__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.sps__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.sps__field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.sps__help {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.sps__empty {
  margin: 0;
}

.sps__warn {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}

.sps__bulk {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.sps__list {
  display: flex;
  flex-direction: column;
  max-height: 310px;
  margin: 0;
  padding: 0;
  overflow: auto;
  list-style: none;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
}

.sps__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-panel);
}

.sps__row:last-child {
  border-bottom: 0;
}

.sps__row:hover {
  background: var(--yfn-table-row-hover);
}

.sps__row--new {
  background: var(--yfn-warning-50);
}

.sps__pending {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.sps__name {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.sps__error {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: flex-start;
  padding: 8px 10px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
  font-size: var(--yfn-fs-sm);
}

.sps__error p {
  margin: 0;
}
</style>
