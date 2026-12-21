<script setup lang="ts">
// Quarter roster right drawer (本组名单): controlled component supporting read-only (Dashboard) and editable (Sheet) modes.
import { computed, ref, watch } from 'vue'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import InfoTip from '../../components/value/InfoTip.vue'
import { t } from '../../i18n'
import type { PgQuarter, PgQuarterRoster, PgRosterName } from '../../types/performanceGoals'
import { normalizeNewOperatorName, validateNewOperatorName } from './pgModel'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    roster: PgQuarterRoster | null
    readOnly?: boolean
    disabled?: boolean
  }>(),
  {
    readOnly: false,
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  add: [operator: string]
  remove: [operator: string]
  edit: [year: number, quarter: PgQuarter]
}>()

const searchQuery = ref('')
const confirmingRemove = ref<string | null>(null)
const typedName = ref('')
const typedError = ref('')
let previousFocus: HTMLElement | null = null

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      searchQuery.value = ''
      confirmingRemove.value = null
      typedName.value = ''
      typedError.value = ''
    } else {
      confirmingRemove.value = null
    }
  },
)

watch(
  () => props.roster?.active,
  (active) => {
    if (confirmingRemove.value && !(active ?? []).some((item) => item.operator === confirmingRemove.value)) {
      confirmingRemove.value = null
    }
  },
)

const title = computed(() => {
  if (!props.roster) return t('pg.roster.button', { count: 0 })
  const key = props.readOnly ? 'pg.roster.titleReadOnly' : 'pg.roster.titleManage'
  return t(key, { year: props.roster.year, quarter: props.roster.quarter })
})

const activeList = computed<PgRosterName[]>(() => props.roster?.active ?? [])
const removedList = computed<PgRosterName[]>(() => props.roster?.removed ?? [])
const candidateList = computed<PgRosterName[]>(() => props.roster?.candidates ?? [])

const filteredActive = computed<PgRosterName[]>(() => {
  const kw = searchQuery.value.trim().toLowerCase()
  if (!kw) return activeList.value
  return activeList.value.filter((item) => item.operator.toLowerCase().includes(kw))
})

const candidateNamesText = computed(() => candidateList.value.map((c) => c.operator).join('、'))

function onClose(): void {
  emit('update:modelValue', false)
}

function onDrawerClosed(): void {
  if (previousFocus && previousFocus.isConnected) {
    previousFocus.focus()
  }
  previousFocus = null
}

function onConfirmRemove(operator: string): void {
  if (props.readOnly || props.disabled) return
  confirmingRemove.value = null
  emit('remove', operator)
}

function onAddExisting(operator: string): void {
  if (props.readOnly || props.disabled) return
  typedError.value = ''
  emit('add', operator)
}

function onAddTyped(): void {
  if (props.readOnly || props.disabled || !props.roster) return
  const normalized = normalizeNewOperatorName(typedName.value)
  const matchedRemoved = removedList.value.find((item) => item.operator === normalized)
  if (matchedRemoved) {
    typedName.value = ''
    typedError.value = ''
    emit('add', matchedRemoved.operator)
    return
  }
  const matchedCandidate = candidateList.value.find((item) => item.operator === normalized)
  if (matchedCandidate) {
    typedName.value = ''
    typedError.value = ''
    emit('add', matchedCandidate.operator)
    return
  }

  const res = validateNewOperatorName(
    typedName.value,
    activeList.value.map((item) => item.operator),
  )
  if (!res.ok) {
    typedError.value =
      res.reason === 'duplicate'
        ? t('pg.sheet.opErr.duplicate', { name: res.normalized })
        : t(`pg.sheet.opErr.${res.reason}`)
    return
  }

  typedName.value = ''
  typedError.value = ''
  emit('add', res.operator)
}

function onGoEdit(): void {
  if (!props.roster) return
  emit('edit', props.roster.year, props.roster.quarter)
}
</script>

<template>
  <InspectorDrawer
    :model-value="modelValue"
    :title="title"
    @update:model-value="emit('update:modelValue', $event)"
    @closed="onDrawerClosed"
  >
    <p class="pgr-subtitle">{{ t('pg.roster.subtitle') }}</p>

    <div class="pgr-toolbar">
      <span class="pgr-toolbar__count">
        {{ t('pg.roster.activeSection', { count: activeList.length }) }}
        <InfoTip v-if="roster" :text="t('pg.roster.ruleBanner', { year: roster.year, quarter: roster.quarter })" />
      </span>
      <input
        v-model="searchQuery"
        type="search"
        class="pgr-input pgr-toolbar__search"
        :placeholder="t('pg.roster.searchPlaceholder')"
        :aria-label="t('pg.roster.searchPlaceholder')"
      />
    </div>

    <div v-if="roster" class="pgr-body">
      <div v-if="candidateList.length > 0" class="pgr-banner pgr-banner--info" role="status">
        {{ t('pg.roster.candidatesBanner', { count: candidateList.length, names: candidateNamesText }) }}
      </div>

      <section class="pgr-section" :aria-label="t('pg.roster.activeSection', { count: activeList.length })">
        <div v-if="filteredActive.length === 0" class="pgr-empty">{{ t('pg.roster.activeEmpty') }}</div>
        <div
          v-for="item in filteredActive"
          :key="item.operator"
          class="pgr-row"
          :class="{ 'is-confirm': !readOnly && confirmingRemove === item.operator }"
        >
          <div class="pgr-row__top">
            <div class="pgr-row__who">
              <strong class="pgr-row__name">{{ item.operator }}</strong>
              <span class="pgr-badge pgr-mono">{{ t('pg.roster.listingsCount', { count: item.listingCount }) }}</span>
            </div>
            <button
              v-if="!readOnly && confirmingRemove !== item.operator"
              type="button"
              class="pgr-btn pgr-btn--xs"
              :disabled="disabled"
              @click="confirmingRemove = item.operator"
            >
              {{ t('pg.roster.removeBtn') }}
            </button>
          </div>

          <div v-if="!readOnly && confirmingRemove === item.operator" class="pgr-confirm" role="alertdialog">
            <p class="pgr-confirm__text">
              {{
                t('pg.roster.removeConfirmBody', {
                  operator: item.operator,
                  year: roster.year,
                  quarter: roster.quarter,
                  listings: item.listingCount,
                })
              }}
            </p>
            <div class="pgr-confirm__actions">
              <button type="button" class="pgr-btn pgr-btn--xs" :disabled="disabled" @click="confirmingRemove = null">
                {{ t('pg.sheet.cancelAddBtn') }}
              </button>
              <button
                type="button"
                class="pgr-btn pgr-btn--xs pgr-btn--danger"
                :disabled="disabled"
                @click="onConfirmRemove(item.operator)"
              >
                {{ t('pg.roster.removeConfirmBtn') }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="pgr-section pgr-section--divided" :aria-label="t('pg.roster.removedSection', { count: removedList.length })">
        <h3 class="pgr-section__title">{{ t('pg.roster.removedSection', { count: removedList.length }) }}</h3>
        <div v-if="removedList.length === 0" class="pgr-empty">{{ t('pg.roster.removedEmpty') }}</div>
        <div v-for="item in removedList" :key="item.operator" class="pgr-row pgr-row--removed">
          <div class="pgr-row__top">
            <div class="pgr-row__who">
              <strong class="pgr-row__name">{{ item.operator }}</strong>
              <span class="pgr-badge pgr-badge--warn">{{ t('pg.roster.removedBadge') }}</span>
            </div>
            <button
              v-if="!readOnly"
              type="button"
              class="pgr-btn pgr-btn--xs pgr-btn--sage"
              :disabled="disabled"
              @click="onAddExisting(item.operator)"
            >
              {{ t('pg.roster.restoreBtn') }}
            </button>
          </div>
          <div class="pgr-row__meta pgr-mono">
            {{ t('pg.roster.listingsCount', { count: item.listingCount }) }} · {{ t('pg.roster.effectRemovedNote') }}
          </div>
        </div>
      </section>

      <section class="pgr-section pgr-section--divided" :aria-label="t('pg.roster.candidatesSection', { count: candidateList.length })">
        <div class="pgr-section__head">
          <h3 class="pgr-section__title">{{ t('pg.roster.candidatesSection', { count: candidateList.length }) }}</h3>
          <span v-if="candidateList.length > 0" class="pgr-badge pgr-badge--warn">
            {{ t('pg.roster.candidatesPendingBadge', { count: candidateList.length }) }}
          </span>
        </div>
        <div v-if="candidateList.length === 0" class="pgr-empty">{{ t('pg.roster.candidatesEmpty') }}</div>
        <div v-for="item in candidateList" :key="item.operator" class="pgr-row pgr-row--cand">
          <div class="pgr-row__top">
            <div class="pgr-row__who">
              <strong class="pgr-row__name">{{ item.operator }}</strong>
              <span v-if="item.isNew" class="pgr-badge pgr-badge--info">{{ t('pg.roster.newCandidateBadge') }}</span>
            </div>
            <button
              v-if="!readOnly"
              type="button"
              class="pgr-btn pgr-btn--xs pgr-btn--sage"
              :disabled="disabled"
              @click="onAddExisting(item.operator)"
            >
              {{ t('pg.roster.addCandidateBtn') }}
            </button>
          </div>
          <div class="pgr-row__meta pgr-mono">{{ t('pg.roster.listingsCount', { count: item.listingCount }) }}</div>
        </div>
      </section>

      <form v-if="!readOnly" class="pgr-section pgr-section--divided" @submit.prevent="onAddTyped">
        <h3 class="pgr-section__title">{{ t('pg.roster.manualTitle') }}</h3>
        <div class="pgr-manual">
          <input
            v-model="typedName"
            type="text"
            class="pgr-input pgr-manual__input"
            :disabled="disabled"
            :placeholder="t('pg.roster.manualPlaceholder')"
            :aria-label="t('pg.roster.manualPlaceholder')"
            @input="typedError = ''"
          />
          <button type="submit" class="pgr-btn pgr-btn--primary" :disabled="disabled">
            {{ t('pg.roster.manualAddBtn') }}
          </button>
        </div>
        <p v-if="typedError" class="pgr-err" role="alert">{{ typedError }}</p>
      </form>
    </div>

    <template #footer>
      <div class="pgr-foot">
        <span class="pgr-foot__note">{{ readOnly ? '' : t('pg.roster.editFoot') }}</span>
        <button v-if="readOnly" type="button" class="pgr-btn pgr-btn--primary" :disabled="disabled || !roster" @click="onGoEdit">
          {{ t('pg.roster.goEditBtn') }}
        </button>
        <button v-else type="button" class="pgr-btn pgr-btn--primary" @click="onClose">
          {{ t('pg.roster.backToSheetBtn') }}
        </button>
      </div>
    </template>
  </InspectorDrawer>
</template>

<style scoped>
.pgr-subtitle {
  margin: 0;
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-text-muted);
}

.pgr-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.pgr-toolbar__count {
  font-size: var(--yfn-fs-sm, 11.5px);
  font-weight: 700;
  color: var(--yfn-text-primary);
}

.pgr-toolbar__search {
  width: 186px;
}

.pgr-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pgr-banner {
  padding: 6px 10px;
  border-radius: var(--yfn-radius-md, 5px);
  border: 1px solid var(--yfn-border);
  font-size: var(--yfn-fs-xs, 11px);
  line-height: 1.5;
}

.pgr-banner--info {
  background: var(--yfn-info-50);
  border-color: var(--yfn-info-border);
  color: var(--yfn-sky-hi, var(--yfn-info-600));
}

.pgr-banner--warn {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-ochre-hi, var(--yfn-warning-600));
}

.pgr-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pgr-section--divided {
  border-top: 1px solid var(--yfn-border);
  padding-top: 9px;
}

.pgr-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pgr-section__title {
  margin: 0;
  font-size: var(--yfn-fs-base, 12px);
  font-weight: 700;
  color: var(--yfn-text-primary);
}

.pgr-empty {
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-text-muted);
  padding: 4px 0;
}

.pgr-row {
  padding: 7px 9px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm, 4px);
  background: var(--yfn-surface-panel);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pgr-row.is-confirm {
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
}

.pgr-row--removed {
  border-style: dashed;
  border-color: var(--yfn-warning-border);
  background: var(--yfn-warning-50);
}

.pgr-row--cand {
  border-style: dashed;
  border-color: var(--yfn-info-border);
  background: var(--yfn-info-50);
}

.pgr-row__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pgr-row__who {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.pgr-row__name {
  font-size: var(--yfn-fs-base, 12px);
  color: var(--yfn-text-primary);
}

.pgr-row__meta {
  font-size: 10.5px;
  color: var(--yfn-text-muted);
}

.pgr-confirm {
  padding: 7px 9px;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-danger-border);
  border-radius: var(--yfn-radius-sm, 4px);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pgr-confirm__text {
  margin: 0;
  font-size: var(--yfn-fs-xs, 11px);
  line-height: 1.5;
  color: var(--yfn-text-body);
}

.pgr-confirm__actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

.pgr-manual {
  display: flex;
  gap: 6px;
}

.pgr-manual__input {
  flex: 1;
  min-width: 0;
}

.pgr-input {
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-sm, 4px);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm, 11.5px);
}

.pgr-input:focus {
  outline: none;
  border-color: var(--yfn-brand-600);
  box-shadow: var(--yfn-brand-focus-glow);
}

.pgr-btn {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-sm, 4px);
  background: var(--yfn-surface-head);
  color: var(--yfn-text-body);
  font: inherit;
  font-size: var(--yfn-fs-sm, 11.5px);
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.pgr-btn:hover:not(:disabled) {
  border-color: var(--yfn-brand-500);
  color: var(--yfn-text-primary);
}

.pgr-btn:disabled {
  background: var(--yfn-disabled-bg);
  border-color: var(--yfn-disabled-border);
  color: var(--yfn-text-disabled);
  cursor: not-allowed;
}

.pgr-btn--xs {
  height: 22px;
  padding: 0 7px;
  font-size: var(--yfn-fs-xs, 11px);
}

.pgr-btn--primary {
  background: var(--yfn-primary-fill);
  border-color: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
  font-weight: 700;
}

.pgr-btn--primary:hover:not(:disabled) {
  background: var(--yfn-primary-fill-hover);
  color: var(--yfn-text-inverse);
}

.pgr-btn--sage {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-700);
  font-weight: 700;
}

.pgr-btn--sage:hover:not(:disabled) {
  background: var(--yfn-brand-100);
}

.pgr-btn--danger {
  background: var(--yfn-danger-fill);
  border-color: var(--yfn-danger-border);
  color: var(--yfn-text-inverse);
  font-weight: 700;
}

.pgr-btn--danger:hover:not(:disabled) {
  background: var(--yfn-danger-fill-hover);
}

.pgr-badge {
  display: inline-flex;
  align-items: center;
  height: 17px;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
  background: var(--yfn-surface-sunken);
  border: 1px solid var(--yfn-border-subtle);
  color: var(--yfn-text-secondary);
}

.pgr-badge--warn {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-ochre-hi, var(--yfn-warning-600));
}

.pgr-badge--info {
  background: var(--yfn-info-50);
  border-color: var(--yfn-info-border);
  color: var(--yfn-sky-hi, var(--yfn-info-600));
}

.pgr-mono {
  font-family: var(--yfn-font-mono);
  font-variant-numeric: tabular-nums;
}

.pgr-err {
  margin: 0;
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-danger-600);
}

.pgr-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pgr-foot__note {
  font-size: var(--yfn-fs-xs, 11px);
  color: var(--yfn-text-muted);
}
</style>
