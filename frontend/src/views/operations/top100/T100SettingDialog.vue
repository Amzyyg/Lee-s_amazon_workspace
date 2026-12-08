<script setup lang="ts">
// Create / edit the single category setting of one project + site. There is no editable name: the setting is named after the
// current Operations project (`projectName`), which is sent only for backward compatibility; the server derives the real name.
// Local validation mirrors the server limits (category id 1-64 without whitespace or colon, optional path <= 512 without
// whitespace). The save is ONE explicit request that is never retried automatically; the parent owns the request and reports
// the outcome back through `error`.
import { computed, reactive, watch } from 'vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import { useBreakpoint } from '../../../composables/useBreakpoint'
import { t } from '../../../i18n'
import type { Top100Config, Top100ConfigWrite, Top100ProviderId } from '../../../types/operations'
import { DEFAULT_TOP100_PROVIDER, TOP100_PROVIDERS, isTop100Provider } from './top100Format'

const props = defineProps<{
  open: boolean
  /** Current Operations project name: the setting's name (read-only here, sent as `label` for compatibility). */
  projectName: string
  /** Existing setting when editing; null when creating. */
  config: Top100Config | null
  busy: boolean
  /** Message of the last failed save (server text or uncertainty notice). */
  error: string | null
  /** Provider ids the server currently reports as unconfirmed (shown as a warning, still selectable). */
  unconfirmedProviders: readonly string[]
}>()
const emit = defineEmits<{ 'update:open': [open: boolean]; save: [value: Top100ConfigWrite]; remove: [] }>()

const bp = useBreakpoint()
const form = reactive({
  providerId: DEFAULT_TOP100_PROVIDER as Top100ProviderId,
  categoryNodeId: '',
  categoryPath: '',
  enabled: true,
})
const touched = reactive({ node: false, path: false })

function fillForm(config: Top100Config | null): void {
  touched.node = touched.path = false
  form.providerId = config && isTop100Provider(config.providerId) ? config.providerId : DEFAULT_TOP100_PROVIDER
  form.categoryNodeId = config?.categoryNodeId ?? ''
  form.categoryPath = config?.categoryPath ?? ''
  // A new setting is saved as enabled by default; editing keeps the current switch so an edit never silently resumes.
  form.enabled = config ? config.enabled : true
}

/**
 * The form is (re)initialised ONLY when the dialog opens or when the edit target changes (another setting, create <-> edit,
 * another project/site). The 15 s poll replaces the config OBJECT while the dialog is open; that must not wipe typed values,
 * so the watch source is the target identity (a string), never the object.
 */
const target = computed(() => (props.config ? `${props.config.projectId}|${props.config.siteCode}|${props.config.configId}` : 'new'))

watch(
  () => [props.open, target.value] as const,
  ([open], previous) => {
    if (!open) return
    // Same target and the dialog was already open: only a poll/refresh happened, keep the user's input.
    if (previous && previous[0] && previous[1] === target.value) return
    fillForm(props.config)
  },
  { immediate: true },
)

const locked = computed(() => props.config?.openRun != null)
const node = computed(() => form.categoryNodeId.trim())
const path = computed(() => form.categoryPath.trim())
const nodeOk = computed(() => node.value.length >= 1 && node.value.length <= 64 && !/[\s:]/.test(node.value))
const pathOk = computed(() => path.value.length === 0 || (path.value.length <= 512 && !/\s/.test(path.value)))
const valid = computed(() => nodeOk.value && pathOk.value)
const unconfirmed = computed(() => props.unconfirmedProviders.includes(form.providerId))

function submit(): void {
  touched.node = touched.path = true
  if (!valid.value || props.busy) return
  emit('save', {
    label: props.projectName,
    providerId: form.providerId,
    categoryNodeId: node.value,
    categoryPath: path.value === '' ? null : path.value,
    enabled: form.enabled,
  })
}
</script>

<template>
  <el-dialog
    :model-value="open"
    :title="config ? t('ops.t100.setting.edit') + ' · ' + t('ops.t100.setting.title') : t('ops.t100.setting.create')"
    :fullscreen="bp.below('sm')"
    width="520px"
    :close-on-click-modal="false"
    @update:model-value="(value: boolean) => emit('update:open', value)"
  >
    <form class="t100d" novalidate @submit.prevent="submit">
      <p class="od-note t100d__name-note">{{ t('ops.t100.setting.nameFollows', { name: projectName }) }}</p>

      <fieldset class="t100d__field t100d__group" :disabled="busy || locked">
        <legend class="t100d__name">{{ t('ops.t100.setting.provider') }}</legend>
        <el-radio-group v-model="form.providerId" :aria-label="t('ops.t100.setting.provider')">
          <el-radio v-for="item in TOP100_PROVIDERS" :key="item.providerId" :value="item.providerId" border>{{ item.name }}</el-radio>
        </el-radio-group>
        <span class="od-note">{{ t('ops.t100.setting.providerNote') }}</span>
        <span v-if="unconfirmed" class="t100d__warn">{{ t('ops.t100.setting.unconfirmedWarn') }}</span>
      </fieldset>

      <label class="t100d__field">
        <span class="t100d__name">{{ t('ops.t100.setting.nodeId') }}</span>
        <el-input v-model="form.categoryNodeId" maxlength="64" class="od-mono" :disabled="busy || locked" @blur="touched.node = true" />
        <span v-if="touched.node && !nodeOk" class="t100d__error" role="alert">{{ t('ops.t100.setting.nodeInvalid') }}</span>
      </label>

      <label class="t100d__field">
        <span class="t100d__name">{{ t('ops.t100.setting.path') }}</span>
        <el-input v-model="form.categoryPath" maxlength="512" :placeholder="t('ops.t100.setting.pathOptional')" :disabled="busy || locked" @blur="touched.path = true" />
        <span v-if="touched.path && !pathOk" class="t100d__error" role="alert">{{ t('ops.t100.setting.pathInvalid') }}</span>
      </label>

      <p v-if="locked" class="t100d__warn">{{ t('ops.t100.setting.changeLocked') }}</p>

      <div class="t100d__switch">
        <el-switch v-model="form.enabled" :disabled="busy" :aria-label="t('ops.t100.setting.enabled')" />
        <span>{{ t('ops.t100.setting.enabled') }}</span>
      </div>
      <p class="od-note">{{ t('ops.t100.schedule.note') }}</p>

      <StateNotice v-if="error" kind="error" variant="banner" :title="t('ops.write.failed')" :detail="error" />
    </form>
    <template #footer>
      <el-button v-if="config" size="small" link type="danger" :disabled="busy || locked" @click="emit('remove')">{{ t('ops.t100.setting.delete') }}</el-button>
      <el-button size="small" :disabled="busy" @click="emit('update:open', false)">{{ t('ops.cancel') }}</el-button>
      <el-button size="small" type="primary" :loading="busy" :disabled="busy" @click="submit">{{ t('ops.t100.setting.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.t100d {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.t100d__name-note {
  padding: 5px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-left: 3px solid var(--yfn-brand-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-secondary);
}

.t100d__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.t100d__name {
  padding: 0;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.t100d__group :deep(.el-radio-group) {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.t100d__error {
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

.t100d__warn {
  margin: 0;
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}

.t100d__switch {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
}
</style>
